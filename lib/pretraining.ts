import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { onSigned } from "./terms";
import { noteVaccineOutcome } from "./vaccineCheck";
import { isDemo, serviceClient } from "./supabase";
import { addDays, short } from "./dates";
import { etParts } from "./chatRules";
import { mayBeOpen, openIncidentRefs, raiseIncident, resolveIncidents } from "./incidents";
import { alertAdmins } from "./adminAlert";
import { auditSystem } from "./audit";
import { PROGRAM_SOLD } from "./programs";
import { formAnswersFor, formVaccinesFor, formsLink } from "./clientForms";
import { uniqueDogs } from "./chatOps";
import { dogNameProblem, dogNameRef } from "./dogNames";
import { DealProps, PropDef, dealContacts, hubspotConfigured, optionValue, propDefs, readContacts, readDeals, updateContact, updateDeal } from "./hubspot";
import {
  Answers, CLIENT_KEYS, CONTACT_PROPS, DEAL_PROPS, DOG_KEYS, DOG_NAME_PROPS, FOOD_KEY, OLD_FOOD_KEY, QUESTIONS, Ready, VACCINE_FILE_PROP, VACCINES, VaccineFile, VaccineState,
  balanceOwed, blank, checklist, clearReady, isYes, matchSlots, normName, vaccineStatus, withOldFood } from "./pretrainingFields";
import type { Item } from "./pretrainingFields";

// Before-training checklist. HubSpot is the source of truth:
//  - the client's answers are CONTACT properties (dog 1 = k9___dog_name); dogs 2 to 4 are kept here, per dog
//  - names, how many dogs, balance link and the checklist are DEAL properties
// The cron (/api/hubspot/sync) reads them every 30 minutes, retries answers HubSpot hasn't accepted yet,
// ticks "forms" when every answer is in, and opens a "Not ready" incident 7 days before a dog's start.

const READY_DAYS = 7;
const site = () => (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");

type BookingRow = { id: string; dog_name: string | null; client_name: string; client_email?: string | null; program?: string | null; start_date: string; end_date: string; status: string; trainer_id: string; created_at: string; hubspot_deal_id: string | null; trainers?: { name: string } | null };
type DealRow = { deal_id: string; contact_id: string | null; deal: DealProps; contact: DealProps; pending: Record<string, string>; synced_at: string | null; sync_error: string | null };
type DogRow = { booking_id: string; deal_id: string; slot: number; slot_set_by: string | null; cleared_by?: string | null; cleared_at?: string | null; answers: Answers; vaccines: VaccineState; changes: Record<string, { by: string; role: string; at: string }> };

export type DogView = {
  booking: BookingRow; slot: number; slotSetBy: string | null; name: string; answers: Answers; vaccines: VaccineState; files: VaccineFile[];
  vaccine: ReturnType<typeof vaccineStatus>; changes: DogRow["changes"]; ready: Ready; changedSinceStart: boolean; cleared: { by: string; at: string } | null;
};
export type Profile = {
  dealId: string; contactId: string | null; client: Answers; deal: DealProps; dogs: DogView[]; howMany: number | null;
  balanceLink: string; syncedAt: string | null; syncError: string | null; pendingCount: number;
  defs: Record<string, { type: string; fieldType: string; options: { label: string; value: string }[] }>;
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const pick = (o: DealProps, keys: string[]): Answers => Object.fromEntries(keys.map((k) => [k, str(o[k])]));
const today = () => etParts(new Date()).date;

/** HubSpot files from the form's upload field (one or several links). */
function hubspotFiles(contact: DealProps): VaccineFile[] {
  return str(contact[VACCINE_FILE_PROP]).split(/[;\s]+/).filter((u) => /^https?:\/\//.test(u))
    .map((u, i) => ({ id: u, name: `Vaccine record from the HubSpot form${i ? ` (${i + 1})` : ""}`, at: "", by: "client", source: "hubspot" as const }));
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** A deal's dogs: its bookings that aren't cancelled. A dog postponed and booked again (or moved to another trainer that
 *  way) leaves a cancelled booking behind, and those used to count as more dogs: three "Lexi" tabs, "HubSpot says 1 dog,
 *  3 booked", a "not ready" item each, and the client's answers attached to the wrong one. Only when every booking on the
 *  deal is cancelled are they all kept, so a cancelled dog's page still shows its answers. */
export const dealDogs = <T extends { status: string }>(bks: T[]): T[] => { const live = bks.filter((b) => b.status !== "cancelled"); return live.length ? live : bks; };

type Carried = Pick<DogRow, "answers" | "vaccines" | "changes">;
/** What a dog booked again takes over from its cancelled bookings on the same deal (`prior`, newest first): every answer it
 *  doesn't have yet (the newest wins), and the vaccine records with their check when it has none of its own. Its own
 *  answers always win. null = nothing new to take (no write needed). The cancelled rows are left as they were. */
export function carryOver(live: Carried | null | undefined, prior: Carried[]): Carried | null {
  if (!prior.length) return null;
  const has = (v: unknown) => !blank(Array.isArray(v) ? v.join(";") : v);
  const answers: Answers = {}, changes: Carried["changes"] = {};
  for (const p of [...prior].reverse()) { for (const [k, v] of Object.entries(p.answers || {})) if (has(v)) answers[k] = v; Object.assign(changes, p.changes || {}); }
  for (const [k, v] of Object.entries(live?.answers || {})) if (has(v) || !(k in answers)) answers[k] = v;
  Object.assign(changes, live?.changes || {});
  const own = live?.vaccines || {}, hasVax = (v: VaccineState | undefined) => !!(v && (v.files?.length || v.status));
  const vaccines = hasVax(own) ? own : prior.find((p) => hasVax(p.vaccines))?.vaccines || own;
  const out = { answers, vaccines, changes };
  return sameJson(out, { answers: live?.answers || {}, vaccines: own, changes: live?.changes || {} }) ? null : out;
}

async function bookingsFor(sb: SupabaseClient, dealIds: string[]) {
  if (!dealIds.length) return [] as BookingRow[];
  // A one-off database error used to come back as "no bookings", which showed as "Couldn't load from HubSpot": try once more, then throw
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await sb.from("bookings").select("id, dog_name, client_name, client_email, program, start_date, end_date, status, trainer_id, created_at, hubspot_deal_id, trainers(name)").in("hubspot_deal_id", dealIds);
    if (!error) { const all = (data || []) as unknown as BookingRow[]; return dealIds.flatMap((id) => dealDogs(all.filter((b) => b.hubspot_deal_id === id))); }
    if (attempt >= 2) throw new Error(`Couldn't read the bookings: ${error.message}`);
    await new Promise((ok) => setTimeout(ok, 400));
  }
}

/** "Missing vaccines" on the deal (option values like "Dhlpp;Rabies") as our labels. */
const dealMissing = (deal: DealProps) => str(deal.missing_vaccines).split(";").map((x) => x.trim()).filter(Boolean)
  .map((x) => VACCINES.find((v) => v.toLowerCase() === x.toLowerCase()) || x);

function buildProfile(dealId: string, row: DealRow | null, dogRows: DogRow[], bookings: BookingRow[], defs: Profile["defs"]): Profile {
  const contact = { ...(row?.contact || {}), ...(row?.pending || {}) } as DealProps;
  const deal = row?.deal || {};
  const client = pick(contact, CLIENT_KEYS);
  const names = DOG_NAME_PROPS.map((p) => str(deal[p]));
  const howMany = parseInt(str(deal.how_many_dogs_need_training_), 10) || null;
  const mismatch = howMany && howMany !== bookings.length ? `HubSpot says ${howMany} dog${howMany > 1 ? "s" : ""}, ${bookings.length} booked in the app` : null;
  const dealYes = isYes(deal.vaccines_in_order_);
  const balanceLink = balanceOwed(deal);
  // Each dog's place on the deal (dog 1 = the contact's answers), worked out the same way the sync saves it, so a dog shows
  // in its right place at once (after a rebooking it used to show as dog 3, with none of the client's answers, until the next sync)
  const rowOf = (id: string) => dogRows.find((x) => x.booking_id === id);
  const placed = matchSlots(bookings.map((b) => ({ ...b, slot: rowOf(b.id)?.slot, slot_set_by: rowOf(b.id)?.slot_set_by })), names);
  const dogs = bookings.map((b): DogView => {
    const d = rowOf(b.id);
    const slot = (d?.slot_set_by ? d.slot : placed.get(b.id)) || d?.slot || 1;
    // Food answered before Dec 2026 sits under Company Name on the same record (see FOOD_KEY): it still counts
    const answers = slot === 1 ? withOldFood(pick(contact, DOG_KEYS), contact) : withOldFood({ ...Object.fromEntries(DOG_KEYS.map((k) => [k, ""])), ...(d?.answers || {}) }, d?.answers);
    const vaccines = d?.vaccines || {};
    const files = [...(slot === 1 ? hubspotFiles(contact) : []), ...(vaccines.files || [])];
    const vaccine = vaccineStatus(vaccines, dealYes, files.length > 0, dealMissing(deal));
    const changes = d?.changes || {};
    return {
      booking: b, slot, slotSetBy: d?.slot_set_by || null, name: names[slot - 1] || b.dog_name || `Dog ${slot}`, answers, vaccines, files, vaccine, changes,
      ready: d?.cleared_by ? clearReady(checklist({ client, dog: answers, vaccines: vaccine, balanceLink, dogsMismatch: mismatch })) : checklist({ client, dog: answers, vaccines: vaccine, balanceLink, dogsMismatch: mismatch }),
      cleared: d?.cleared_by ? { by: d.cleared_by, at: d.cleared_at || "" } : null,
      changedSinceStart: Object.values(changes).some((c) => c.role === "client" && c.at.slice(0, 10) >= b.start_date)
    };
  }).sort((a, b) => a.slot - b.slot);
  return {
    dealId, contactId: row?.contact_id || null, client, deal, dogs, howMany, balanceLink, defs,
    syncedAt: row?.synced_at || null, syncError: row?.sync_error || null, pendingCount: Object.keys(row?.pending || {}).length
  };
}

export async function fieldDefs(): Promise<Profile["defs"]> {
  try {
    const defs = await propDefs("contacts");
    return Object.fromEntries(QUESTIONS.map((q) => [q.key, defs.get(q.key)]).filter(([, d]) => d).map(([k, d]) => {
      const x = d as PropDef;
      return [k as string, { type: x.type, fieldType: x.fieldType, options: x.options.map((o) => ({ label: o.label, value: o.value })) }];
    }));
  } catch { return {}; }
}

/** Everything about a deal's dogs, for the Dog profile. Refreshes from HubSpot if the copy is older than `freshMinutes`. */
export async function loadProfile(dealId: string, freshMinutes = 10): Promise<Profile | null> {
  if (isDemo() || !/^\d+$/.test(dealId)) return null;
  const sb = serviceClient();
  let { data: row } = await sb.from("pretraining_deals").select("*").eq("deal_id", dealId).maybeSingle();
  if (hubspotConfigured() && (!row?.synced_at || Date.now() - new Date(row.synced_at).getTime() > freshMinutes * 60e3)) {
    await syncPretraining({ dealIds: [dealId], sb, quietIncidents: true }).catch(() => null);
    row = (await sb.from("pretraining_deals").select("*").eq("deal_id", dealId).maybeSingle()).data;
  }
  const bookings = await bookingsFor(sb, [dealId]);
  if (!bookings.length) return null;
  const [dogsRes, defs] = await Promise.all([sb.from("pretraining_dogs").select("*").eq("deal_id", dealId), fieldDefs()]);
  if (dogsRes.error) { // once more before giving up
    const again = await sb.from("pretraining_dogs").select("*").eq("deal_id", dealId);
    if (again.error) throw new Error(`Couldn't read the dog's answers: ${again.error.message}`);
    return buildProfile(dealId, row as DealRow | null, (again.data || []) as DogRow[], bookings, defs);
  }
  return buildProfile(dealId, row as DealRow | null, (dogsRes.data || []) as DogRow[], bookings, defs);
}

/** Ready / missing per booking, from the copy in the database (no HubSpot calls): for badges and the admin list. */
export async function readinessFor(bookingIds: string[]): Promise<Map<string, { ready: Ready; dog: DogView }>> {
  const out = new Map<string, { ready: Ready; dog: DogView }>();
  if (isDemo() || !bookingIds.length) return out;
  const sb = serviceClient();
  const { data: bks } = await sb.from("bookings").select("hubspot_deal_id").in("id", bookingIds.slice(0, 300));
  const dealIds = [...new Set(((bks || []) as { hubspot_deal_id: string | null }[]).map((b) => b.hubspot_deal_id).filter((x): x is string => !!x && /^\d+$/.test(x)))];
  if (!dealIds.length) return out;
  const [{ data: rows }, { data: dogs }, bookings] = await Promise.all([
    sb.from("pretraining_deals").select("*").in("deal_id", dealIds),
    sb.from("pretraining_dogs").select("*").in("deal_id", dealIds),
    bookingsFor(sb, dealIds)
  ]);
  for (const id of dealIds) {
    const row = ((rows || []) as DealRow[]).find((r) => r.deal_id === id);
    if (!row?.synced_at) continue; // never read from HubSpot yet: say nothing rather than "everything missing"
    const p = buildProfile(id, row, ((dogs || []) as DogRow[]).filter((d) => d.deal_id === id), bookings.filter((b) => b.hubspot_deal_id === id), {});
    for (const d of p.dogs) if (bookingIds.includes(d.booking.id)) out.set(d.booking.id, { ready: d.ready, dog: d });
  }
  return out;
}

/**
 * Sends answers to the HubSpot contact. If HubSpot refuses some values (an option it doesn't allow), those are named and
 * left out so the rest still go through. Anything not sent (no permission, HubSpot down) stays waiting for the next try.
 */
export async function pushContact(contactId: string, props: Record<string, string>): Promise<{ pending: Record<string, string>; error: string | null; sent: number }> {
  const left = { ...props }, refused: string[] = [];
  const named = () => refused.map((k) => QUESTIONS.find((q) => q.key === k)?.label || k).join("; ");
  for (let i = 0; i < 4 && Object.keys(left).length; i++) {
    try {
      await updateContact(contactId, left);
      return { pending: {}, sent: Object.keys(left).length, error: refused.length ? `HubSpot refused the answer to: ${named()}. Change it to one of the options HubSpot allows.` : null };
    } catch (e) {
      const m = (e as Error).message;
      const bad = [...m.matchAll(/\\?"(?:name|propertyName)\\?"\s*:\s*\\?"([a-z0-9_]+)/g)].map((x) => x[1]).filter((k) => k in left);
      if (/HubSpot 400/.test(m) && bad.length) { for (const k of bad) { refused.push(k); delete left[k]; } continue; }
      const why = /HubSpot 403/.test(m) && /scope/i.test(m)
        ? "HubSpot token can't write to contacts yet: add the crm.objects.contacts.write scope to the private app."
        : `HubSpot didn't accept the answers: ${m}`.slice(0, 400);
      return { pending: left, sent: 0, error: `${why}${refused.length ? ` Also refused: ${named()}.` : ""}` };
    }
  }
  return { pending: left, sent: 0, error: refused.length ? `HubSpot refused: ${named()}.` : null };
}

// ── Sync (cron) ──────────────────────────────────────────────────────────────

export type PretrainingResult = { deals: number; dogs: number; pushed: number; incidents: string[]; errors: string[] };

export async function syncPretraining(opts: { dealIds?: string[]; sb?: SupabaseClient; quietIncidents?: boolean } = {}): Promise<PretrainingResult> {
  const out: PretrainingResult = { deals: 0, dogs: 0, pushed: 0, incidents: [], errors: [] };
  if (isDemo() || !hubspotConfigured()) return out;
  const sb = opts.sb || serviceClient();
  const t = today();
  let q = sb.from("bookings").select("hubspot_deal_id").not("hubspot_deal_id", "is", null).neq("status", "cancelled").gte("end_date", t);
  if (opts.dealIds?.length) q = q.in("hubspot_deal_id", opts.dealIds);
  const { data: live } = await q;
  const dealIds = [...new Set(((live || []) as { hubspot_deal_id: string }[]).map((b) => b.hubspot_deal_id).filter((id) => /^\d+$/.test(id)))];
  if (!dealIds.length) return out;
  out.deals = dealIds.length;

  let deals: Map<string, DealProps>, contactOf: Map<string, string[]>, contacts: Map<string, DealProps>, dealDefs: Map<string, PropDef>;
  try {
    [deals, contactOf, dealDefs] = await Promise.all([readDeals(dealIds, DEAL_PROPS), dealContacts(dealIds), propDefs("deals")]);
    contacts = await readContacts([...contactOf.values()].flat(), CONTACT_PROPS);
  } catch (e) { out.errors.push((e as Error).message); return out; }

  const [{ data: rows }, { data: dogRows }, { data: chats }, bookings] = await Promise.all([
    sb.from("pretraining_deals").select("*").in("deal_id", dealIds),
    sb.from("pretraining_dogs").select("*").in("deal_id", dealIds),
    sb.from("chats").select("id, deal_key, client_user_id, title, client_name").in("deal_key", dealIds).eq("status", "open"),
    bookingsFor(sb, dealIds)
  ]);
  const now = new Date().toISOString();
  // Asked once for every deal, not once per dog (this job runs every 30 minutes over every live deal):
  // what's open on To do that this job may need to close, and which deals have nothing new from HubSpot
  const openNow = await openIncidentRefs(["check_vaccines", "not_ready", "hubspot_problem"], sb);
  // Cancelled bookings on these deals, so a dog booked again takes over what was saved on them (answers, vaccine records)
  const { data: gone } = await sb.from("bookings").select("id, hubspot_deal_id, dog_name, created_at").in("hubspot_deal_id", dealIds).eq("status", "cancelled");
  const goneRows = (gone || []) as { id: string; hubspot_deal_id: string; dog_name: string | null; created_at: string }[];
  const openDogNames = (dealId: string) => (openNow ? [...openNow].filter((k) => k.startsWith(`hubspot_problem|dogname:${dealId}:`)).map((k) => k.slice("hubspot_problem|".length)) : null);
  const unchanged: string[] = [];

  for (const dealId of dealIds) {
    try {
      const deal = deals.get(dealId);
      if (!deal) continue; // missing deals are reported by the date sync
      const old = ((rows || []) as DealRow[]).find((r) => r.deal_id === dealId);
      // A client can be two contacts (a form link without their email makes a new one). Read them all: the main one
      // (has an email, then most answers) is where the app writes; the others fill its blanks. Merging them in HubSpot is the real fix.
      const ids = contactOf.get(dealId) || [];
      const answered = (c: DealProps) => CONTACT_PROPS.filter((k) => !blank(c[k])).length;
      const ranked = ids.map((id) => ({ id, c: contacts.get(id) || {} })).sort((a, b) => Number(!blank(b.c.email)) - Number(!blank(a.c.email)) || answered(b.c) - answered(a.c));
      const contactId = ranked[0]?.id || null;
      let contact: DealProps = { ...(ranked[0]?.c || {}) };
      for (const o of ranked.slice(1)) for (const k of CONTACT_PROPS) if (blank(contact[k]) && !blank(o.c[k])) contact[k] = o.c[k];
      deal.__contacts = ids.join(";");
      let pending = { ...(old?.pending || {}) }, syncError: string | null = contactId ? null : "No contact on the HubSpot deal";
      // A food answer still waiting to reach HubSpot from before the change goes to the food property, not to Company Name
      if (OLD_FOOD_KEY in pending) { if (blank(pending[FOOD_KEY])) pending[FOOD_KEY] = pending[OLD_FOOD_KEY]; delete pending[OLD_FOOD_KEY]; }
      // 1. Answers saved in the app that HubSpot didn't take yet
      if (contactId && Object.keys(pending).length) {
        const r = await pushContact(contactId, pending);
        contact = { ...contact, ...pending }; out.pushed += r.sent; pending = r.pending; syncError = r.error;
      }
      // Nothing new from HubSpot since the last read: the row is only stamped "read now", with all the others, after the loop
      if (old?.synced_at && (old.contact_id || null) === contactId && (old.sync_error || null) === syncError && sameJson(old.deal, deal) && sameJson(old.contact, contact) && sameJson(old.pending || {}, pending)) unchanged.push(dealId);
      else await sb.from("pretraining_deals").upsert({ deal_id: dealId, contact_id: contactId, deal, contact, pending, synced_at: now, sync_error: syncError, updated_at: now });
      // Agreed on the HubSpot form since the last read: the same record and welcome as in the app (once per deal)
      if (!blank(contact.signature) && blank((old?.contact as DealProps | undefined)?.signature)) await onSigned({ dealId, name: String(contact.signature), source: "hubspot", contact }, sb);
      // The client's personal before-training link, on their HubSpot contact for templates
      if (contactId && !str(contact.dogwise_forms_link)) await updateContact(contactId, { dogwise_forms_link: formsLink(contactId) }).catch(() => {});
      // 2. One row per dog, with its slot on the deal (dog 1 = k9___dog_name, dog 2 = dog_2_name…)
      const bks = bookings.filter((b) => b.hubspot_deal_id === dealId);
      const mine = ((dogRows || []) as DogRow[]).filter((d) => d.deal_id === dealId);
      const slots = matchSlots(bks.map((b) => { const d = mine.find((x) => x.booking_id === b.id); return { ...b, slot: d?.slot, slot_set_by: d?.slot_set_by }; }), DOG_NAME_PROPS.map((p) => str(deal[p])));
      let dogsWritten = false;
      for (const b of bks) {
        const d = mine.find((x) => x.booking_id === b.id);
        // The same dog's cancelled bookings on this deal (postponed, or booked with another trainer), newest first
        const prior = goneRows.filter((g) => g.hubspot_deal_id === dealId && normName(g.dog_name) === normName(b.dog_name)).sort((x, y) => y.created_at.localeCompare(x.created_at))
          .map((g) => mine.find((m) => m.booking_id === g.id)).filter((m): m is DogRow => !!m);
        if (!d) {
          dogsWritten = true;
          // A dog 2–4 answered on the client's form before it was booked: its booking starts with those answers
          const slot = slots.get(b.id) || 1;
          const pre = slot > 1 && contactId ? await formAnswersFor(sb, contactId, [b.dog_name, str(deal[DOG_NAME_PROPS[slot - 1]])]).catch(() => null) : null;
          const sent = contactId ? await formVaccinesFor(sb, contactId, [b.dog_name, str(deal[DOG_NAME_PROPS[slot - 1]])]).catch(() => []) : [];
          const fresh: Carried = { answers: pre || {}, vaccines: (sent.length ? { files: sent.map((f) => ({ ...f, source: "app" })), status: "review" } : {}) as VaccineState, changes: {} }; // the files as the form saved them
          const take = carryOver(fresh, prior) || fresh;
          await sb.from("pretraining_dogs").insert({ booking_id: b.id, deal_id: dealId, slot, answers: take.answers, vaccines: take.vaccines, changes: take.changes });
        }
        else {
          const patch: Record<string, unknown> = {};
          if (!d.slot_set_by && d.slot !== slots.get(b.id)) patch.slot = slots.get(b.id);
          const take = carryOver(d, prior);
          if (take) Object.assign(patch, take);
          if (Object.keys(patch).length) { dogsWritten = true; await sb.from("pretraining_dogs").update({ ...patch, updated_at: now }).eq("booking_id", b.id); }
        }
        out.dogs++;
      }
      // 2b. HubSpot is the source of truth for names: each dog's name (by its slot) and the client's name go onto the
      //     booking, the chat and unsent forms. The email is only filled in when the booking has none (it's the client's login).
      try { await namesFromHubspot(sb, dealId, deal, contact, bks, mine, slots, ((chats || []) as { id: string; deal_key: string; title: string | null; client_name: string | null }[]).filter((c) => c.deal_key === dealId)); } catch (e) { out.errors.push(`names ${dealId}: ${(e as Error).message}`); }
      // 2c. Dog names that look like two dogs in one box, or like a person: a To do item each
      try {
        const chat = ((chats || []) as { id: string; deal_key: string }[]).find((c) => c.deal_key === dealId)?.id || null;
        for (const n of await flagDogNames(sb, dealId, deal, contact, bks, chat, !!opts.quietIncidents, openDogNames(dealId))) out.incidents.push(`Dog name: ${n}`);
      } catch (e) { out.errors.push(`dog names ${dealId}: ${(e as Error).message}`); }
      // 3. Readiness: tick "forms" in HubSpot, list what's missing, incidents a week out
      // The dogs are read again only if this pass added one or moved its slot: otherwise they're as they were read above
      const fresh = dogsWritten ? (await sb.from("pretraining_dogs").select("*").eq("deal_id", dealId)).data : mine;
      const p = buildProfile(dealId, { deal_id: dealId, contact_id: contactId, deal, contact, pending, synced_at: now, sync_error: syncError }, (fresh || []) as DogRow[], bks, {});
      await writeDealChecklist(dealId, deal, dealDefs, p).catch((e) => out.errors.push(`deal ${dealId}: ${(e as Error).message}`));
      const chatId = ((chats || []) as { id: string; deal_key: string }[]).find((c) => c.deal_key === dealId)?.id || null;
      for (const dog of p.dogs) {
        // Vaccine records waiting for a check: tell admins straight away, whenever the start is
        const vref = `vax:${dog.booking.id}`;
        if (!dog.vaccine.toCheck) { if (mayBeOpen(openNow, ["check_vaccines"], vref)) await resolveIncidents({ kinds: ["check_vaccines"], ref: vref }, "automatic", "Vaccines checked", sb); }
        else if (!opts.quietIncidents && await raiseVaccineCheck(dog, chatId, sb)) out.incidents.push(`Check vaccines: ${dog.name}`);
        const ref = `ready:${dog.booking.id}`, b = dog.booking;
        const due = addDays(b.start_date, -READY_DAYS) <= t && t <= b.end_date;
        // Once the dog has started, "isn't ready to start" is moot (it used to stay, and even come back, during the whole program)
        if (dog.ready.ready || t > b.start_date) { if (mayBeOpen(openNow, ["not_ready"], ref)) await resolveIncidents({ kinds: ["not_ready"], ref }, "automatic", dog.ready.ready ? "Everything is in" : "The dog has started", sb); continue; }
        if (!due || opts.quietIncidents) continue;
        const list = dog.ready.missing.map((i) => (i.detail ? `${i.label} (${i.detail})` : i.label)).join("; ");
        const soon = b.start_date <= addDays(t, 2);
        if (await raiseIncident({
          kind: "not_ready", urgent: soon, title: `${dog.name} (${b.client_name}), ${b.trainers?.name || "trainer"}`, ref, bookingId: b.id, chatId,
          detail: `${dog.name} starts ${short(b.start_date)} and isn't ready: ${list}.`, link: `${site()}/a/dogs/${b.id}?tab=before`
        }, sb)) out.incidents.push(`Not ready: ${dog.name}`);
        else {
          // Already open: keep its list current
          await sb.from("chat_incidents").update({ detail: `${dog.name} starts ${short(b.start_date)} and isn't ready: ${list}.` }).eq("ref", ref).eq("kind", "not_ready").neq("status", "resolved");
          // Two days out and still not ready: email admins once
          if (soon) {
            const { data: open } = await sb.from("chat_incidents").select("id").eq("ref", ref).eq("kind", "not_ready").neq("status", "resolved").is("last_alert_at", null).maybeSingle();
            if (open) {
              await alertAdmins(`Not ready: ${dog.name} starts ${short(b.start_date)}`, `${dog.name} (${b.client_name}, with ${b.trainers?.name || "the trainer"}) starts ${short(b.start_date)} and still isn't ready: ${list}.`,
                [{ text: `${dog.name}: see what's missing`, link: `${site()}/a/dogs/${b.id}?tab=before` }], { label: "Open To do", link: `${site()}/a` }).catch(() => {});
              await sb.from("chat_incidents").update({ last_alert_at: new Date().toISOString() }).eq("id", open.id);
            }
          }
        }
      }
    } catch (e) { out.errors.push(`deal ${dealId}: ${(e as Error).message}`); }
  }
  // The deals with nothing new: one write for all of them says "read from HubSpot just now" (it was one write each)
  for (let i = 0; i < unchanged.length; i += 200) await sb.from("pretraining_deals").update({ synced_at: now, updated_at: now }).in("deal_id", unchanged.slice(i, i + 200)).then(() => null, () => null);
  return out;
}

/** The same content, whatever order the database or HubSpot hands the keys back in. */
export function sameJson(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]).filter(([, x]) => x !== undefined)) : v);
  return JSON.stringify(norm(a ?? null)) === JSON.stringify(norm(b ?? null));
}

/**
 * Dog names on the HubSpot deal that look like two dogs in one box ("Francesca & Jack") or like a person ("William Smith").
 * One To do item each ("Fix in HubSpot" / "Keep dog name"). It closes itself once the name is fixed in HubSpot; a name an
 * admin chose to keep is never flagged again. Returns the names newly flagged.
 */
async function flagDogNames(sb: SupabaseClient, dealId: string, deal: DealProps, contact: DealProps, bks: BookingRow[], chatId: string | null, quiet: boolean, openRefs: string[] | null = null): Promise<string[]> {
  const t = today(), live = bks.filter((b) => b.status !== "cancelled" && b.end_date >= t);
  const client = { first: str(contact.firstname), last: str(contact.lastname) };
  const flagged = new Map<string, { name: string; why: "two" | "person" }>();
  if (live.length) for (const p of DOG_NAME_PROPS) {
    const name = str(deal[p]).replace(/\s+/g, " ").trim(), why = dogNameProblem(name, client);
    if (why) flagged.set(dogNameRef(dealId, name), { name, why });
  }
  // Fixed in HubSpot (or the training is over): close what's no longer flagged
  const open = openRefs ? openRefs.map((ref) => ({ ref })) : (await sb.from("chat_incidents").select("ref").eq("kind", "hubspot_problem").like("ref", `dogname:${dealId}:%`).neq("status", "resolved")).data;
  for (const i of (open || []) as { ref: string }[]) if (!flagged.has(i.ref)) await resolveIncidents({ kinds: ["hubspot_problem"], ref: i.ref }, "automatic", "Dog name fixed in HubSpot", sb);
  if (quiet || !flagged.size) return [];
  const raised: string[] = [];
  for (const [ref, f] of flagged) {
    // An admin pressed "Keep dog name" for this name before: leave it alone
    const { data: kept } = await sb.from("chat_incidents").select("id").eq("kind", "hubspot_problem").eq("ref", ref).eq("status", "resolved").eq("auto_resolved", false).limit(1);
    if (kept?.length) continue;
    const who = [client.first, client.last].filter(Boolean).join(" ");
    const detail = f.why === "two"
      ? `"${f.name}" looks like two dogs in one name box on the HubSpot deal. Put each dog in its own box (Dog 1, Dog 2…) and the app follows within 30 minutes.`
      : `"${f.name}" looks like a person's name, not a dog's${who ? ` (the client is ${who})` : ""}. Fix it on the HubSpot deal and the app follows within 30 minutes.`;
    if (await raiseIncident({
      kind: "hubspot_problem", title: `${f.name} (${live[0].client_name})`, ref, bookingId: live[0].id, chatId, urgent: false,
      detail: `${detail} If it really is the dog's name, press Keep dog name.`, link: `https://app.hubspot.com/contacts/21869370/record/0-3/${dealId}`
    }, sb)) raised.push(f.name);
  }
  return raised;
}

/** "Check vaccines" incident: records are in (uploaded in the app or on the HubSpot form) and nobody has checked them. */
async function raiseVaccineCheck(dog: { booking: BookingRow; name: string }, chatId: string | null, sb: SupabaseClient) {
  const b = dog.booking;
  return raiseIncident({
    kind: "check_vaccines", title: `${dog.name} (${b.client_name}), ${b.trainers?.name || "trainer"}`, ref: `vax:${b.id}`, bookingId: b.id, chatId,
    detail: `${dog.name}'s vaccine records are in and need checking (starts ${short(b.start_date)}). Mark them All OK, or which are missing.`,
    link: `${site()}/a/dogs/${b.id}?tab=before#vaccines`
  }, sb);
}

/**
 * HubSpot deal checklist: "forms" ticked as each form is completed in the app (ticks are only added, never removed).
 * A tick-box list: each option whose label says "intake" is ticked when the intake answers are in; "manager" when the
 * Client manager answers are in (an option with a number, e.g. "Client manager 2", is that dog; without one, every dog).
 * A single Yes / tick: set once both forms are complete for every dog. Also fills pre_training_missing if that property exists.
 */
const GOALS_KEY = "what_are_the_most_important_things_you_would_like_to_change_about_your_dog_s_behaviours_";
export async function writeDealChecklist(dealId: string, deal: DealProps, defs: Map<string, PropDef>, p: Pick<Profile, "dogs">) {
  const props: Record<string, string> = {};
  const formsDef = defs.get("forms");
  if (formsDef && p.dogs.length) {
    const intake = p.dogs.every((d) => d.ready.intakeDone);
    const manager = (label: string) => { const n = label.match(/\b([1-4])\b/); return n ? !!p.dogs.find((d) => d.slot === Number(n[1]))?.ready.managerDone : p.dogs.every((d) => d.ready.managerDone); };
    if (formsDef.fieldType === "checkbox" && formsDef.options.length) {
      const have = new Set(str(deal.forms).split(";").map((x) => x.trim()).filter(Boolean)), before = have.size;
      for (const o of formsDef.options) if ((/intake/i.test(o.label) && intake) || (/manager/i.test(o.label) && manager(o.label))) have.add(o.value);
      if (have.size !== before) props.forms = [...have].join(";");
    } else if (p.dogs.every((d) => d.ready.formsDone) && !isYes(deal.forms)) {
      const yes = formsDef.type === "bool" ? "true" : optionValue(formsDef, "Yes") || optionValue(formsDef, "Done") || optionValue(formsDef, "Complete") || (formsDef.type === "string" ? "Yes" : null);
      if (yes) props.forms = yes;
    }
  }
  // The client's answers onto the deal, so nobody copies them by hand: Main goal notes, Food, Medication. The app's answers
  // win; a box is only left alone while the client hasn't answered. Two or more dogs: "Rex: …; Bella: …".
  const many = p.dogs.length > 1, val = (v: unknown) => (Array.isArray(v) ? v.join(";") : str(v)).trim();
  const perDog = (f: (a: Answers) => string) => { const xs = p.dogs.map((d) => ({ n: d.name, v: f(d.answers || {}) })).filter((x) => x.v); return !xs.length ? "" : many ? xs.map((x) => `${x.n}: ${x.v}`).join(" | ") : xs[0].v; };
  const fill: Record<string, string> = {
    main_goal_notes: perDog((a) => val(a[GOALS_KEY]).split(/\s*[;,]\s*/).filter(Boolean).join(";")),
    food: perDog((a) => val(a[FOOD_KEY])),
    medication: perDog((a) => { const on = val(a.is_your_dog_on_any_medication__).toLowerCase(); return on === "no" || on === "false" ? "No" : on ? val(a.if_so__please_list_the_medication_) || "Yes" : ""; })
  };
  for (const [k, v] of Object.entries(fill)) if (defs.has(k) && v && v !== str(deal[k])) props[k] = v.slice(0, 2000);
  if (defs.has("pre_training_missing")) {
    const text = p.dogs.flatMap((d) => d.ready.missing.filter((i) => i.who === "client").map((i) => (p.dogs.length > 1 ? `${i.label} (${d.name})` : i.label))).join("; ");
    if (text !== str(deal.pre_training_missing)) props.pre_training_missing = text;
  }
  if (Object.keys(props).length) await updateDeal(dealId, props);
}

// ── Writing (from the Dog profile) ──────────────────────────────────────────

type Who = { name: string; role: "admin" | "client" };

/** Saves answers. Household answers and dog 1's go to the HubSpot contact; dogs 2 to 4 are kept in the app. */
export async function saveAnswers(dealId: string, bookingId: string, values: Record<string, string>, who: Who, meta: { ip?: string | null; userAgent?: string | null; read?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
  const sb = serviceClient();
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) if (CLIENT_KEYS.includes(k) || DOG_KEYS.includes(k)) clean[k] = String(v ?? "").trim().slice(0, 5000);
  if (!Object.keys(clean).length) return { ok: true, message: "Nothing to save." };
  const [{ data: row }, { data: dogs }] = await Promise.all([
    sb.from("pretraining_deals").select("*").eq("deal_id", dealId).maybeSingle(),
    sb.from("pretraining_dogs").select("*").eq("deal_id", dealId)
  ]);
  const dog = ((dogs || []) as DogRow[]).find((d) => d.booking_id === bookingId);
  if (!row || !dog) return { ok: false, message: "This dog's details haven't loaded from HubSpot yet. Try again in a minute." };
  const toContact: Record<string, string> = {}, toDog: Record<string, string> = {};
  for (const [k, v] of Object.entries(clean)) (CLIENT_KEYS.includes(k) || dog.slot === 1 ? toContact : toDog)[k] = v;
  const at = new Date().toISOString(), stamp = { by: who.name, role: who.role, at };
  let note = "Saved.";
  if (Object.keys(toContact).length) {
    let pending = { ...(row.pending || {}), ...toContact }, error: string | null = null;
    if (row.contact_id && hubspotConfigured()) {
      const r = await pushContact(row.contact_id, pending);
      pending = r.pending; error = r.error;
      if (Object.keys(pending).length) note = "Saved. It'll reach HubSpot shortly.";
    } else note = "Saved. It'll reach HubSpot shortly.";
    await sb.from("pretraining_deals").update({ contact: { ...(row.contact || {}), ...toContact }, pending, sync_error: error, updated_at: at }).eq("deal_id", dealId);
    // They typed their name to agree to the Terms & Conditions: keep a record, and send the welcome with a copy (lib/terms.ts)
    const before = String(((row.contact || {}) as Record<string, unknown>).signature ?? (row.pending || {}).signature ?? "").trim();
    if (toContact.signature && toContact.signature.trim() !== before) {
      await onSigned({ dealId, name: toContact.signature, source: who.role === "client" ? "app" : "admin", ip: meta.ip, userAgent: meta.userAgent, readConfirmed: meta.read, contact: { ...(row.contact || {}), ...toContact } }, sb);
    }
  }
  // Last change per answer: household answers count for every dog on the deal
  for (const d of (dogs || []) as DogRow[]) {
    const keys = Object.keys(clean).filter((k) => CLIENT_KEYS.includes(k) || d.booking_id === bookingId);
    if (!keys.length) continue;
    const changes = { ...(d.changes || {}), ...Object.fromEntries(keys.map((k) => [k, stamp])) };
    await sb.from("pretraining_dogs").update({ changes, ...(d.booking_id === bookingId && Object.keys(toDog).length ? { answers: { ...(d.answers || {}), ...toDog } } : {}), updated_at: at }).eq("booking_id", d.booking_id);
  }
  await syncPretraining({ dealIds: [dealId], sb }).catch(() => null); // re-read HubSpot, tick "forms", clear "not ready"
  return { ok: true, message: note };
}

/** The profile as a client or trainer gets it: without the office's AI check of the vaccine records. */
export const withoutOfficeNotes = (p: Profile): Profile => ({ ...p, dogs: p.dogs.map((d) => ({ ...d, vaccines: { ...d.vaccines, ai: undefined } })) });

/** A vaccine file uploaded in the app (it lives in the chat's Drive folder). The team then checks it. */
export async function addVaccineFile(bookingId: string, file: { id: string; name: string }, who: Who) {
  const sb = serviceClient();
  const { data: d } = await sb.from("pretraining_dogs").select("vaccines").eq("booking_id", bookingId).maybeSingle();
  if (!d) return { ok: false, message: "This dog's details haven't loaded yet." };
  const v = (d.vaccines || {}) as VaccineState;
  const files = [...(v.files || []), { id: file.id, name: file.name, at: new Date().toISOString(), by: who.name, source: "app" as const }];
  const status = who.role === "client" && v.status !== "ok" ? "review" : v.status;
  await sb.from("pretraining_dogs").update({ vaccines: { ...v, files, status }, updated_at: new Date().toISOString() }).eq("booking_id", bookingId);
  if (status === "review") {
    const { data: b } = await sb.from("bookings").select("id, dog_name, client_name, start_date, hubspot_deal_id, trainers(name)").eq("id", bookingId).maybeSingle();
    const { data: chat } = b?.hubspot_deal_id ? await sb.from("chats").select("id").eq("deal_key", b.hubspot_deal_id).eq("status", "open").maybeSingle() : { data: null };
    if (b) await raiseVaccineCheck({ booking: b as unknown as BookingRow, name: b.dog_name || "Dog" }, chat?.id || null, sb);
  }
  return { ok: true, message: who.role === "client" ? "Thanks! The team will check it." : "Added." };
}

/** Admin checks the vaccines: all fine, or which are missing. Writes "Vaccines in order?" and "Missing vaccines" on the deal (for all its dogs). */
export async function reviewVaccines(dealId: string, bookingId: string, ok: boolean, missing: string[], who: { name: string }): Promise<{ ok: boolean; message: string }> {
  const sb = serviceClient();
  const { data: dogs } = await sb.from("pretraining_dogs").select("*").eq("deal_id", dealId);
  const list = (dogs || []) as DogRow[];
  const d = list.find((x) => x.booking_id === bookingId);
  if (!d) return { ok: false, message: "Dog not found." };
  const vac: VaccineState = { ...(d.vaccines || {}), status: ok ? "ok" : "missing", missing: ok ? [] : missing.filter((m) => (VACCINES as readonly string[]).includes(m)), reviewedBy: who.name, reviewedAt: new Date().toISOString() };
  await sb.from("pretraining_dogs").update({ vaccines: vac, updated_at: new Date().toISOString() }).eq("booking_id", bookingId);
  await resolveIncidents({ kinds: ["check_vaccines"], ref: `vax:${bookingId}` }, who.name, ok ? "All OK" : `Missing: ${vac.missing?.join(", ")}`, sb);
  await noteVaccineOutcome(bookingId, ok, vac.missing || [], who.name, sb); // did the person agree with the app's check? (Pulse → Office)
  // The deal holds one answer for all its dogs: Yes only when every dog is approved
  const { data: row } = await sb.from("pretraining_deals").select("deal").eq("deal_id", dealId).maybeSingle();
  const dealYes = isYes((row?.deal as DealProps | undefined)?.vaccines_in_order_);
  const states = list.map((x) => (x.booking_id === bookingId ? vac : x.vaccines || {}));
  const allOk = states.every((s) => s.status === "ok" || (!s.status && dealYes)); // a dog nobody reviewed in the app keeps the HubSpot tick
  const union = [...new Set(states.flatMap((s) => (s.status === "missing" ? s.missing || [] : [])))];
  try {
    const defs = await propDefs("deals");
    const props: Record<string, string> = {};
    const inOrder = optionValue(defs.get("vaccines_in_order_"), allOk ? "Yes" : "No");
    if (inOrder) props.vaccines_in_order_ = inOrder;
    const missDef = defs.get("missing_vaccines");
    if (missDef) props.missing_vaccines = allOk ? "" : union.map((m) => optionValue(missDef, m) || m).join(";");
    if (Object.keys(props).length) await updateDeal(dealId, props);
    await syncPretraining({ dealIds: [dealId], sb }).catch(() => null);
    return { ok: true, message: allOk ? "Vaccines approved. HubSpot updated." : `Saved: ${union.join(", ") || "records"} missing. HubSpot updated.` };
  } catch (e) { return { ok: true, message: `Saved in the app, but HubSpot didn't take it: ${(e as Error).message}` }; }
}

/** Admin: which dog on the deal this booking is (1 = k9___dog_name, 2 = dog_2_name…). Swaps with the dog already in that slot. */
export async function setSlot(dealId: string, bookingId: string, slot: number, who: { name: string }) {
  const sb = serviceClient();
  const { data: dogs } = await sb.from("pretraining_dogs").select("booking_id, slot").eq("deal_id", dealId);
  const me = (dogs || []).find((d) => d.booking_id === bookingId), other = (dogs || []).find((d) => d.slot === slot && d.booking_id !== bookingId);
  if (!me) return { ok: false, message: "Dog not found." };
  if (other) await sb.from("pretraining_dogs").update({ slot: me.slot, slot_set_by: who.name }).eq("booking_id", other.booking_id);
  await sb.from("pretraining_dogs").update({ slot, slot_set_by: who.name }).eq("booking_id", bookingId);
  return { ok: true, message: "Saved." };
}

/** For the Dog profile button and the client's card: how many things are left on this chat's deal (null = nothing known yet). */
/** "your details (5 questions), training goals (19 questions), vaccine records and the balance", from the real checklist. */
export function missingSummary(items: Item[]): string {
  const q = (k: number) => (k ? ` (${k} question${k > 1 ? "s" : ""})` : "");
  const sum = new Map<string, number>();
  for (const i of items) sum.set(i.key, (sum.get(i.key) || 0) + (i.count || 0));
  const NAME: Record<string, string> = { home: "your details", dog: "health questions", goals: "training goals", food: "food", meds: "medication", vaccines: "vaccine records", balance: "the balance" };
  const parts = [...sum.entries()].filter(([k]) => NAME[k]).map(([k, c]) => `${NAME[k]}${["home", "goals"].includes(k) ? q(c) : ""}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] || "";
}

export async function chatReadiness(dealKey: string, forClient: boolean): Promise<{ left: number; balanceLink: string; summary: string } | null> {
  if (isDemo() || !/^\d+$/.test(dealKey)) return null;
  const sb = serviceClient();
  const { data: bks } = await sb.from("bookings").select("id").eq("hubspot_deal_id", dealKey).neq("status", "cancelled");
  const r = await readinessFor(((bks || []) as { id: string }[]).map((b) => b.id));
  if (!r.size || [...r.values()].every((x) => x.dog.cleared)) return null; // admin said OK to start: no card, no pop-up
  const missing = [...r.values()].flatMap((x) => x.ready.missing.filter((i) => !forClient || i.who === "client"));
  const left = missing.length;
  const { data: row } = await sb.from("pretraining_deals").select("deal").eq("deal_id", dealKey).maybeSingle();
  return { left, balanceLink: balanceOwed((row?.deal as DealProps | undefined) || {}), summary: missingSummary(missing) };
}

/** Admin: "OK to start" (or undo). The client stops being asked, "Not ready" closes. HubSpot isn't changed. */
export async function setCleared(dealId: string, bookingId: string, cleared: boolean, who: { name: string }) {
  const sb = serviceClient();
  const { error } = await sb.from("pretraining_dogs").update(cleared ? { cleared_by: who.name, cleared_at: new Date().toISOString() } : { cleared_by: null, cleared_at: null }).eq("booking_id", bookingId).eq("deal_id", dealId);
  if (error) return { ok: false, message: error.message };
  if (cleared) await resolveIncidents({ kinds: ["not_ready"], ref: `ready:${bookingId}` }, who.name, "Marked OK to start", sb);
  return { ok: true, message: cleared ? "Marked OK to start. The client won't be asked for anything more." : "Back to normal: the client sees what's missing again." };
}

/** Puts HubSpot's dog names and client name on the app's bookings (and the chat, and unsent forms). Logs every change. */
async function namesFromHubspot(sb: SupabaseClient, dealId: string, deal: DealProps, contact: DealProps, bks: BookingRow[], mine: DogRow[], slots: Map<string, number>, chatsOfDeal?: { id: string; title: string | null; client_name: string | null }[]) {
  const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
  const client = [clean(contact.firstname), clean(contact.lastname)].filter(Boolean).join(" ");
  const email = clean(contact.email).toLowerCase();
  const changes: string[] = [];
  for (const b of bks) {
    if (b.status === "cancelled") continue;
    const d = mine.find((x) => x.booking_id === b.id);
    const slot = d?.slot_set_by ? d.slot : slots.get(b.id) || d?.slot || 1;
    const dog = clean(deal[DOG_NAME_PROPS[slot - 1]]);
    const patch: Record<string, string> = {};
    if (dog && dog !== clean(b.dog_name)) patch.dog_name = dog.slice(0, 80);
    if (client && client.toLowerCase() !== clean(b.client_name).toLowerCase()) patch.client_name = client.slice(0, 120);
    if (email && /^\S+@\S+\.\S+$/.test(email) && !clean(b.client_email)) patch.client_email = email;
    // The program sold (HubSpot's type_of_program_sold), as its HubSpot label: "Strong Companion", "Puppy Foundations"…
    const sold = PROGRAM_SOLD[clean(deal.type_of_program_sold)];
    if (sold && sold !== clean((b as { program?: string | null }).program)) patch.program = sold;
    if (!Object.keys(patch).length) continue;
    const { error } = await sb.from("bookings").update(patch).eq("id", b.id);
    if (error) throw new Error(error.message);
    // Forms not sent yet (and the certificate made from the handover) use the new names too
    const { data: drafts } = await sb.from("reports").select("id, answers").eq("booking_id", b.id).in("status", ["draft", "changes_requested"]);
    for (const r of (drafts || []) as { id: string; answers: Record<string, unknown> | null }[]) {
      const a = { ...(r.answers || {}) };
      let touched = false;
      if (patch.dog_name && clean(a.dogName) === clean(b.dog_name)) { a.dogName = patch.dog_name; touched = true; }
      if (patch.client_name && clean(a.clientName) === clean(b.client_name)) { a.clientName = patch.client_name; touched = true; }
      if (patch.client_email && !clean(a.clientEmail)) { a.clientEmail = patch.client_email; touched = true; }
      if (touched) await sb.from("reports").update({ answers: a }).eq("id", r.id);
    }
    changes.push([patch.dog_name && `dog "${b.dog_name || ""}" → "${patch.dog_name}"`, patch.client_name && `client "${b.client_name}" → "${patch.client_name}"`, patch.client_email && "client email added", patch.program && `program "${(b as { program?: string | null }).program || ""}" → "${patch.program}"`].filter(Boolean).join(", "));
    Object.assign(b, patch);
  }
  // The chat's title is every dog on the deal, and its client is the deal's contact: checked on every sync,
  // so a chat that was named "Your dog" (or before a name was fixed) catches up even if the bookings already had it right
  const title = uniqueDogs(bks.filter((b) => b.status !== "cancelled").map((b) => b.dog_name)).join(" & ");
  const openChats = chatsOfDeal || (await sb.from("chats").select("id, title, client_name").eq("deal_key", dealId).eq("status", "open")).data; // the sync passes the deal's open chats: it read them all at once
  for (const c of (openChats || []) as { id: string; title: string | null; client_name: string | null }[]) {
    const chatPatch: Record<string, string> = {};
    if (title && clean(c.title) !== title) chatPatch.title = title;
    if (client && clean(c.client_name) !== client) chatPatch.client_name = client;
    if (!Object.keys(chatPatch).length) continue;
    await sb.from("chats").update(chatPatch).eq("id", c.id);
    if (chatPatch.title) changes.push(`chat "${c.title || ""}" → "${chatPatch.title}"`);
  }
  if (!changes.length) return;
  await auditSystem("Updated a booking from HubSpot", `${title || "Dog"}: ${changes.join("; ")}.`, { link: `https://app.hubspot.com/contacts/21869370/record/0-3/${dealId}` });
}
