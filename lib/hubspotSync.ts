import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { addDays, short } from "./dates";
import { etParts } from "./chatRules";
import { overbookedDays } from "./capacity";
import { notifyBookings } from "./bookingEmail";
import { endOfDay, expectedReports, BookingForReports, Kind } from "./reports";
import { raiseIncident, resolveIncidents, mayBeOpen, openIncidentRefs } from "./incidents";
import { SyncMode, dealDateProps, hsDate, hubspotConfigured, readDeals, stageLabel, syncMode } from "./hubspot";
import { PlanIn, planDeal } from "./hubspotDates";
import { auditSystem } from "./audit";
import { followupOnlyIds } from "./followupOnly";
import { noteHubspotExtension } from "./extensionRows";

// HubSpot is the source of truth for booking dates. Runs on a Vercel cron (vercel.json) and right after a booking is made.
//  dry   : reads HubSpot, writes nothing, returns what it would change (the default until HUBSPOT_SYNC is set)
//  quiet : writes the dates, no emails and no change incidents (for the first catch-up, so trainers aren't flooded)
//  live  : writes the dates, emails the trainer the updated booking, opens incidents (overbooked, length changed)
// Always (except dry): deals no longer Closed Won → "Training cancelled" incident, emailed to admins and info@;
// deals missing in HubSpot or with no start date → "Check HubSpot" incident.

const site = () => (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
const KEEP_DAYS = 14; // bookings that ended more than this long ago are history: never moved

type Row = PlanIn & { trainer_id: string; client_name: string; status: string; hubspot_deal_id: string; trainers: { name: string; capacity: number } | null; hs_hold?: string | null };
export type Change = { booking: string; deal: string; dog: string; client: string; trainer: string; from: string; to: string; days: [number, number]; extra: [number, number] };
export type SyncResult = {
  mode: SyncMode; skipped?: string; startProp?: string; endProp?: string | null;
  deals: number; bookings: number; changed: Change[]; unchanged: number; incidents: string[]; problems: string[]; errors: string[];
};

export async function syncHubspotDates(opts: { mode?: SyncMode; dealIds?: string[]; emailTrainers?: boolean; sb?: SupabaseClient } = {}): Promise<SyncResult> {
  const mode = opts.mode ?? syncMode();
  const out: SyncResult = { mode, deals: 0, bookings: 0, changed: [], unchanged: 0, incidents: [], problems: [], errors: [] };
  if (!hubspotConfigured()) { out.skipped = "HUBSPOT_TOKEN isn't set"; return out; }
  const sb = opts.sb || serviceClient();
  const write = mode !== "dry", announce = mode === "live", emailTrainers = announce && opts.emailTrainers !== false;
  const today = etParts(new Date()).date;

  const COLS = "id, trainer_id, client_name, dog_name, start_date, end_date, weeks, extra_days, status, hubspot_deal_id, trainers(name, capacity)";
  // Bookings that ended in the last KEEP_DAYS days, plus any booked in the last KEEP_DAYS days whatever their dates: a
  // program booked late (after it ended, with the dates typed in wrong) still takes HubSpot's dates, quietly (below).
  // A booking just saved (dealIds) always takes them.
  const lateFrom = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  const query = (cols: string) => { let q = sb.from("bookings").select(cols).not("hubspot_deal_id", "is", null).neq("status", "cancelled"); q = opts.dealIds?.length ? q.in("hubspot_deal_id", opts.dealIds) : q.or(`end_date.gte.${addDays(today, -KEEP_DAYS)},created_at.gte.${lateFrom}`); return q; };
  // hs_hold: training materials paused while HubSpot says the program is off (migration 050; before it, no pausing)
  let { data, error } = await query(`${COLS}, hs_hold`);
  const holdOn = !error;
  if (error) ({ data, error } = await query(COLS));
  if (error) { out.errors.push(error.message); return out; }
  const followupOnly = await followupOnlyIds(sb); // finished before the app: their dates and status are left alone
  const rows = ((data || []) as unknown as Row[]).filter((r) => !followupOnly.has(r.id));
  const byDeal = new Map<string, Row[]>();
  for (const r of rows) byDeal.set(r.hubspot_deal_id, [...(byDeal.get(r.hubspot_deal_id) || []), r]);
  out.deals = byDeal.size; out.bookings = rows.length;
  if (!byDeal.size) return out;

  let props;
  try { props = await dealDateProps(); } catch (e) { out.errors.push((e as Error).message); return out; }
  out.startProp = props.start.name; out.endProp = props.end?.name || null;
  let deals;
  try { deals = await readDeals([...byDeal.keys()].filter((id) => /^\d+$/.test(id)), [props.start.name, ...(props.end ? [props.end.name] : []), "hs_is_closed_won", "dealstage", "dealname", "client_status"]); }
  catch (e) { out.errors.push((e as Error).message); return out; }

  // What's open on To do that a healthy deal would close: read once, so a deal with nothing open costs no write (it was one per deal, every run)
  const openNow = await openIncidentRefs(["hubspot_problem", "booking_cancelled"], sb);
  // Open chats, so incidents link straight to the dog's chat
  const { data: chatRows } = await sb.from("chats").select("id, deal_key").eq("status", "open").in("deal_key", [...byDeal.keys()]);
  const chatOf = new Map(((chatRows || []) as { id: string; deal_key: string }[]).map((c) => [c.deal_key, c.id]));
  const dealUrl = (id: string) => `https://app.hubspot.com/contacts/21869370/record/0-3/${id}`;
  const label = (list: Row[]) => `${[...new Set(list.map((b) => b.dog_name).filter(Boolean))].join(" & ") || "Dog"} (${list[0].client_name}), ${list[0].trainers?.name || "trainer"}`;
  const problem = async (dealId: string, list: Row[], detail: string) => {
    out.problems.push(`${label(list)}: ${detail}`);
    if (write && await raiseIncident({ kind: "hubspot_problem", title: label(list), detail: `${detail} Deal: ${dealUrl(dealId)}`, ref: `deal:${dealId}`, chatId: chatOf.get(dealId), bookingId: list[0].id, link: dealUrl(dealId) }, sb)) out.incidents.push(`Check HubSpot: ${label(list)}`);
  };

  /** Pause (why) or restart (null) the deal's training materials; logged when it changes. */
  const hold = async (dealId: string, list: Row[], why: string | null) => {
    if (!write || !holdOn) return;
    const changed = list.filter((b) => (b.hs_hold ?? null) !== why);
    if (!changed.length) return;
    const { error: e } = await sb.from("bookings").update({ hs_hold: why }).in("id", changed.map((b) => b.id));
    if (e) { out.errors.push(`materials pause: ${e.message}`); return; }
    await auditSystem(why ? "Paused training materials" : "Training materials back on", `${label(list)}: ${why || "the HubSpot deal is back to normal"}.`, { link: dealUrl(dealId) });
  };

  const applied: { row: Row; start: string; end: string; extra: number; oldDays: number; newDays: number }[] = [];
  const checked: string[] = [];
  for (const [dealId, list] of byDeal) {
    try {
      const p = deals.get(dealId);
      if (!p) { await problem(dealId, list, /^\d+$/.test(dealId) ? `The HubSpot deal ${dealId} wasn't found (deleted or merged?), so the dates can't be checked.` : `"${dealId}" isn't a HubSpot deal ID. Fix it on the booking.`); continue; }
      if (p.hs_is_closed_won !== "true") {
        const stage = await stageLabel(p.dealstage);
        out.problems.push(`${label(list)}: deal is now "${stage}"`);
        await hold(dealId, list, `the HubSpot deal moved to "${stage}"`);
        if (write && await raiseIncident({
          kind: "booking_cancelled", title: label(list), office: true, ref: `deal:${dealId}`, chatId: chatOf.get(dealId), bookingId: list[0].id, link: dealUrl(dealId),
          detail: `The HubSpot deal for ${label(list)} moved to "${stage}" but the booking is still live in the app (${list.map((b) => `${b.dog_name || "dog"} ${short(b.start_date)} to ${short(b.end_date)}`).join(", ")}). Cancel or fix the booking, and the trainer's pay.`
        }, sb)) { out.incidents.push(`Training cancelled: ${label(list)}`); await auditSystem("Flagged a deal that's no longer Closed Won", `${label(list)}: the HubSpot deal moved to "${stage}" but the booking is still live.`, { link: dealUrl(dealId), ok: false, error: "Needs a person: cancel or fix the booking and the trainer's pay" }); }
        continue;
      }
      // Client Status Cancelled, Refunded or Standby in HubSpot, while the booking is still live here: materials pause, and
      // (for a program not over yet) To do says to cancel or postpone it in the app
      const cs = String(p.client_status || "").trim();
      if (/^(cancelled|refunded|standby)$/i.test(cs)) {
        const standby = /^standby$/i.test(cs), dates = list.map((b) => `${b.dog_name || "dog"} ${short(b.start_date)} to ${short(b.end_date)}`).join(", ");
        out.problems.push(`${label(list)}: Client Status is ${cs}`);
        await hold(dealId, list, `Client Status is ${cs} in HubSpot`);
        if (write && list.some((b) => b.end_date > today) && await raiseIncident(standby
          ? { kind: "hubspot_problem", title: label(list), ref: `deal:${dealId}`, chatId: chatOf.get(dealId), bookingId: list[0].id, link: dealUrl(dealId),
              detail: `Client Status is Standby in HubSpot, but ${label(list)} is still booked in the app (${dates}). Postpone it in the app (Standby), or change the Client Status. Training materials are paused meanwhile.` }
          : { kind: "booking_cancelled", title: label(list), office: true, ref: `deal:${dealId}`, chatId: chatOf.get(dealId), bookingId: list[0].id, link: dealUrl(dealId),
              detail: `Client Status is ${cs} in HubSpot, but the booking is still live in the app (${dates}). Cancel it in the app, and check refund or partial pay. Training materials are paused meanwhile.` }, sb)) out.incidents.push(`${standby ? "Standby" : "Training cancelled"}: ${label(list)}`);
        continue;
      }
      const hsStart = hsDate(p[props.start.name]), hsEnd = props.end ? hsDate(p[props.end.name]) : null;
      if (!hsStart) { await problem(dealId, list, `The deal has no ${props.start.label}.`); continue; }
      const { plan, problem: why } = planDeal(list, hsStart, hsEnd);
      if (why) { await problem(dealId, list, why); continue; }
      if (write && mayBeOpen(openNow, ["hubspot_problem", "booking_cancelled"], `deal:${dealId}`)) await resolveIncidents({ kinds: ["hubspot_problem", "booking_cancelled"], ref: `deal:${dealId}` }, "automatic", "HubSpot deal is fine again", sb);
      await hold(dealId, list, null);
      for (const x of plan) {
        const row = list.find((b) => b.id === x.id)!;
        checked.push(row.id);
        if (!x.changed) { out.unchanged++; continue; }
        out.changed.push({ booking: row.id, deal: dealId, dog: row.dog_name || "Dog", client: row.client_name, trainer: row.trainers?.name || "", from: `${row.start_date} to ${row.end_date}`, to: `${x.start} to ${x.end}`, days: [x.oldDays, x.newDays], extra: [row.extra_days ?? 0, x.extra] });
        applied.push({ row, start: x.start, end: x.end, extra: x.extra, oldDays: x.oldDays, newDays: x.newDays });
      }
    } catch (e) { out.errors.push(`deal ${dealId}: ${(e as Error).message}`); }
  }
  if (!write) return out;

  // ── Write ──
  const now = new Date().toISOString();
  const done: typeof applied = [];
  for (const a of applied) {
    const { error: e } = await sb.from("bookings").update({ start_date: a.start, end_date: a.end, extra_days: a.extra, hubspot_synced_at: now }).eq("id", a.row.id);
    if (e) { out.errors.push(`${a.row.dog_name || a.row.id}: ${e.message}`); continue; }
    done.push(a);
    // A later drop-off for a dog already in training, with more days than the program: an extension made in HubSpot.
    // It gets a line on the dog's page and waits on To do for its price (migration 074; nothing happens if that isn't run).
    if (a.extra > (a.row.extra_days ?? 0) && a.end > a.row.end_date && a.row.start_date <= today)
      await noteHubspotExtension(sb, { bookingId: a.row.id, dealId: a.row.hubspot_deal_id, newEnd: a.end, added: a.extra - (a.row.extra_days ?? 0) }).catch((err) => out.errors.push(`extension ${a.row.dog_name || a.row.id}: ${(err as Error).message}`));
    await auditSystem("Moved booking dates to match HubSpot", `${a.row.dog_name || "Dog"} (${a.row.client_name}, ${a.row.trainers?.name || "no trainer"}): ${short(a.row.start_date)} to ${short(a.row.end_date)} → ${short(a.start)} to ${short(a.end)}${a.oldDays !== a.newDays ? ` (${a.oldDays} → ${a.newDays} days)` : ""}.`, { link: `/a/dogs/${a.row.id}` });
    await moveReportDeadlines(sb, { ...a.row, start_date: a.start, end_date: a.end }).catch((err) => out.errors.push(`reports ${a.row.id}: ${(err as Error).message}`));
  }
  const untouched = checked.filter((id) => !applied.some((a) => a.row.id === id));
  for (let i = 0; i < untouched.length; i += 150) await sb.from("bookings").update({ hubspot_synced_at: now }).in("id", untouched.slice(i, i + 150));
  // A booking made after its program ended (picked up above by when it was made) is corrected quietly: no "dates changed"
  // email, no "length changed" item, no overbooking check on weeks long gone
  const told = done.filter((a) => a.row.end_date >= addDays(today, -KEEP_DAYS));
  if (!announce || !told.length) return out;

  // ── Tell people (live only) ──
  if (emailTrainers) {
    const n = await notifyBookings(sb, told.map((a) => a.row.id), "changed");
    out.errors.push(...n.errors.map((x) => `email: ${x}`));
  }
  for (const a of told) {
    if (a.newDays !== a.oldDays) {
      const what = `${a.row.dog_name || "the dog"} (${a.row.client_name}, with ${a.row.trainers?.name || "the trainer"})`;
      if (await raiseIncident({
        kind: "length_changed", title: label([a.row]), office: true, ref: `booking:${a.row.id}`, bookingId: a.row.id, chatId: chatOf.get(a.row.hubspot_deal_id), link: dealUrl(a.row.hubspot_deal_id),
        detail: `HubSpot ${a.newDays < a.oldDays ? "shortened" : "lengthened"} the program for ${what} from ${a.oldDays} to ${a.newDays} days (now ${short(a.start)} to ${short(a.end)}). The trainer's pay follows the new days.`
      }, sb)) out.incidents.push(`Length changed: ${label([a.row])}`);
    }
  }
  // Overbooked? Day by day, for each trainer whose bookings moved
  const byTrainer = new Map<string, typeof done>();
  for (const a of told) byTrainer.set(a.row.trainer_id, [...(byTrainer.get(a.row.trainer_id) || []), a]);
  for (const [trainerId, list] of byTrainer) {
    const from = list.reduce((m, a) => (a.start < m ? a.start : m), list[0].start), to = list.reduce((m, a) => (a.end > m ? a.end : m), list[0].end);
    const [{ data: bk }, { data: off }] = await Promise.all([
      sb.from("bookings").select("trainer_id, status, start_date, end_date").eq("trainer_id", trainerId).neq("status", "cancelled").lte("start_date", to).gte("end_date", from),
      sb.from("time_off").select("trainer_id, start_date, end_date, slots_blocked").eq("trainer_id", trainerId).lte("start_date", to).gte("end_date", from)
    ]);
    const cap = list[0].row.trainers?.capacity ?? 0;
    for (const a of list) {
      const over = overbookedDays({ id: trainerId, capacity: cap }, bk || [], off || [], a.start, a.end);
      if (!over.length) continue;
      if (await raiseIncident({
        kind: "overbooked", title: label([a.row]), ref: `booking:${a.row.id}`, bookingId: a.row.id, chatId: chatOf.get(a.row.hubspot_deal_id), link: `${site()}/a/trainers/${trainerId}`,
        detail: `After HubSpot moved ${a.row.dog_name || "the dog"} to ${short(a.start)} to ${short(a.end)}, ${a.row.trainers?.name || "the trainer"} has more dogs than kennels (${cap}) on ${over.length} day${over.length > 1 ? "s" : ""}, from ${short(over[0])}.`
      }, sb)) out.incidents.push(`Overbooked: ${label([a.row])}`);
    }
  }
  return out;
}

/** Forms not yet submitted get deadlines that match the new dates. Submitted and approved ones keep theirs (lateness is already settled). */
async function moveReportDeadlines(sb: SupabaseClient, b: BookingForReports) {
  const { data } = await sb.from("reports").select("id, kind, week_number, due_by").eq("booking_id", b.id).in("status", ["draft", "changes_requested"]);
  if (!data?.length) return;
  const windows = expectedReports(b);
  for (const r of data as { id: string; kind: Kind; week_number: number; due_by: string | null }[]) {
    const w = windows.find((x) => x.kind === r.kind && x.week === r.week_number);
    if (!w) continue;
    const due = endOfDay(w.deadline).toISOString();
    if (due !== r.due_by) await sb.from("reports").update({ due_by: due }).eq("id", r.id);
  }
}
