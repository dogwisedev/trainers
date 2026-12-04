import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { auditSystem } from "./audit";
import { createTicket, dealContacts, linkTicket, listOwners, propDefs, readTickets, ticketDeals, ticketsWhere, updateTicket, type PropChange, type Ticket } from "./hubspot";
import { qaFlag } from "./qaBox";
import { CaseRow, aboutOf, TICKET_CLOSED, TICKET_OPEN, TICKET_PIPELINE, changed, headerLine, namesFrom, nextStep, parseSubject, subjectFor, tagFor, ticketUrl, trainerOf, withEntry, withTag } from "./caseRules";

// Cases (migration 078): the app's copy of the HubSpot tickets, and everything that changes one.
// Both ways, so the team can work in either:
//   app → HubSpot   every change here is written to the ticket first, then the copy is re-read from HubSpot;
//   HubSpot → app   syncCases() on each HubSpot check (and "Refresh"), refreshCase() when a case is opened in the app.
// HubSpot is the record. If the two ever differ, HubSpot wins on the next read.

const PROPS = ["subject", "content", "current_stage", "reason", "hs_ticket_priority", "hs_resolution", "trainer", "source_type", "hubspot_owner_id", "createdate", "hs_lastmodifieddate", "closed_date", "hs_pipeline", "hs_pipeline_stage"];
/** The columns To do, chips and counts need (not the log). */
export const LIGHT = "ticket_id, deal_id, booking_id, subject, tag, for_sean, sean_since, stage, stage_since, priority, reason, resolution, source, trainer, trainer_id, client, dog, owner_id, next_step, open, created_at, modified_at, closed_at, opened_by";
type Bk = { id: string; hubspot_deal_id: string | null; dog_name: string | null; client_name: string; trainer_id: string | null; status: string; start_date: string; trainers: { name: string } | null };
type Ctx = { trainers: { id: string; name: string }[]; bookings: Map<string, Bk[]> };
const iso = (v: unknown) => { const s = String(v || ""); const t = /^\d{10,}$/.test(s) ? Number(s) : Date.parse(s); return t ? new Date(t).toISOString() : null; };
const missing = (m: string) => /cases|schema cache|next_step/i.test(m);

/** The booking a ticket is about: on its deal, the dog named in the subject first, a live booking before a cancelled one, the latest. */
function bookingFor(dealId: string | null, dog: string, ctx: Ctx): Bk | null {
  const list = dealId ? ctx.bookings.get(dealId) || [] : [];
  if (!list.length) return null;
  const named = (b: Bk) => !!dog && !!b.dog_name && new RegExp(`\\b${b.dog_name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(dog);
  return [...list].sort((a, b) => Number(named(b)) - Number(named(a)) || Number(a.status === "cancelled") - Number(b.status === "cancelled") || b.start_date.localeCompare(a.start_date))[0];
}

/** One ticket as the app keeps it. `prev` is the copy so far; `hist` the ticket's past stages and subjects, when read. */
export function rowFrom(t: Ticket, prev: Partial<CaseRow> | undefined, dealId: string | null, ctx: Ctx, hist?: Record<string, PropChange[]>): CaseRow {
  const p = t.properties, subject = String(p.subject || "").trim(), sub = parseSubject(subject), names = namesFrom(subject);
  const open = String(p.hs_pipeline_stage || TICKET_OPEN) !== TICKET_CLOSED;
  const created = iso(p.createdate), modified = iso(p.hs_lastmodifieddate) || created;
  const bk = bookingFor(dealId, names.dog, ctx);
  const tr = trainerOf({ field: p.trainer, content: p.content, booking: bk?.trainer_id ? { id: bk.trainer_id, name: bk.trainers?.name || "" } : null, trainers: ctx.trainers });
  const stage = String(p.current_stage || "").trim() || null;
  let stageSince = prev && (prev.stage || null) === stage && prev.stage_since ? prev.stage_since : null;
  if (!stageSince) stageSince = iso(hist?.current_stage?.[0]?.timestamp) || (prev ? modified : created);
  let seanSince: string | null = null;
  if (sub.forSean) {
    seanSince = prev?.for_sean && prev.sean_since ? prev.sean_since : null;
    if (!seanSince && hist?.subject?.length) { for (const h of hist.subject) { if (!parseSubject(h.value).forSean) break; seanSince = iso(h.timestamp); } }
    if (!seanSince) seanSince = prev ? modified : created;
  }
  return {
    ticket_id: t.id, deal_id: dealId, booking_id: bk?.id || null, subject, tag: sub.tag, for_sean: sub.forSean, sean_since: seanSince, stage, stage_since: stageSince,
    priority: p.hs_ticket_priority || null, reason: p.reason || null, resolution: p.hs_resolution || null, source: p.source_type || null,
    trainer: tr.name || null, trainer_id: tr.id, client: bk?.client_name || names.client || null, dog: bk?.dog_name || names.dog || null, owner_id: p.hubspot_owner_id || null,
    content: p.content || null, next_step: nextStep(p.content).slice(0, 400) || null, open, created_at: created, modified_at: modified, closed_at: open ? null : iso(p.closed_date) || prev?.closed_at || modified, opened_by: prev?.opened_by || null
  };
}

async function context(dealIds: string[], sb: SupabaseClient): Promise<Ctx> {
  const { data: trs } = await sb.from("trainers").select("id, name");
  const bookings = new Map<string, Bk[]>(), ids = [...new Set(dealIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await sb.from("bookings").select("id, hubspot_deal_id, dog_name, client_name, trainer_id, status, start_date, trainers(name)").in("hubspot_deal_id", ids.slice(i, i + 150));
    for (const b of (data || []) as unknown as Bk[]) if (b.hubspot_deal_id) bookings.set(b.hubspot_deal_id, [...(bookings.get(b.hubspot_deal_id) || []), b]);
  }
  return { trainers: (trs || []) as { id: string; name: string }[], bookings };
}

/** HubSpot → app. Reads every open ticket and every ticket changed since the last read (all of them the first time), and
 *  writes only the rows that differ. Never throws. */
export async function syncCases(sb: SupabaseClient = serviceClient(), now = new Date()): Promise<{ seen: number; written: number; closed: number; errors: string[] }> {
  const out = { seen: 0, written: 0, closed: 0, errors: [] as string[] };
  try {
    const { data: openRows, error } = await sb.from("cases").select(`${LIGHT}`).eq("open", true);
    if (error) { out.errors.push(missing(error.message) ? "Run migration 078 in Supabase." : error.message); return out; }
    const { data: last } = await sb.from("cases").select("modified_at").order("modified_at", { ascending: false, nullsFirst: false }).limit(1);
    const since = (last || [])[0]?.modified_at ? Date.parse((last as { modified_at: string }[])[0].modified_at) - 10 * 60e3 : 0;
    const pipe = { propertyName: "hs_pipeline", operator: "EQ", value: TICKET_PIPELINE };
    const tickets = await ticketsWhere(since ? [[pipe, { propertyName: "hs_pipeline_stage", operator: "NEQ", value: TICKET_CLOSED }], [pipe, { propertyName: "hs_lastmodifieddate", operator: "GTE", value: String(since) }]] : [[pipe]], PROPS, 2000);
    const seen = new Map(tickets.map((t) => [t.id, t]));
    // A case the app has open that HubSpot no longer lists as open or changed: read it by id (closed long ago, merged or deleted)
    const gone = ((openRows || []) as CaseRow[]).filter((r) => !seen.has(r.ticket_id)).map((r) => r.ticket_id);
    if (gone.length) {
      const again = await readTickets(gone, PROPS);
      for (const id of gone) {
        const t = again.get(id);
        if (t) seen.set(id, { id, properties: t.properties });
        else { await sb.from("cases").update({ open: false, closed_at: now.toISOString(), synced_at: now.toISOString() }).eq("ticket_id", id); out.closed++; }
      }
    }
    const list = [...seen.values()];
    out.seen = list.length;
    if (!list.length) return out;
    const prev = new Map<string, CaseRow>();
    for (let i = 0; i < list.length; i += 150) {
      const { data } = await sb.from("cases").select(LIGHT).in("ticket_id", list.slice(i, i + 150).map((t) => t.id));
      for (const r of (data || []) as CaseRow[]) prev.set(r.ticket_id, r);
    }
    // Unchanged since the last read (same "last modified", already linked): nothing to do
    const work = list.filter((t) => { const p = prev.get(t.id); return !p || !p.deal_id || !p.booking_id || iso(t.properties.hs_lastmodifieddate) !== iso(p.modified_at) || p.open !== (String(t.properties.hs_pipeline_stage) !== TICKET_CLOSED); });
    if (!work.length) return out;
    const needDeal = work.filter((t) => !prev.get(t.id)?.deal_id).map((t) => t.id);
    const deals = needDeal.length ? await ticketDeals(needDeal).catch(() => new Map<string, string[]>()) : new Map<string, string[]>();
    const dealOf = (id: string) => prev.get(id)?.deal_id || (deals.get(id) || [])[0] || null;
    const fresh = work.filter((t) => !prev.has(t.id) && String(t.properties.hs_pipeline_stage) !== TICKET_CLOSED).map((t) => t.id);
    const hist = fresh.length ? await readTickets(fresh, ["subject"], ["current_stage", "subject"]).catch(() => new Map<string, { history: Record<string, PropChange[]> }>()) : new Map<string, { history: Record<string, PropChange[]> }>();
    const ctx = await context(work.map((t) => dealOf(t.id) || ""), sb);
    const rows: CaseRow[] = [];
    for (const t of work) {
      const p = prev.get(t.id), row = rowFrom(t, p, dealOf(t.id), ctx, hist.get(t.id)?.history);
      // The log isn't in `prev` (it's never read back): a ticket whose "last modified" moved is written whole
      if (!p || iso(t.properties.hs_lastmodifieddate) !== iso(p.modified_at) || changed({ ...p, content: row.content }, row)) rows.push(row);
    }
    for (let i = 0; i < rows.length; i += 100) {
      const { error: e } = await sb.from("cases").upsert(rows.slice(i, i + 100).map((r) => ({ ...r, synced_at: now.toISOString() })), { onConflict: "ticket_id" });
      if (e) out.errors.push(e.message); else out.written += Math.min(100, rows.length - i);
    }
  } catch (e) { out.errors.push((e as Error).message.slice(0, 200)); }
  return out;
}

/** One case, re-read from HubSpot now and saved. Returns the fresh row (null when HubSpot no longer has the ticket). */
export async function refreshCase(ticketId: string, sb: SupabaseClient = serviceClient(), extra: Partial<CaseRow> = {}): Promise<CaseRow | null> {
  const got = (await readTickets([ticketId], PROPS)).get(ticketId);
  if (!got) { await sb.from("cases").update({ open: false, closed_at: new Date().toISOString(), synced_at: new Date().toISOString() }).eq("ticket_id", ticketId).eq("open", true); return null; } // merged or deleted in HubSpot
  const { data: p } = await sb.from("cases").select(LIGHT).eq("ticket_id", ticketId).maybeSingle();
  const prev = { ...((p || undefined) as CaseRow | undefined), ...extra } as Partial<CaseRow>;
  const dealId = prev.deal_id || ((await ticketDeals([ticketId]).catch(() => new Map<string, string[]>())).get(ticketId) || [])[0] || null;
  const row = rowFrom({ id: ticketId, properties: got.properties }, (p || Object.keys(extra).length > 0) ? prev : undefined, dealId, await context(dealId ? [dealId] : [], sb));
  await sb.from("cases").upsert({ ...row, synced_at: new Date().toISOString() }, { onConflict: "ticket_id" });
  return row;
}

// ── Readers ──
/** Every open case, lightest columns (To do, chips, counts). Empty before migration 078. */
export async function openCasesLight(sb: SupabaseClient = serviceClient()): Promise<CaseRow[]> {
  const { data, error } = await sb.from("cases").select(LIGHT).eq("open", true).order("created_at");
  return error ? [] : ((data || []) as CaseRow[]);
}
/** The open case on a deal, lightest columns (the chat's chip). Null when there's none (or before migration 078). */
export async function openCaseOfDeal(dealId: string | null | undefined, sb: SupabaseClient = serviceClient()): Promise<CaseRow | null> {
  if (!dealId || !/^\d+$/.test(dealId)) return null;
  const { data, error } = await sb.from("cases").select(LIGHT).eq("deal_id", dealId).eq("open", true).order("created_at", { ascending: false }).limit(1);
  return error ? null : ((data || [])[0] as CaseRow | undefined) || null;
}
/** The cases page: open ones in full, and those closed in the last `days`. */
export async function casesBoard(days = 30, sb: SupabaseClient = serviceClient()): Promise<{ ready: boolean; open: CaseRow[]; closed: CaseRow[]; syncedAt: string | null }> {
  const [o, c, s] = await Promise.all([
    sb.from("cases").select("*").eq("open", true).order("created_at"),
    sb.from("cases").select(LIGHT).eq("open", false).gte("closed_at", new Date(Date.now() - days * 864e5).toISOString()).order("closed_at", { ascending: false }).limit(60),
    sb.from("cases").select("synced_at").order("synced_at", { ascending: false }).limit(1)
  ]);
  if (o.error) return { ready: !missing(o.error.message), open: [], closed: [], syncedAt: null };
  return { ready: true, open: (o.data || []) as CaseRow[], closed: (c.data || []) as CaseRow[], syncedAt: ((s.data || [])[0] as { synced_at: string } | undefined)?.synced_at || null };
}
/** A dog's case: the open one on its deal (the one about this dog first), else the last one closed. */
export async function caseOfBooking(b: { id: string; hubspot_deal_id: string | null }, sb: SupabaseClient = serviceClient()): Promise<{ open: CaseRow | null; last: CaseRow | null; ready: boolean }> {
  if (!b.hubspot_deal_id) return { open: null, last: null, ready: true };
  const { data, error } = await sb.from("cases").select("*").eq("deal_id", b.hubspot_deal_id).order("created_at", { ascending: false }).limit(10);
  if (error) return { open: null, last: null, ready: !missing(error.message) };
  const rows = (data || []) as CaseRow[], mine = (r: CaseRow) => Number(r.booking_id === b.id);
  const open = rows.filter((r) => r.open).sort((x, y) => mine(y) - mine(x))[0] || null;
  return { open, last: open ? null : rows.filter((r) => !r.open)[0] || null, ready: true };
}
/** Cases per trainer: opened in the range, and open now. */
export async function casesByTrainer(fromIso: string, sb: SupabaseClient = serviceClient()): Promise<{ trainerId: string | null; trainer: string; opened: number; open: number; reasons: string[] }[]> {
  const { data, error } = await sb.from("cases").select("trainer, trainer_id, reason, tag, open, created_at").or(`open.eq.true,created_at.gte.${fromIso}`).limit(2000);
  if (error) return [];
  const by = new Map<string, { trainerId: string | null; trainer: string; opened: number; open: number; reasons: string[] }>();
  for (const r of (data || []) as Pick<CaseRow, "trainer" | "trainer_id" | "reason" | "tag" | "open" | "created_at">[]) {
    const key = r.trainer_id || (r.trainer || "").toLowerCase() || "?";
    const x = by.get(key) || { trainerId: r.trainer_id, trainer: r.trainer || "No trainer named", opened: 0, open: 0, reasons: [] };
    if (r.created_at && r.created_at >= fromIso) x.opened++;
    if (r.open) x.open++;
    const why = aboutOf(r);
    if (why && !x.reasons.includes(why)) x.reasons.push(why);
    by.set(key, x);
  }
  return [...by.values()].sort((a, b) => b.open - a.open || b.opened - a.opened || a.trainer.localeCompare(b.trainer));
}

// ── Writers: HubSpot first, then the copy ──
type R = { ok: boolean; message: string; ticketId?: string };
const hsFail = (e: unknown) => `HubSpot didn't take it: ${(e as Error).message.slice(0, 180)}. Nothing was changed.`;

/** Opens a case from the app: a HubSpot ticket in the team's own format, linked to the deal and its contacts. */
export async function openCase(o: { bookingId: string; reason: string; priority: string; what: string; source?: string; forSean?: boolean; qa?: boolean; by: string }, sb: SupabaseClient = serviceClient()): Promise<R> {
  const what = o.what.replace(/[ \t]+/g, " ").trim();
  if (what.length < 10) return { ok: false, message: "Say what happened first (a sentence or two)." };
  const { data: b } = await sb.from("bookings").select("id, hubspot_deal_id, client_name, dog_name, program, weeks, start_date, end_date, trainer_id, trainers(name, city, state, zip)").eq("id", o.bookingId).maybeSingle();
  const bk = b as unknown as { id: string; hubspot_deal_id: string | null; client_name: string; dog_name: string | null; program: string | null; weeks: number | null; start_date: string; end_date: string; trainer_id: string | null; trainers: { name: string; city: string | null; state: string | null; zip: string | null } | null } | null;
  if (!bk) return { ok: false, message: "Dog not found." };
  const dealId = bk.hubspot_deal_id || "";
  if (!/^\d+$/.test(dealId)) return { ok: false, message: "This dog has no HubSpot deal linked, so there's nowhere to open the case." };
  const { data: mine, error } = await sb.from("cases").select("ticket_id, subject").eq("deal_id", dealId).eq("open", true).limit(1);
  if (error) return { ok: false, message: missing(error.message) ? "Run migration 078 in Supabase first." : error.message };
  if (mine?.length) return { ok: false, message: `There's already an open case for this client: ${mine[0].subject}.`, ticketId: mine[0].ticket_id };
  try {
    // One the app hasn't read yet (opened in HubSpot a minute ago)?
    const there = await ticketsWhere([[{ propertyName: "associations.deal", operator: "EQ", value: dealId }, { propertyName: "hs_pipeline_stage", operator: "NEQ", value: TICKET_CLOSED }]], ["subject"], 5).catch(() => []);
    if (there.length) { await refreshCase(there[0].id, sb, { deal_id: dealId }); return { ok: false, message: `There's already an open case in HubSpot for this client: ${there[0].properties.subject || "ticket"}. It's now showing here.`, ticketId: there[0].id }; }
    const [{ data: money }, { data: owners }] = await Promise.all([
      sb.from("deal_money").select("amount, amount_paid").eq("deal_id", dealId).maybeSingle(),
      sb.from("cases").select("owner_id").eq("open", true).not("owner_id", "is", null).limit(200)
    ]);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }), site = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
    const m = money as { amount: number | null; amount_paid: number | null } | null;
    const t = bk.trainers, place = t ? [t.city, [t.state, t.zip].filter(Boolean).join(" ")].filter(Boolean).join(" ") : "";
    const head = headerLine({ client: bk.client_name, dog: bk.dog_name || "", trainer: t?.name, place, program: bk.program, weeks: bk.weeks, paid: m?.amount_paid ?? null, total: m?.amount ?? null, start: bk.start_date, end: bk.end_date, today });
    const content = `${head}\n\n${what}\n\nOpened in the Dogwise app by ${o.by}, ${new Date().toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" })}.${site ? ` Dog's page: ${site}/a/dogs/${bk.id}` : ""}`;
    // Whoever has the open cases now keeps getting them (so a new one lands in the same HubSpot view)
    const tally = new Map<string, number>();
    for (const r of (owners || []) as { owner_id: string }[]) tally.set(r.owner_id, (tally.get(r.owner_id) || 0) + 1);
    const owner = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || (await listOwners().catch(() => [])).find((x) => x.name.toLowerCase().startsWith(o.by.toLowerCase().split(" ")[0]))?.id || "";
    // The ticket's Trainer field only takes names on HubSpot's list
    const opts = t?.name ? (await propDefs("tickets").catch(() => null))?.get("trainer")?.options || [] : [];
    const clean = (s: string) => s.toLowerCase().replace(/["“”'’.]/g, "").replace(/\s*\(former\)\s*/g, " ").replace(/\s+/g, " ").trim();
    const trainerValue = t?.name ? opts.find((x) => clean(x.value) === clean(t.name) || clean(x.label) === clean(t.name))?.value : undefined;
    const props: Record<string, string> = {
      subject: subjectFor({ client: bk.client_name, dog: bk.dog_name || "", reason: o.reason, forSean: !!o.forSean }), content, hs_pipeline: TICKET_PIPELINE, hs_pipeline_stage: TICKET_OPEN, current_stage: "New",
      hs_ticket_priority: o.priority || "MEDIUM", reason: o.reason, ...(o.source ? { source_type: o.source } : {}), ...(trainerValue ? { trainer: trainerValue } : {}), ...(owner ? { hubspot_owner_id: owner } : {})
    };
    const id = await createTicket(props);
    const problems: string[] = [];
    await linkTicket(id, "deals", dealId).catch(() => problems.push("it isn't linked to the deal: link it in HubSpot"));
    for (const c of ((await dealContacts([dealId]).catch(() => new Map<string, string[]>())).get(dealId) || []).slice(0, 4)) await linkTicket(id, "contacts", c).catch(() => null);
    await refreshCase(id, sb, { deal_id: dealId, opened_by: o.by }).catch(() => problems.push("it will show here after the next HubSpot check"));
    let flagged = "";
    if (o.qa) { const q = await qaFlag({ dealId, bookingId: bk.id, client: bk.client_name, dog: bk.dog_name || undefined, reason: /refund|cancel/i.test(o.reason) ? "Refund, cancellation or dispute" : /complaint|trainer|communication|result/i.test(o.reason) ? "Complaint" : /health|dog care/i.test(o.reason) ? "Behavior, safety or health" : "Needs support", by: o.by }, sb); flagged = q.ok ? " Automated emails to this client are stopped." : ` QA flag: ${q.message}`; }
    await auditSystem("Case opened", `${props.subject} (${o.reason}, ${o.priority}) by ${o.by}`, { link: ticketUrl(id) }).catch(() => null);
    return { ok: true, ticketId: id, message: `Case opened in HubSpot${o.forSean ? ", for Sean" : ""}.${flagged}${problems.length ? ` But ${problems.join("; ")}.` : ""}` };
  } catch (e) { return { ok: false, message: hsFail(e) }; }
}

/** A change to a case, written to the HubSpot ticket now: where it's at, priority, reason, a line on the log, to or from Sean. */
export async function updateCase(ticketId: string, o: { stage?: string; priority?: string; reason?: string; note?: string; sean?: boolean; by: string }, sb: SupabaseClient = serviceClient()): Promise<R> {
  if (!/^\d+$/.test(ticketId)) return { ok: false, message: "Case not found." };
  const note = (o.note || "").replace(/[ \t]+/g, " ").trim();
  if (o.sean === false && note.length < 3) return { ok: false, message: "Write what Sean decided first." };
  try {
    const now = (await readTickets([ticketId], PROPS)).get(ticketId)?.properties;
    if (!now) return { ok: false, message: "HubSpot no longer has this ticket." };
    if (String(now.hs_pipeline_stage) === TICKET_CLOSED) { await refreshCase(ticketId, sb); return { ok: false, message: "This case was closed in HubSpot. Reopen it there to change it." }; }
    const props: Record<string, string> = {}, did: string[] = [];
    if (o.stage && o.stage !== now.current_stage) { props.current_stage = o.stage; did.push(`stage: ${o.stage}`); }
    if (o.priority && o.priority !== now.hs_ticket_priority) { props.hs_ticket_priority = o.priority; did.push(`priority: ${o.priority}`); }
    if (o.reason && o.reason !== now.reason) { props.reason = o.reason; did.push(`reason: ${o.reason}`); }
    const subject = String(now.subject || ""), isSean = parseSubject(subject).forSean;
    let line = note;
    if (o.sean === true && !isSean) { props.subject = withTag(subject, "Sean"); did.push("passed to Sean"); line = `Passed to Sean.${note ? ` ${note}` : ""}`; }
    if (o.sean === false && isSean) { props.subject = withTag(subject, tagFor(o.reason || now.reason)); did.push("Sean decided"); line = `Sean decided: ${note}`; }
    if (line) { props.content = withEntry(now.content, line, o.by); if (!did.length || note) did.push("log"); }
    if (!Object.keys(props).length) return { ok: true, message: "Nothing to change." };
    await updateTicket(ticketId, props);
    await refreshCase(ticketId, sb).catch(() => null);
    await auditSystem("Case updated", `${subject} by ${o.by}: ${did.join(", ")}${note ? ` · ${note.slice(0, 160)}` : ""}`, { link: ticketUrl(ticketId) }).catch(() => null);
    return { ok: true, ticketId, message: "Saved in HubSpot." };
  } catch (e) { return { ok: false, message: hsFail(e) }; }
}

/** Closes the case in HubSpot (ticket Closed, stage Closed, the resolution if one is picked) with a last line on the log. */
export async function closeCase(ticketId: string, o: { resolution?: string; note?: string; by: string }, sb: SupabaseClient = serviceClient()): Promise<R> {
  if (!/^\d+$/.test(ticketId)) return { ok: false, message: "Case not found." };
  try {
    const now = (await readTickets([ticketId], PROPS)).get(ticketId)?.properties;
    if (!now) return { ok: false, message: "HubSpot no longer has this ticket." };
    const note = (o.note || "").replace(/[ \t]+/g, " ").trim();
    if (String(now.hs_pipeline_stage) !== TICKET_CLOSED) {
      await updateTicket(ticketId, { hs_pipeline_stage: TICKET_CLOSED, current_stage: "Closed", ...(o.resolution ? { hs_resolution: o.resolution } : {}), content: withEntry(now.content, `Closed${o.resolution ? ` (${o.resolution})` : ""}${note ? `. ${note}` : "."}`, o.by) });
      await auditSystem("Case closed", `${now.subject || "Ticket"} by ${o.by}${o.resolution ? `: ${o.resolution}` : ""}${note ? ` · ${note.slice(0, 160)}` : ""}`, { link: ticketUrl(ticketId) }).catch(() => null);
    }
    await refreshCase(ticketId, sb).catch(() => null);
    return { ok: true, ticketId, message: "Closed in HubSpot." };
  } catch (e) { return { ok: false, message: hsFail(e) }; }
}

/** A case update written on the dog page (lib/caseUpdates.ts) also goes on the open case's log, so the ticket tells the
 *  whole story; "Needs Sean" passes the case to Sean. Never throws. */
export async function logOnOpenCase(dealId: string, text: string, by: string, forSean: boolean, sb: SupabaseClient = serviceClient()): Promise<string> {
  try {
    const { data } = await sb.from("cases").select("ticket_id").eq("deal_id", dealId).eq("open", true).order("created_at", { ascending: false }).limit(1);
    const id = (data || [])[0]?.ticket_id as string | undefined;
    if (!id || text.trim().length < 3) return "";
    const r = await updateCase(id, { note: text, by, ...(forSean ? { sean: true } : {}) }, sb);
    return r.ok ? " Added to the open case too." : "";
  } catch { return ""; }
}
