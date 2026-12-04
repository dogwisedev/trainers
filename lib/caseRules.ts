// Cases (migration 078): the rules, with no database or HubSpot in them, so they can be tested on their own.
// A case IS a HubSpot ticket in the Support Pipeline. The words below are HubSpot's own (the team already knows them).

export type CaseRow = {
  ticket_id: string; deal_id: string | null; booking_id: string | null; subject: string; tag: string | null; for_sean: boolean; sean_since: string | null;
  stage: string | null; stage_since: string | null; priority: string | null; reason: string | null; resolution: string | null; source: string | null;
  trainer: string | null; trainer_id: string | null; client: string | null; dog: string | null; owner_id: string | null; content: string | null; next_step: string | null;
  open: boolean; created_at: string | null; modified_at: string | null; closed_at: string | null; opened_by: string | null; synced_at?: string;
};

export const TICKET_PIPELINE = "0", TICKET_OPEN = "1", TICKET_CLOSED = "4";
/** HubSpot "Current Stage", in the order a case usually moves. The value is what HubSpot stores (its own spelling). */
export const STAGES = ["New", "Investigating", "Waiting for QA reply", "Waiting for client reply", "No answer from the client", "Sheduling FollowUp", "FollowUp Confirmed", "Resolution sent", "Pending Closure"];
export const REASONS = ["Refund", "Complaint", "Follow Up Request", "Result Issues", "Health Issues", "Trainer Issues", "Communication Issues", "Dog Care", "T&C", "Cancellations", "Others"];
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"];
export const RESOLUTIONS = ["Full Refund", "Partial Refund", "Declined Resolution", "Accepted Resolution", "No Answer"];
export const SOURCES: [string, string][] = [["PHONE", "Phone"], ["EMAIL", "Email"], ["SMS", "Text"], ["CHAT", "Chat"], ["Trainer", "The trainer"], ["POC", "The POC"], ["Follow Up Contact", "Follow-up contact"], ["FORM", "A form"]];

const NICE: Record<string, string> = { "Sheduling FollowUp": "Scheduling follow-up", "FollowUp Confirmed": "Follow-up confirmed", "Waiting for client reply": "Waiting for the client", "No answer from the client": "No answer from the client", "Waiting for QA reply": "Waiting for QA", "Follow Up Request": "Follow-up request", "Others": "Other", "T&C": "Terms", "Result Issues": "Results", "Health Issues": "Health", "Trainer Issues": "The trainer", "Communication Issues": "Communication", "Dog Care": "Dog care", "Cancellations": "Cancellation", LOW: "Low", MEDIUM: "Medium", HIGH: "High", URGENT: "Urgent" };
/** HubSpot's value, as the app shows it (spelling fixed, shorter). */
export const nice = (v: string | null | undefined) => (v ? NICE[v] || v : "");
/** The team's subject tags in words: "FU" → "Follow-up", "FU/Refund" → "Follow-up, refund". Sean's tag says who, not what: no words. */
export const tagWords = (tag: string | null | undefined) => {
  const w = String(tag || "").split("/").map((t) => t.trim()).filter((t) => t && !/^sean$/i.test(t)).map((t) => (/^fup?$/i.test(t) ? "follow-up" : /^cxl$/i.test(t) ? "cancellation" : t.toLowerCase())).join(", ");
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : "";
};
/** What a case is about: HubSpot's Reason when it's set, else the subject's tag in words. */
export const aboutOf = (c: { reason: string | null; tag: string | null }) => nice(c.reason) || tagWords(c.tag);
export const ticketUrl = (id: string) => `https://app.hubspot.com/contacts/21869370/record/0-5/${id}`;

/** "[Sean] Ashley/Maverick " → { tag: "Sean", forSean: true, rest: "Ashley/Maverick" }. "[FU/Refund] x" keeps its tag. */
export function parseSubject(subject: string | null | undefined): { tag: string | null; forSean: boolean; rest: string } {
  const s = String(subject || "").trim(), m = s.match(/^\[([^\]]{1,24})\]\s*/);
  if (!m) return { tag: null, forSean: false, rest: s };
  return { tag: m[1].trim(), forSean: /^sean$/i.test(m[1].trim()), rest: s.slice(m[0].length).trim() };
}
/** The tag a case gets from its reason (the team's habit: [Refund], [FU]); none for the others. */
export const tagFor = (reason: string | null | undefined) => (reason === "Refund" || reason === "Cancellations" ? "Refund" : reason === "Follow Up Request" || reason === "Result Issues" ? "FU" : null);
/** The subject with a new tag in front (null = no tag). */
export const withTag = (subject: string, tag: string | null) => `${tag ? `[${tag}] ` : ""}${parseSubject(subject).rest}`.trim();

/** "Ashley/Maverick", "Jocelyn Narvaez/Raylee", "Chelsea / Loki", "Linda/Onya (CXL)" → client and dog. */
export function namesFrom(subject: string): { client: string; dog: string } {
  const rest = parseSubject(subject).rest, i = rest.indexOf("/");
  if (i < 0) return { client: rest.trim(), dog: "" };
  return { client: rest.slice(0, i).trim(), dog: rest.slice(i + 1).replace(/\s*\(.*\)\s*$/, "").trim() };
}

const norm = (s: string) => s.toLowerCase().replace(/["“”'’.]/g, "").replace(/\s*\(former\)\s*/g, " ").replace(/\s+/g, " ").trim();
/** Whose case it is: the ticket's own Trainer field first; then a trainer named at the top of the description
 *  ("Client X/Dog | Jerry Self | Glendale AZ…", "…program with Mike Colt in…"); then the booking's trainer. */
export function trainerOf(o: { field: string | null | undefined; content: string | null | undefined; booking?: { id: string; name: string } | null; trainers: { id: string; name: string }[] }): { id: string | null; name: string | null } {
  const byName = new Map(o.trainers.map((t) => [norm(t.name), t]));
  const f = String(o.field || "").trim();
  if (f && !/^no trainer$/i.test(f)) { const hit = byName.get(norm(f)); return { id: hit?.id || null, name: hit?.name || f.replace(/\s*\(former\)\s*$/i, "") }; }
  const head = norm(String(o.content || "").slice(0, 420));
  let best: { at: number; t: { id: string; name: string } } | null = null;
  for (const [n, t] of byName) {
    if (n.split(" ").length < 2) continue; // a first name alone is too easy to match by accident
    const at = head.search(new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`));
    if (at >= 0 && (!best || at < best.at)) best = { at, t };
  }
  if (best) return { id: best.t.id, name: best.t.name };
  return o.booking ? { id: o.booking.id, name: o.booking.name } : { id: null, name: null };
}

const days = (from: string | null | undefined, now: Date) => (from && Date.parse(from) ? Math.max(0, Math.floor((now.getTime() - Date.parse(from)) / 864e5)) : 0);
/** Whole days since the case was last touched in HubSpot or moved stage, whichever is later. */
export const quietDays = (c: Pick<CaseRow, "stage_since" | "modified_at" | "created_at">, now = new Date()) => {
  const last = [c.stage_since, c.modified_at, c.created_at].filter((x) => x && Date.parse(x)).sort().pop();
  return days(last, now);
};
export const openDays = (c: Pick<CaseRow, "created_at">, now = new Date()) => days(c.created_at, now);
export const seanDays = (c: Pick<CaseRow, "sean_since" | "created_at">, now = new Date()) => days(c.sean_since || c.created_at, now);

/** The clock: how many quiet days a case may sit at each stage before it comes back on To do, and what to ask then. */
export const CLOCK: Record<string, { days: number; ask: string }> = {
  "": { days: 2, ask: "Nobody has said where it's at. Set the stage." },
  "New": { days: 1, ask: "Not picked up yet." },
  "Investigating": { days: 4, ask: "No movement. What's the next step?" },
  "Waiting for QA reply": { days: 2, ask: "Still waiting on QA." },
  "Waiting for client reply": { days: 4, ask: "Still no word from the client. Chase once more, or close it." },
  "No answer from the client": { days: 7, ask: "The client never answered. Close it?" },
  "Sheduling FollowUp": { days: 5, ask: "Is the follow-up session booked yet?" },
  "FollowUp Confirmed": { days: 10, ask: "Did the follow-up session happen? Close it, or say what's next." },
  "Resolution sent": { days: 5, ask: "The resolution went out. Did the client accept? Close it?" },
  "Pending Closure": { days: 3, ask: "Ready to close." }
};
/** A case that has sat too long where it is: how long, and the nudge. Null while it's within its time (or closed, or Sean's). */
export function overdue(c: CaseRow, now = new Date()): { quiet: number; limit: number; ask: string } | null {
  if (!c.open || c.for_sean) return null;
  const rule = CLOCK[c.stage || ""] || CLOCK.Investigating, quiet = quietDays(c, now);
  return quiet >= rule.days ? { quiet, limit: rule.days, ask: rule.ask } : null;
}

const d = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
/** The one-line label for the chip: "Case open · Refund · Waiting for the client · 3 days". */
export function caseLabel(c: CaseRow, now = new Date()): string {
  if (!c.open) return `Case closed${c.resolution ? ` · ${c.resolution}` : ""}`;
  const bits = [c.for_sean ? "With Sean" : "Case open", aboutOf(c), c.for_sean ? "" : nice(c.stage)];
  const n = c.for_sean ? seanDays(c, now) : openDays(c, now);
  return [...bits.filter(Boolean), n ? d(n) : "today"].join(" · ");
}
export const caseTone = (c: CaseRow, now = new Date()): "heart" | "biscuit" | "line" => (!c.open ? "line" : c.for_sean || c.priority === "URGENT" || overdue(c, now) ? "heart" : "biscuit");

/** The last "Next step: …" in the description (the team ends each entry with one). */
export function nextStep(content: string | null | undefined): string {
  const all = [...String(content || "").matchAll(/next steps?:\s*([^\n]+(?:\n(?!\n)[^\n]+)*)/gi)];
  return all.length ? all[all.length - 1][1].replace(/\s+/g, " ").trim() : "";
}

const dayET = (at: Date) => at.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
/** A new line for the running log, the way the team writes theirs: a dated entry at the end. */
export function withEntry(content: string | null | undefined, text: string, by: string, at = new Date()): string {
  const words = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const entry = `${dayET(at)}, ${by.split(" ")[0]}: ${words}`;
  const old = String(content || "").replace(/\s+$/, "");
  return (old ? `${old}\n\n${entry}` : entry).slice(-60000);
}

/** The first lines of a case opened from the app, in the team's own format:
 *  "Client Ashley Zwierzynski/Maverick | Nicole Murray | IN 46563 | Big Puppy | 3 weeks | $3,000 paid | Program start Dec 6 2026." */
export function headerLine(o: { client: string; dog: string; trainer?: string | null; place?: string | null; program?: string | null; weeks?: number | null; paid?: number | null; total?: number | null; start?: string | null; end?: string | null; today: string }): string {
  const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).replace(",", "");
  const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const when = o.start && o.start > o.today ? `Program start ${day(o.start)}` : o.end && o.end <= o.today ? `Program ended ${day(o.end)}` : o.start && o.end ? `In training, ${day(o.start)} to ${day(o.end)}` : "";
  const paid = o.paid != null && o.paid > 0 ? `${money(o.paid)} paid${o.total && o.total > o.paid ? ` of ${money(o.total)}` : ""}` : o.total ? `${money(o.total)} program, nothing paid yet` : "";
  return `Client ${[o.client, o.dog].filter(Boolean).join("/")}${[o.trainer, o.place, o.program, o.weeks ? `${o.weeks} week${o.weeks === 1 ? "" : "s"}` : "", paid, when].filter(Boolean).map((x) => ` | ${x}`).join("")}.`;
}
/** The subject of a case opened from the app: "[Refund] Ashley/Maverick", as the team names theirs. */
export function subjectFor(o: { client: string; dog: string; reason: string; forSean: boolean }): string {
  const first = o.client.trim().split(/\s+/)[0] || "Client", tag = o.forSean ? "Sean" : tagFor(o.reason);
  return `${tag ? `[${tag}] ` : ""}${first}/${o.dog || "dog"}`;
}

/** What differs between the copy and a fresh read (only these columns are written). */
export function changed(a: CaseRow | undefined, b: CaseRow): boolean {
  if (!a) return true;
  const keys: (keyof CaseRow)[] = ["deal_id", "booking_id", "subject", "tag", "for_sean", "sean_since", "stage", "stage_since", "priority", "reason", "resolution", "source", "trainer", "trainer_id", "client", "dog", "owner_id", "content", "next_step", "open", "created_at", "modified_at", "closed_at"];
  const same = (x: unknown, y: unknown) => (x == null || x === "") && (y == null || y === "") ? true : typeof x === "string" && typeof y === "string" && Date.parse(x) && Date.parse(y) && /^\d{4}-\d\d-\d\dT/.test(x) ? Date.parse(x) === Date.parse(y) : x === y;
  return keys.some((k) => !same(a[k], b[k]));
}

/** What a case puts on To do. Sean's cases are his decisions (b); a case that has sat past its time comes back (c). */
export type CaseTodo = { key: string; ticketId: string; group: "now" | "week"; tone: "heart" | "biscuit"; decision: boolean; text: string; detail: string; since: string | undefined; bookingId: string | null; dealId: string | null; trainerId: string | null };
export function caseTodos(rows: CaseRow[], now = new Date()): CaseTodo[] {
  const out: CaseTodo[] = [];
  for (const c of rows) {
    if (!c.open) continue;
    const who = parseSubject(c.subject).rest || [c.client, c.dog].filter(Boolean).join("/") || "A case";
    const why = aboutOf(c);
    const base = { ticketId: c.ticket_id, bookingId: c.booking_id, dealId: c.deal_id, trainerId: c.trainer_id };
    if (c.for_sean) {
      const n = seanDays(c, now);
      out.push({ ...base, key: `case:${c.ticket_id}`, group: "now", tone: "heart", decision: true, since: c.sean_since || c.created_at || undefined,
        text: `Case for Sean: ${who}${why ? ` (${why.toLowerCase()})` : ""}`,
        detail: [`With Sean ${n ? `for ${d(n)}` : "since today"}${c.trainer ? `, trainer ${c.trainer}` : ""}.`, c.next_step || ""].filter(Boolean).join(" ") });
      continue;
    }
    const late = overdue(c, now);
    if (!late) continue;
    const hot = late.quiet >= late.limit * 2 || c.priority === "URGENT";
    out.push({ ...base, key: `casewait:${c.ticket_id}`, group: hot ? "now" : "week", tone: hot ? "heart" : "biscuit", decision: false, since: [c.stage_since, c.modified_at].filter(Boolean).sort().pop() || undefined,
      text: `Case gone quiet: ${who}${why ? ` (${why.toLowerCase()})` : ""}`,
      detail: [`${nice(c.stage) || "No stage set"}, nothing new for ${d(late.quiet)}. ${late.ask}`, c.next_step ? `Last next step: ${c.next_step}` : ""].filter(Boolean).join(" ") });
  }
  return out;
}
