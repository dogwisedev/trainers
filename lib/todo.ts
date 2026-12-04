import "server-only";
import { pausedInfo } from "./training";
import { applyParks } from "./todoParks";
import { cache } from "react";
import { isPayMonday, periodLabel } from "./payroll";
import { todayIso } from "./dates";
import { serviceClient, isDemo } from "./supabase";
import { addDays, short } from "./dates";
import { etParts, INCIDENT_LABEL, IncidentKind, wakingHours } from "./chatRules";
import { BookingForReports, Kind, RowLike, Todo, kindName, todos } from "./reports";
import { trainerSignins } from "./trainerSignin";
import { dealKey } from "./chatTypes";
import { cronProblems } from "./cronHealth";
import { notAProgram, programFor } from "./programs";
import { dayName, historyLines, openNudges, suggestCheckIn, type ChaseInfo, type Nudge, type NudgeKind } from "./nudges";
import { quoConfigured, toE164 } from "./quo";
import { ruleNeeds } from "./clientNeeds";
import { Extension, extStatus } from "./extensions";
import { openCasesLight } from "./cases";
import { caseLabel, caseTodos, caseTone, ticketUrl } from "./caseRules";

// The admin "To do" list: everything that needs a person, in one place, most urgent first.
// Sources: open incidents (chats, forms, bookings, HubSpot, before training), forms sent in for review,
// unread trainer messages, trainer profile flags, trainers who haven't signed in, and late forms (grouped).
// Callers must have checked the viewer is an admin: this reads with the service key (the daily email has no session).

export type TodoGroup = "now" | "week" | "later";
export type TodoIcon = "chat" | "vaccine" | "form" | "money" | "alert" | "dog" | "message" | "people" | "pay" | "deal" | "camera";
export type TodoItem = {
  key: string; group: TodoGroup; tone: "heart" | "biscuit" | "line"; icon?: TodoIcon; text: string; detail?: string; since?: string;
  primary?: { label: string; href: string; external?: boolean };
  dogHref?: string; hubspot?: string; incidentId?: string; doneLabel?: string;
  quietChatId?: string; // a chat alert that Quiet chat would silence (finishing on Signal)
  deal?: string;        // a Closed Won deal to decide on: the row offers Book now / Standby / Cancelled instead of Done
  booking?: { id: string; move: "pickup" | "dropoff" | null; dog: string; trainer: string; hasDeal: boolean };
  ask?: { id: string; kind: "offer" | "pedro"; expired: boolean; trainer: string; dealId: string }; // Assign or Ask: check with the trainer / Ask Pedro // a booked dog that didn't start / finish as planned: Mark / Postpone / Cancel
  poc?: string;         // the trainer's Point of Contact (from the trainer's profile), for the POC filter; none = not tied to a trainer
  chase?: ChaseInfo;
  clear?: "noreply" | "handled";
  repliedInChat?: boolean; // an office question the trainer has since answered in the chat
  readTrainer?: string; // a trainer's message: "No reply needed" marks their thread read
  decision?: boolean;
  kind?: string;                          // the incident kind, when it's one
  form?: { bookingId: string; kind: Kind; week: number }; // a late form: which one
  trainer?: { id: string; name: string }; // whose dog it's about: several items about one trainer fold into one card
  appUntil?: string;                      // not the office's yet: the app is still on it until this day (YYYY-MM-DD)
  // Parking (lib/todoParks.ts): where the item stands
  shelf?: "you" | "waiting" | "app";
  parks?: number;                         // how many times it's been parked
  park?: { until: string; did: string; by: string };  // parked now: back at `until`
  back?: { did: string; by: string; at: string };     // came back: what was done, by whom, when
  passed?: { by: string; at: string };    // passed to Pedro
  parkable?: boolean;
  caseOf?: { id: string; label: string; tone: "heart" | "biscuit" | "line" }; // the client has an open case (a HubSpot ticket): shown as a chip, links to it
  caseNew?: string;     // a client item with no case yet: where to open one
  pattern?: string;     // "worries adding up" on this chat: "Looked into it" puts it aside for a week   // a client question about money, a refund, cancelling or dates: a decision for Sean, shown first and owned by him // a client item a person can close: "No reply needed" (waiting) / "Handled" (office question, urgent)    // handed to the office by the reminder ladder: history, a suggested check-in, Send in app / Text / Call (no Done: it clears itself)
};
/** late: forms past their deadline. beforeApp: handover reports due before the app took over the forms (still needed for the certificate). */
export type TodoData = { items: TodoItem[]; late: (Todo & { trainerName: string; poc?: string })[]; beforeApp: (Todo & { trainerName: string; poc?: string })[]; pocs: string[] };

export const hubspotDeal = (id: string | null | undefined) => (id && /^\d+$/.test(id) ? `https://app.hubspot.com/contacts/21869370/record/0-3/${id}` : undefined);
export const dogPage = (bookingId: string, tab?: string, hash?: string) => `/a/dogs/${bookingId}${tab ? `?tab=${tab}` : ""}${hash ? `#${hash}` : ""}`;

type Inc = {
  id: string; kind: IncidentKind; status: string; detail: string | null; opened_at: string; chat_id: string | null; booking_id: string | null; report_id: string | null; ref: string | null;
  chat: { id: string; title: string | null; client_name: string | null; trainer_name: string | null; trainer_id?: string | null; deal_key: string } | null;
  booking: { id: string; dog_name: string | null; client_name: string; start_date: string; hubspot_deal_id: string | null; trainer_id: string; trainers: { name: string } | null } | null;
};
type B = BookingForReports & { hubspot_deal_id: string | null; reports_enabled?: boolean | null };

const NOW_KINDS: IncidentKind[] = ["trainer_report", "client_waiting", "client_pileup", "trainer_silent", "check_vaccines", "booking_cancelled", "length_changed", "overbooked"];

/** To do, worked out once per page load (the menu badge and the To do page use the same list, so the numbers always match). */
/** How long a client has waited, worked out now: the waking hours when the item was raised, plus the waking hours since. */
function waitedSoFar(i: { detail: string | null; opened_at: string }): string | undefined {
  const m = (i.detail || "").match(/waiting ([\d.]+) waking hours/);
  if (!m) return i.detail || undefined;
  const h = Number(m[1]) + wakingHours(new Date(i.opened_at), new Date());
  const days = Math.floor((Date.now() - Date.parse(i.opened_at)) / 864e5);
  return `Waiting about ${Math.round(h)} waking hours for a reply${days >= 1 ? `, over ${days} day${days === 1 ? "" : "s"}` : ""}.`;
}

export const buildTodo = cache(buildTodoUncached);
/** The number on the To do badge and at the top of To do: every row, with the handovers from before the app counted as one row (as shown).
 *  Late forms aren't counted: the app reminds the trainers (lib/nudges.ts), and a form still late after 2 reminders is its own row. */
/** What needs the office now: parked items and ones the app still has aren't counted. */
export const todoTotal = (d: TodoData) => d.items.filter((i) => (i.shelf || "you") === "you").length + (d.beforeApp.length ? 1 : 0);
export async function todoCount(): Promise<number> { return todoTotal(await buildTodo()); }

async function buildTodoUncached(): Promise<TodoData> {
  if (isDemo()) return { items: [], late: [], beforeApp: [], pocs: [] };
  const sb = serviceClient(), today = etParts(new Date()).date;
  const [{ data: incs }, { data: reps }, { data: msgs }, { data: trainers }, signins, { data: bks }] = await Promise.all([
    sb.from("chat_incidents").select("id, kind, status, detail, opened_at, chat_id, booking_id, report_id, ref, chat:chats(id, title, client_name, trainer_name, trainer_id, deal_key), booking:bookings!booking_id(id, dog_name, client_name, start_date, hubspot_deal_id, trainer_id, trainers(name))").neq("status", "resolved").order("opened_at"),
    sb.from("reports").select("id, kind, week_number, booking_id, submitted_at, trainer_id, trainers(name), booking:bookings!booking_id(dog_name, client_name, hubspot_deal_id)").eq("status", "submitted").order("submitted_at"),
    sb.from("messages").select("trainer_id, created_at, body").eq("sender_role", "trainer").is("read_at", null).order("created_at"),
    sb.from("trainers").select("id, name, data_flags, active, probation, poc, phone"),
    trainerSignins().catch(() => []),
    sb.from("bookings").select("id, trainer_id, client_name, dog_name, start_date, end_date, weeks, status, reports_enabled, hubspot_deal_id").neq("status", "cancelled").gte("end_date", addDays(today, -75))
  ]);
  const bookings = (bks || []) as B[];
  const tName = new Map(((trainers || []) as { id: string; name: string }[]).map((t) => [t.id, t.name]));
  // Point of Contact per trainer (free text on the trainer's profile): the To do POC filter
  const tPoc = new Map(((trainers || []) as { id: string; poc: string | null }[]).map((t) => [t.id, String(t.poc || "").replace(/\s+/g, " ").trim()]));
  // A real money ask (a refund, a credit, money back) is Jeroni's case, with Sean deciding (Sean's owners-first rule, 19 Nov)
  const moneyOwner = [...tPoc.values()].find((p) => /^(jahrony|jeroni)/i.test(p)) || "Jeroni";
  const pocOf = (trainerId: string | null | undefined) => (trainerId && tPoc.get(trainerId)) || undefined;
  const askIds = ((incs || []) as { ref: string | null }[]).map((i) => (i.ref || "").match(/^ask(?:-expired)?:(.+)$/)?.[1]).filter(Boolean) as string[];
  const { data: askRows } = askIds.length ? await serviceClient().from("booking_asks").select("id, kind, trainer_id, deal_id").in("id", askIds) : { data: [] };
  const askOf = new Map(((askRows || []) as { id: string; kind: "offer" | "pedro"; trainer_id: string; deal_id: string }[]).map((a) => [a.id, a]));
  const bookingOfKey = (key: string) => bookings.find((b) => dealKey(b) === key);
  const items: TodoItem[] = [];

  // The reminder ladder (lib/nudges.ts): what the app already sent, for the items it handed to the office
  const nudges = await openNudges(sb).catch(() => [] as Nudge[]);
  const nudgesOf = new Map<string, Nudge[]>();
  for (const n of nudges) nudgesOf.set(n.ref, [...(nudgesOf.get(n.ref) || []), n]);
  const tPhone = new Map(((trainers || []) as { id: string; phone: string | null }[]).map((t) => [t.id, t.phone]));
  const canText = quoConfigured();
  const chaseFor = (i: Inc, kind: NudgeKind, o: { trainerId?: string | null; trainer: string; dog: string; client: string; bookingId?: string }): ChaseInfo | undefined => {
    if (!o.trainerId) return undefined;
    let ref = (i.ref || "").startsWith("nudge:") ? i.ref!.slice(6) : null;
    if (!ref && i.chat_id) ref = nudges.filter((n) => n.chat_id === i.chat_id && n.kind === kind).sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0]?.ref || null;
    const rows = ref ? nudgesOf.get(ref) || [] : [], bits = (ref || "").split(":");
    const since = kind === "update_due" && bits[2] ? (bits[2] === "none" ? "pickup" : dayName(bits[2])) : undefined;
    const firstAt = kind === "client_waiting" && ref ? ref.slice(ref.indexOf(":", 8) + 1) : "";
    const hours = firstAt && Date.parse(firstAt) ? Math.max(1, Math.round((Date.now() - Date.parse(firstAt)) / 3600e3)) : undefined;
    const form = kind === "form_late" && bits[2] ? `the ${kindName(bits[2] as Kind).toLowerCase()}${bits[2] === "weekly" ? ` (week ${bits[3]})` : ""}` : undefined;
    const phone = tPhone.get(o.trainerId) || null;
    return { ref, kind, trainerId: o.trainerId, trainerName: o.trainer, phone, chatId: i.chat_id, bookingId: o.bookingId || null,
      history: historyLines(rows), suggested: suggestCheckIn(kind, { trainer: o.trainer, dog: o.dog, client: o.client, since, hours, form }), canText: canText && !!toE164(phone) };
  };

  // ── Training materials switched off for every dog for an hour or more: Sean's, until it's back on (can't be parked) ──
  const off = await pausedInfo(sb).catch(() => null);
  if (off?.paused && off.hours >= 1) {
    const since = off.since ? new Date(off.since).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    items.push({ key: "training-paused", group: "now", tone: "heart", icon: "alert", decision: true, poc: "Sean", since: off.since || undefined,
      text: "Training materials are switched off for every dog",
      detail: `${off.byEnv && !off.since ? "TRAINING_MATERIALS=off is set in Vercel." : `Switched off${off.by ? ` by ${off.by}` : ""}${since ? ` on ${since} Eastern` : ""}.`} No client is getting their training videos. Switch it back on, or pause only the one dog on its page.`,
      primary: { label: "Open Training materials", href: "/a/materials" } });
  }

  // ── Incidents ──
  for (const i of (incs || []) as unknown as Inc[]) {
    const bk = i.booking || (i.chat ? bookingOfKey(i.chat.deal_key) : undefined);
    const bookingId = i.booking?.id || bk?.id;
    const dog = i.booking?.dog_name || i.chat?.title || bk?.dog_name || "the dog";
    const client = i.chat?.client_name || i.booking?.client_name || bk?.client_name || "The client";
    const trainer = i.chat?.trainer_name || i.booking?.trainers?.name || (bk ? tName.get(bk.trainer_id) : "") || "The trainer";
    const deal = hubspotDeal(i.booking?.hubspot_deal_id || bk?.hubspot_deal_id || (i.chat && /^\d+$/.test(i.chat.deal_key) ? i.chat.deal_key : null));
    const chat = i.chat_id ? { label: "Open chat", href: `/a/chats/${i.chat_id}` } : undefined;
    const dogHref = bookingId ? dogPage(bookingId) : undefined;
    const startsSoon = !!i.booking && i.booking.start_date <= addDays(today, 2);
    const tid = i.booking?.trainer_id || bk?.trainer_id || i.chat?.trainer_id || "";
    const base = { key: `inc:${i.id}`, since: i.opened_at, incidentId: i.id, dogHref, hubspot: deal, detail: i.detail || undefined, poc: pocOf(tid), kind: i.kind as string,
      trainer: tid && trainer !== "The trainer" ? { id: tid, name: trainer } : undefined,
      // A dog that isn't ready is the client's to finish, and the app is reminding them: the office's from 3 days before the start
      appUntil: i.kind === "not_ready" && i.booking && i.booking.start_date > addDays(today, 3) ? addDays(i.booking.start_date, -3) : undefined };
    const ICON: Partial<Record<IncidentKind, TodoIcon>> = { client_waiting: "chat", client_pileup: "chat", trainer_silent: "chat", reopened: "chat", ready_to_close: "chat",
      intake_media_missing: "camera", handover_photo_missing: "camera", overbooked: "dog", length_changed: "money", booking_cancelled: "money", hubspot_problem: "deal",
      not_ready: "dog", check_vaccines: "vaccine", trainer_report: "alert" };
    const add = (o: Omit<TodoItem, "key" | "since" | "incidentId" | "dogHref" | "hubspot"> & Partial<TodoItem>) => items.push({ ...base, icon: ICON[i.kind] || "alert", ...o });
    switch (i.kind) {
      case "client_waiting": add({ group: "now", tone: "heart", text: `${client} is waiting for a reply about ${dog}`, detail: waitedSoFar(i), primary: chat ? { ...chat, label: "Reply" } : undefined, quietChatId: i.chat_id || undefined, clear: "noreply",
        chase: chaseFor(i, "client_waiting", { trainerId: i.chat?.trainer_id, trainer, dog, client, bookingId }) }); break;
      case "client_pileup": add({ group: "now", tone: "heart", text: `${client} has sent several messages about ${dog}`, primary: chat ? { ...chat, label: "Reply" } : undefined, quietChatId: i.chat_id || undefined, clear: "noreply",
        chase: chaseFor(i, "client_waiting", { trainerId: i.chat?.trainer_id, trainer, dog, client, bookingId }) }); break;
      // Read by the app (lib/clientNeeds.ts): for the office to answer in the chat, or Handled (answered by phone or email)
      case "client_office": {
        const q = (i.detail || "").replace(/^.*? asked the office: /, "");
        // Only a real money ask is Sean's decision: a refund, a credit, compensation, money back. Owned by Jeroni as the case.
        // Extensions, date changes, postponements and longer programs are the dog's POC's (no refund in them; pay follows the days).
        const decision = /\b(refund\w*|reimburs\w*|money back|my money|compensat\w*|credit|chargeback|prorat\w*|partial refund|pay (me|us) back|give (me|us) back)\b/i.test(q);
        add({ group: "now", tone: decision ? "heart" : "biscuit", text: decision ? `Money ask (Sean decides): ${client} about ${dog}` : `${client} asked the office about ${dog}`, detail: q, primary: chat ? { ...chat, label: "Reply" } : undefined, clear: "handled", decision, ...(decision ? { poc: moneyOwner } : {}) });
        break;
      }
      case "client_urgent": add({ group: "now", tone: "heart", text: `${client}: a message about ${dog} needs a person now`, detail: (i.detail || "").replace(/^[^:]*: /, ""), primary: chat ? { ...chat, label: "Reply" } : undefined, clear: "handled" }); break;
      case "followup_setup": {
        const tid = (i.ref || "").split(":")[1] || "";
        add({ group: "now", tone: "biscuit", text: "Add a dog for follow-ups (not in the app)", detail: i.detail || undefined,
          primary: { label: "Add as follow-up only", href: `/a/bookings/new?followup=1&for=${i.id}${/^[0-9a-f-]{36}$/i.test(tid) ? `&trainer=${tid}` : ""}` } });
        break;
      }
      case "trainer_silent": {
        // From the reminder ladder: 2 days with no post, after 2 reminders. (Before it: a flag every evening with no post.)
        const fromLadder = (i.ref || "").startsWith("nudge:");
        add({ group: "now", tone: "heart", text: fromLadder ? `${trainer} hasn't posted about ${dog} for 2 days` : `${trainer} hasn't posted about ${dog} today`,
          detail: (i.detail || "").replace(/\s*Reminded .*$/, "") || undefined, primary: chat, quietChatId: i.chat_id || undefined,
          chase: chaseFor(i, "update_due", { trainerId: i.chat?.trainer_id, trainer, dog, client, bookingId }) });
        break;
      }
      case "form_chase": {
        const bits = (i.ref || "").split(":"), kind = bits[3] as Kind | undefined;
        const form = kind ? `${kindName(kind).toLowerCase()}${kind === "weekly" ? ` (week ${bits[4]})` : ""}` : "form";
        add({ group: "now", tone: "biscuit", icon: "form", text: `${trainer} hasn't sent ${dog}'s ${form}`, detail: (i.detail || "").replace(/\s*Reminded .*$/, "") || undefined,
          primary: dogHref ? { label: "Open dog", href: dogHref } : undefined, chase: chaseFor(i, "form_late", { trainerId: i.booking?.trainer_id || bk?.trainer_id, trainer, dog, client, bookingId }),
          form: kind && /^[0-9a-f-]{36}$/i.test(bits[2] || "") ? { bookingId: bits[2], kind, week: Number(bits[4]) || 0 } : undefined });
        break;
      }
      case "reopened": add({ group: "week", tone: "biscuit", text: `${client} started a new chat about ${dog}`, primary: chat }); break;
      case "ready_to_close": add({ group: "week", tone: "line", text: `${dog}'s chat can be closed`, primary: chat ? { ...chat, label: "Open chat to close" } : undefined }); break;
      case "intake_media_missing": add({ group: "week", tone: "biscuit", text: `${dog}'s intake form came in without pickup photos or video`, primary: chat }); break;
      case "handover_photo_missing": add({ group: "week", tone: "biscuit", text: `${dog}'s handover has no photo with the trainer`, primary: i.report_id ? { label: "Open form", href: `/a/reports/${i.report_id}` } : chat }); break;
      case "overbooked": add({ group: "now", tone: "heart", text: `${trainer} has more dogs than kennels`, primary: i.booking ? { label: "Open trainer", href: `/a/trainers/${i.booking.trainer_id}` } : undefined }); break;
      case "length_changed": add({ group: "now", tone: "biscuit", text: `${dog}'s program length changed: check it's right in HubSpot`, primary: deal ? { label: "HubSpot deal", href: deal, external: true } : undefined }); break;
      case "booking_cancelled": {
        // Postponed (on standby, waiting for new dates): the dog's POC follows it up, nothing to refund. A real cancellation: Sean decides.
        if (/\bpostponed\b/i.test(i.detail || "")) { add({ group: "now", tone: "biscuit", text: `${dog}'s training is postponed: on standby until new dates`, primary: deal ? { label: "HubSpot deal", href: deal, external: true } : undefined }); break; }
        // Cancelled mid-program (migration 070): the trainer's pay was chosen when it was cancelled, so only the client's refund is Sean's
        if (/Trainer pay:/.test(i.detail || "")) { add({ group: "now", tone: "heart", decision: true, poc: moneyOwner, text: `Money ask (Sean decides): ${dog}'s training was cancelled mid-program, refund for the client?`, primary: deal ? { label: "HubSpot deal", href: deal, external: true } : undefined }); break; }
        add({ group: "now", tone: "heart", decision: true, poc: moneyOwner, text: `Money ask (Sean decides): ${dog}'s training was cancelled, refund or partial pay?`, primary: deal ? { label: "HubSpot deal", href: deal, external: true } : undefined }); break;
      }
      case "hubspot_problem":
        if ((i.ref || "").startsWith("dogname:")) {
          // A dog name on the deal that looks like two dogs, or like a person (lib/dogNames.ts)
          const name = (i.detail || "").match(/^"(.+?)"/)?.[1] || dog, two = /two dogs/.test(i.detail || "");
          add({ group: startsSoon ? "now" : "week", tone: "biscuit", icon: "dog", text: two ? `Looks like 2 dogs in one name: ${name}` : `Dog name looks like a person's: ${name}`,
            detail: `${client}. ${two ? "Put each dog in its own name box (Dog 1, Dog 2…) on the deal." : "Fix the dog's name on the deal."} The app follows within 30 minutes. If the name is right, press Keep dog name.`,
            primary: deal ? { label: "Fix in HubSpot", href: deal, external: true } : undefined, doneLabel: "Keep dog name" });
          break;
        }
        // No start date on the deal usually means it's moved or stalled: offer Postpone (Standby) and Cancel right here
        { const noStart = /no program start date/i.test(i.detail || "");
          add({ group: noStart ? "now" : "week", tone: "biscuit", text: noStart ? `${dog}'s deal has no start date: postponed?` : `Check ${dog}'s HubSpot deal`, primary: deal ? { label: "HubSpot deal", href: deal, external: true } : dogHref ? { label: "Open dog", href: dogHref } : undefined,
            booking: noStart && bookingId && i.booking ? { id: bookingId, move: null, dog, trainer, hasDeal: !!i.booking.hubspot_deal_id } : undefined }); }
        break;
      case "not_ready": add({ group: startsSoon ? "now" : "week", tone: "heart", detail: (i.detail || "").replace(/^.*?isn't ready:\s*/, "Missing: ").replace(/\.$/, "") || undefined, text: `${dog} starts ${i.booking ? short(i.booking.start_date) : "soon"} and isn't ready`, primary: bookingId ? { label: "See what's missing", href: dogPage(bookingId, "before") } : chat }); break;
      case "trainer_report": add({ group: "now", tone: "heart", text: `${trainer} reported an incident with ${dog}`, primary: bookingId ? { label: "Read the report", href: dogPage(bookingId, undefined, "incident-reports") } : chat }); break;
      case "standby_reminder": {
        const dealId = (i.ref || "").replace(/^standby:/, "");
        add({ group: "now", tone: "biscuit", text: "Standby: time to check", detail: i.detail || undefined, hubspot: hubspotDeal(dealId), deal: /^\d+$/.test(dealId) ? dealId : undefined });
        break;
      }
      case "deal_not_booked": {
        const dealId = (i.ref || "").replace(/^deal:/, "");
        const again = /cancelled in the app/i.test(i.detail || "");
        add({ group: "now", tone: "biscuit", text: again ? "Cancelled in the app, still Closed Won in HubSpot" : "Closed Won in HubSpot, not booked yet",
          detail: (i.detail || "").replace(/: (Closed Won|cancelled in the app).*$/, "") || undefined,
          hubspot: hubspotDeal(dealId), deal: /^\d+$/.test(dealId) ? dealId : undefined,
          dogHref: /^\d+$/.test(dealId) ? `/a/deals/${dealId}` : undefined }); // the "Dog" button opens what the client has already told us
        break;
      }
      case "trainer_offer": case "ask_pedro": {
        const m = (i.ref || "").match(/^ask(-expired)?:(.+)$/), a = m ? askOf.get(m[2]) : undefined, expired = !!m?.[1];
        const who = a ? tName.get(a.trainer_id) || "the trainer" : "";
        add({ group: "now", tone: "biscuit", icon: i.kind === "ask_pedro" ? "people" : "message",
          text: i.kind === "ask_pedro" ? (a ? `Ask Pedro: can ${who} take it?` : "For Pedro: a trainer silent on two offers") : expired ? `No reply from ${who}: re-match` : `Check with ${who} before booking`,
          detail: i.detail || undefined, poc: a ? pocOf(a.trainer_id) : undefined, hubspot: a ? hubspotDeal(a.deal_id) : undefined,
          ask: a ? { id: a.id, kind: a.kind, expired, trainer: who, dealId: a.deal_id } : undefined });
        break;
      }
      case "pickup_unconfirmed": case "dropoff_unconfirmed": {
        const move = i.kind === "pickup_unconfirmed" ? "pickup" : "dropoff";
        add({ group: "now", tone: "heart", icon: "dog", text: move === "pickup" ? `${dog}'s pickup isn't confirmed` : `${dog}'s drop-off isn't confirmed`, detail: i.detail || undefined, primary: dogHref ? { label: "Dog", href: dogHref } : undefined,
          booking: bookingId ? { id: bookingId, move, dog, trainer, hasDeal: !!i.booking?.hubspot_deal_id } : undefined });
        break;
      }
      case "followup_request": add({ group: "now", tone: "biscuit", icon: "chat", text: `${client} asked for a follow-up session for ${dog}, not confirmed yet`, detail: i.detail || undefined, primary: dogHref ? { label: "Open dog", href: dogPage(bookingId!, undefined, "followups") } : chat }); break;
      case "followup_report": add({ group: "week", tone: "line", icon: "form", text: `${trainer} hasn't logged ${dog}'s follow-up session`, detail: i.detail || undefined, primary: dogHref ? { label: "Open dog", href: dogPage(bookingId!, undefined, "followups") } : chat }); break;
      case "check_vaccines": add({ group: "now", tone: "biscuit", text: `${dog}'s vaccine records came in`, primary: bookingId ? { label: "Check vaccines", href: dogPage(bookingId, "before", "vaccines") } : chat }); break;
      default: add({ group: NOW_KINDS.includes(i.kind) ? "now" : "week", tone: "biscuit", text: `${INCIDENT_LABEL[i.kind] || i.kind}: ${dog}`, primary: chat || (dogHref ? { label: "Open dog", href: dogHref } : undefined) });
    }
  }

  // ── Forms sent in, waiting for review ──
  for (const r of (reps || []) as unknown as { id: string; kind: Kind; week_number: number; booking_id: string; submitted_at: string | null; trainer_id: string | null; trainers: { name: string } | null; booking: { dog_name: string | null; client_name: string; hubspot_deal_id: string | null } | null }[]) {
    items.push({
      key: `rep:${r.id}`, group: r.kind === "handover" ? "now" : "week", tone: "biscuit", icon: "form", since: r.submitted_at || undefined, poc: pocOf(r.trainer_id),
      text: `${r.trainers?.name || "A trainer"} sent ${r.booking?.dog_name || "a dog"}'s ${kindName(r.kind).toLowerCase()}${r.kind === "weekly" ? ` (week ${r.week_number})` : ""}`,
      detail: r.kind === "handover" ? "Check it, then send it to the client." : undefined,
      primary: { label: "Review", href: `/a/reports/${r.id}` }, dogHref: dogPage(r.booking_id), hubspot: hubspotDeal(r.booking?.hubspot_deal_id)
    });
  }

  // ── Office questions the trainer has since answered in the chat: say so, so the office can confirm with one tap ──
  // (an office question only clears itself when someone in the office replies in that chat; a trainer's reply is shown here)
  try {
    const office = ((incs || []) as unknown as Inc[]).filter((i) => i.kind === "client_office" && i.chat_id);
    if (office.length) {
      const { data: tr } = await sb.from("chat_messages").select("chat_id, sender_name, body, created_at").in("chat_id", office.map((i) => i.chat_id!)).eq("sender_role", "trainer").gte("created_at", office.reduce((a, i) => (i.opened_at < a ? i.opened_at : a), office[0].opened_at)).order("created_at", { ascending: false }).limit(200);
      for (const i of office) {
        const m = ((tr || []) as { chat_id: string; sender_name: string | null; body: string | null; created_at: string }[]).find((x) => x.chat_id === i.chat_id && x.created_at > i.opened_at && x.body);
        const item = items.find((x) => x.key === `inc:${i.id}`);
        if (m && item) { item.detail = `${item.detail || ""}\n${(m.sender_name || "The trainer").split(" ")[0]} replied in the chat: “${m.body!.replace(/\s+/g, " ").slice(0, 160)}”`; item.repliedInChat = true; }
      }
    }
  } catch { /* the item is still there, just without the hint */ }

  // ── A client whose worries are adding up: 2+ office questions or urgent messages in 7 days (one label can't see a pattern) ──
  try {
    const { data: mn } = await sb.from("message_needs").select("chat_id, needs, sent_at").in("needs", ["office", "urgent"]).gte("sent_at", new Date(Date.now() - 7 * 864e5).toISOString()).limit(3000);
    const perChat = new Map<string, { n: number; urgent: number; last: string }>();
    for (const r of (mn || []) as { chat_id: string; needs: string; sent_at: string }[]) { const x = perChat.get(r.chat_id) || { n: 0, urgent: 0, last: "" }; x.n++; if (r.needs === "urgent") x.urgent++; if (r.sent_at > x.last) x.last = r.sent_at; perChat.set(r.chat_id, x); }
    const { data: seen } = await sb.from("work_reasons").select("item").eq("action", "pattern:seen").gte("at", new Date(Date.now() - 7 * 864e5).toISOString()).limit(500);
    const looked = new Set(((seen || []) as { item: string | null }[]).map((r) => r.item));
    const ids = [...perChat.entries()].filter(([, x]) => x.n >= 2).map(([id]) => id).filter((id) => !looked.has(id));
    if (ids.length) {
      const { data: cs } = await sb.from("chats").select("id, title, client_name, trainer_name, trainer_id, status").in("id", ids).eq("status", "open");
      for (const c of (cs || []) as { id: string; title: string | null; client_name: string | null; trainer_name: string | null; trainer_id: string | null }[]) {
        const x = perChat.get(c.id)!;
        items.push({ key: `pattern:${c.id}`, group: "now", tone: "heart", icon: "message", since: x.last, poc: pocOf(c.trainer_id), text: `${c.client_name || "A client"}: ${x.n} worries or questions this week about ${c.title || "their dog"}${x.urgent ? ` (${x.urgent} urgent)` : ""}`,
          detail: `Worth a call, not just replies. Trainer: ${c.trainer_name || "?"}.`, primary: { label: "Open chat", href: `/a/chats/${c.id}` }, pattern: c.id });
      }
    }
  } catch { /* before migration 052: nothing to add */ }

  // ── Trainer messages ──
  // A 👍, "ok" or "thanks" isn't a task: it stays unread in Messages, but only threads with something to answer are on To do
  const byTrainer = new Map<string, { n: number; first: string; last: string; real: boolean }>();
  for (const m of (msgs || []) as { trainer_id: string; created_at: string; body: string }[]) {
    const x = byTrainer.get(m.trainer_id) || { n: 0, first: m.created_at, last: "", real: false };
    byTrainer.set(m.trainer_id, { n: x.n + 1, first: x.first, last: m.body, real: x.real || ruleNeeds(m.body, "text").needs !== "none" });
  }
  for (const [id, x] of byTrainer) if (x.real) items.push({ readTrainer: id,
    key: `msg:${id}`, group: "now", tone: "heart", icon: "message", since: x.first, poc: pocOf(id), text: `${tName.get(id) || "A trainer"} sent you ${x.n > 1 ? `${x.n} messages` : "a message"}`,
    detail: x.last.slice(0, 140), primary: { label: "Reply", href: `/a/messages/${id}` }
  });

  // ── Trainer profiles to check, trainers not signed in ──
  for (const t of (trainers || []) as { id: string; name: string; data_flags: string[] | null; active: boolean }[]) {
    if (t.active && t.data_flags?.length) items.push({ key: `flag:${t.id}`, group: "later", tone: "line", icon: "people", poc: pocOf(t.id), text: `Check ${t.name}'s profile`, detail: t.data_flags.join("; "), primary: { label: "Open trainer", href: `/a/trainers/${t.id}` } });
  }
  // Probation: after a new trainer's 4th finished training, an admin approves or declines
  for (const t of (trainers || []) as { id: string; name: string; active: boolean; probation?: string }[]) {
    if (!t.active || t.probation !== "on") continue;
    const { count } = await sb.from("bookings").select("id", { count: "exact", head: true }).eq("trainer_id", t.id).neq("status", "cancelled").lte("end_date", today);
    if ((count || 0) >= 4) items.push({ key: `prob:${t.id}`, group: "week", tone: "biscuit", icon: "people", poc: pocOf(t.id), text: `Approve or decline probation for ${t.name}`, detail: `${count} trainings finished. Their program pay is at 75% until approved.`, primary: { label: "Decide", href: `/a/trainers/${t.id}#probation` } });
  }
  const notIn = signins.filter((s) => !s.lastSignIn);
  if (notIn.length) items.push({
    key: "signin", group: "later", tone: "line", icon: "people", text: `${notIn.length} trainer${notIn.length > 1 ? "s haven't" : " hasn't"} signed in yet`,
    detail: notIn.slice(0, 6).map((s) => s.name).join(", ") + (notIn.length > 6 ? "…" : ""), primary: { label: "Email them", href: "/a/trainers#signin" }
  });

  // ── Dogs whose program isn't clear (e.g. booked as "4-week"): no training materials and a vague certificate until it's set ──
  {
    const { data: unclear, error: uErr } = await sb.from("bookings").select("id, trainer_id, dog_name, client_name, program, program_choice, start_date")
      .neq("status", "cancelled").gte("end_date", today).not("hubspot_deal_id", "is", null).limit(500);
    if (!uErr) for (const b of (unclear || []) as { id: string; trainer_id: string | null; dog_name: string | null; client_name: string; program: string | null; program_choice: string | null; start_date: string }[]) {
      if (programFor(b.program_choice || "") || programFor(b.program || "") || notAProgram(b.program)) continue;
      items.push({ key: `program:${b.id}`, group: b.start_date <= addDays(today, 7) ? "now" : "week", tone: "biscuit", icon: "dog", poc: pocOf(b.trainer_id),
        text: `Set the program for ${b.dog_name || "the dog"}`, detail: `${b.client_name}: booked as "${b.program || "no program"}". Pick one of the 7 programs so training materials go out.`,
        dogHref: `/a/dogs/${b.id}`, primary: { label: "Set program", href: `/a/dogs/${b.id}#program` } });
    }
  }

  // ── Extensions waiting on a person (migration 074): typed into HubSpot with no word on the price or whether it's paid; or
  //    a payment link that has sat unpaid for 3 days, or with the dog going home within 2 ──
  {
    const { data: ex, error: xErr } = await sb.from("booking_extensions").select("*, bookings!inner(id, dog_name, client_name, trainer_id, status, end_date, trainers(name))")
      .or("charge.is.null,charge.eq.link").gte("created_at", new Date(Date.now() - 120 * 864e5).toISOString()).limit(300);
    type X = Extension & { price: number | string | null; paid_amount: number | string | null; bookings: { id: string; dog_name: string | null; client_name: string; trainer_id: string | null; status: string; end_date: string; trainers: { name: string } | null } };
    if (!xErr) for (const r of (ex || []) as unknown as X[]) {
      const b = r.bookings, x = { ...r, price: r.price == null ? null : Number(r.price), paid_amount: Number(r.paid_amount) || 0 }, st = extStatus(x);
      if (!b || b.status === "cancelled" || st === "paid" || st === "free") continue;
      const dog = b.dog_name || "the dog", who = `${b.client_name}${b.trainers?.name ? ` with ${b.trainers.name}` : ""}`, span = `${short(x.from_date)} to ${short(x.to_date)}`;
      const base = { dogHref: `/a/dogs/${b.id}`, poc: pocOf(b.trainer_id), icon: "money" as const, since: x.created_at };
      if (st === "needs_price") items.push({ ...base, key: `ext:${x.id}`, group: "now", tone: "biscuit", text: `${dog}: ${x.days} extra day${x.days === 1 ? "" : "s"} need a price`,
        detail: `${who}. The stay was made longer in HubSpot (${span}). Set what the client pays and how, or mark it pro bono.`, primary: { label: "Set price", href: `/a/dogs/${b.id}#extensions` } });
      else if (st === "check") items.push({ ...base, key: `ext:${x.id}`, group: "now", tone: "biscuit", text: `${dog}: is the $${Number(x.price).toLocaleString("en-US")} extension paid?`,
        detail: `${who}. ${x.days} extra day${x.days === 1 ? "" : "s"} (${span}), with the price typed in HubSpot. Say whether it's already paid, or send the payment link.`, primary: { label: "Say how it's paid", href: `/a/dogs/${b.id}#extensions` } });
      else if (st === "due" && (b.end_date <= addDays(today, 2) || x.created_at.slice(0, 10) <= addDays(today, -3))) items.push({ ...base, key: `extdue:${x.id}`, group: b.end_date <= addDays(today, 2) ? "now" : "week", tone: "biscuit",
        text: `${dog}: $${Number(x.price).toLocaleString("en-US")} extension not paid yet`, detail: `${who}. ${x.days} extra day${x.days === 1 ? "" : "s"} (${span}). ${x.link_sent_at ? `Link emailed ${short(x.link_sent_at.slice(0, 10))}.` : "The link hasn't been emailed."} Send it again, or mark it paid if it came in another way.`,
        primary: { label: "Open", href: `/a/dogs/${b.id}#extensions` } });
    }
  }

  // ── Cases (HubSpot tickets, migration 078): Sean's join his decisions; one that has sat past its time comes back. Every
  //    other item about a client with an open case carries the case as a chip. ──
  const cases = await openCasesLight(sb).catch(() => []);
  if (cases.length) {
    const now = new Date(), byBooking = new Map(cases.filter((c) => c.booking_id).map((c) => [c.booking_id!, c])), byDeal = new Map(cases.filter((c) => c.deal_id).map((c) => [c.deal_id!, c]));
    for (const i of items) {
      const bid = (i.dogHref || "").match(/\/a\/dogs\/([0-9a-f-]{36})/i)?.[1], did = (i.hubspot || "").match(/\/0-3\/(\d+)/)?.[1];
      const c = (bid && byBooking.get(bid)) || (did && byDeal.get(did)) || null;
      if (c) i.caseOf = { id: c.ticket_id, label: caseLabel(c, now), tone: caseTone(c, now) };
    }
    for (const t of caseTodos(cases, now)) items.push({
      key: t.key, group: t.group, tone: t.tone, icon: "deal", decision: t.decision, since: t.since, text: t.text, detail: t.detail, poc: t.decision ? "Sean" : moneyOwner,
      primary: { label: "Open case", href: `/a/cases#c-${t.ticketId}` }, dogHref: t.bookingId ? `/a/dogs/${t.bookingId}` : undefined, hubspot: ticketUrl(t.ticketId)
    });
  }
  // A client asking the office, an urgent message, worries adding up or a money ask, with no case yet: one tap to open one
  for (const i of items) {
    const bid = (i.dogHref || "").match(/\/a\/dogs\/([0-9a-f-]{36})/i)?.[1];
    if (bid && i.hubspot && !i.caseOf && !i.key.startsWith("case") && (i.decision || i.pattern || ["client_office", "client_urgent", "client_pileup", "booking_cancelled"].includes(i.kind || ""))) i.caseNew = `/a/dogs/${bid}?case=new#case`;
  }

  // ── Background jobs that stopped running (alerts, emails and syncs depend on them) ──
  for (const c of await cronProblems().catch(() => [])) items.push({
    key: `cron:${c.name}`, group: "now", tone: "heart", icon: "alert",
    text: c.lastAt ? `Background job stopped: ${c.label}` : `Background job hasn't run yet: ${c.label}`,
    detail: `${c.lastAt ? `Last ran ${new Date(c.lastAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ET.` : ""}${c.error ? ` Error: ${c.error}` : ""} Check Vercel → Crons and the function logs.`.trim()
  });

  // ── Late forms (shown as one group on the page) ──
  const withForms = bookings.filter((b) => b.reports_enabled);
  const rows: RowLike[] = [];
  for (let i = 0; i < withForms.length; i += 150) {
    const { data } = await sb.from("reports").select("id, booking_id, kind, week_number, status, submitted_at, due_by").in("booking_id", withForms.slice(i, i + 150).map((b) => b.id));
    rows.push(...((data || []) as RowLike[]));
  }
  const forms = todos(withForms, rows).map((t) => ({ ...t, trainerName: tName.get(t.booking.trainer_id) || "", poc: pocOf(t.booking.trainer_id) }));
  const late = forms.filter((t) => !t.beforeApp && (t.state === "overdue" || t.state === "changes"));
  const beforeApp = forms.filter((t) => t.beforeApp && t.state !== "waiting");

  const order: Record<TodoGroup, number> = { now: 0, week: 1, later: 2 };
  items.sort((a, b) => order[a.group] - order[b.group] || Number(!!b.decision) - Number(!!a.decision) || (a.since || "~").localeCompare(b.since || "~")); // decisions for Sean first
  // Payslips waiting for approval: one small count, not the whole pay run
  if (!isDemo()) {
    const { data: drafts } = await sb.from("payslips").select("id, pay_runs(submit_date, period_start, period_end)").eq("status", "draft").limit(200);
    const list = (drafts || []) as unknown as { pay_runs: { submit_date: string; period_start: string; period_end: string } | null }[];
    if (list.length) {
      const r = list.map((x) => x.pay_runs).filter(Boolean).sort((a, b) => a!.submit_date.localeCompare(b!.submit_date))[0];
      items.push({ key: "pay", group: isPayMonday(todayIso()) ? "now" : "week", tone: "biscuit", icon: "pay", text: `${list.length} payslip${list.length > 1 ? "s" : ""} to approve`, detail: r ? periodLabel(r.period_start, r.period_end) : undefined, primary: { label: "Open payslips", href: "/a/trainers?view=pay" } });
    }
  }
  // Every POC written on an active trainer's profile, for the filter (even ones with nothing on To do right now)
  const pocs = [...new Map(((trainers || []) as { active: boolean; poc: string | null }[]).filter((t) => t.active).map((t) => String(t.poc || "").replace(/\s+/g, " ").trim()).filter(Boolean).map((p) => [p.toLowerCase(), p] as const)).values()].sort((a, b) => a.localeCompare(b));
  if (items.some((x) => x.key === "training-paused") && !pocs.includes("Sean")) pocs.push("Sean");
  await applyParks(items, sb).catch(() => null); // which are parked, which came back, which the app still has
  return { items, late, beforeApp, pocs };
}
