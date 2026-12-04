// Control: who may open which staff page, and locked logins (migration 075). Pure rules: no database, no HubSpot.
//
//  - Two owners, written here. They always have every page plus Control, and can never be locked or changed from the app.
//  - Everyone else on staff: the pages ticked for them in Control. The list of people comes from HubSpot's active users.
//  - Someone who was a HubSpot user and no longer is loses access by itself. A staff login HubSpot has never known is only
//    flagged in Control ("Not a HubSpot user") and keeps what it had, until an owner decides.
//  - Before migration 075 is run, everything is as it was: every admin has every office page.

/** The owners' sign-in emails. To change who the owners are, change this list and deploy. */
export const OWNERS = ["alma@dogwiseacademy.com", "sdevereux@dogwiseacademy.com"];
export const isOwner = (email: string | null | undefined) => !!email && OWNERS.includes(email.trim().toLowerCase());
/** The owners by name, and what Control calls each of them. */
export const OWNER_CARD: Record<string, { name: string; tag: string }> = {
  "alma@dogwiseacademy.com": { name: "Alma Somerville", tag: "Night's Watch" },
  "sdevereux@dogwiseacademy.com": { name: "Sean Devereux", tag: "Owner" }
};

/** A name that says nothing about who it is: the shared "Dogwise Admin" a login is made with, or an email address. */
export const vagueName = (n: string | null | undefined) => { const s = (n || "").replace(/\s+/g, " ").trim(); return !s || s.includes("@") || /^(the )?(dogwise( academy)?( (admin|team|office|staff|sales))?|admin|office|team|staff|someone|user)$/i.test(s); };
/** Who this is, most trusted first: an owner's own name, the name HubSpot has (kept on their Control row), the name on
 *  their app login, and last their email (never a guess). Vague names ("Dogwise Admin") are passed over. */
export function staffName(email: string, hubspot?: string | null, login?: string | null): string {
  const e = email.trim().toLowerCase(), clean = (n: string | null | undefined) => (n || "").replace(/\s+/g, " ").trim();
  return OWNER_CARD[e]?.name || [hubspot, login].map(clean).find((n) => !vagueName(n)) || e;
}

export type PageKey = "todo" | "dogs" | "chats" | "sales" | "trainers" | "payslips" | "tower" | "pulse" | "settings" | "log" | "my_sales";
export const PAGES: { key: PageKey; label: string; what: string; home: string }[] = [
  { key: "todo", label: "To do", what: "The office list, and checking forms", home: "/a" },
  { key: "dogs", label: "Dogs", what: "Dog pages, booking a dog, extending and cancelling", home: "/a/dogs" },
  { key: "chats", label: "Chats", what: "Client chats and trainer messages", home: "/a/chats" },
  { key: "sales", label: "Sales", what: "Everyone's sales and balances", home: "/a/sales" },
  { key: "trainers", label: "Trainers", what: "Trainer profiles, kennels, training materials", home: "/a/trainers" },
  { key: "payslips", label: "Payslips", what: "Payslips, pay runs and pay rates", home: "/a/trainers?view=pay" },
  { key: "tower", label: "Tower", what: "Risk, decisions, the watch list and cases", home: "/a/tower" },
  { key: "pulse", label: "Pulse", what: "The dashboard", home: "/a/pulse" },
  { key: "settings", label: "Settings", what: "Terms & Conditions and form checklists", home: "/a/terms" },
  { key: "log", label: "Activity log", what: "Everything everyone did, by day", home: "/a/log" },
  { key: "my_sales", label: "My sales", what: "A salesperson's own sales (for people with no office pages)", home: "/s" }
];
const KEYS = PAGES.map((p) => p.key);
/** What every admin could open before Control existed. */
export const OFFICE_DEFAULT: PageKey[] = ["todo", "dogs", "chats", "sales", "trainers", "payslips", "tower", "settings"];
export const cleanPages = (list: unknown): PageKey[] => (Array.isArray(list) ? KEYS.filter((k) => list.includes(k)) : []);

export type AccessRow = { email: string; user_id: string | null; name: string | null; pages: string[]; in_hubspot: boolean; seen_in_hubspot: boolean; hubspot_checked_at: string | null; updated_by: string | null; updated_at: string | null;
  /** Migration 077. added_by: put on (or kept on) the list by hand, by this owner. removed_at: taken off the list. */
  added_by?: string | null; removed_at?: string | null; removed_by?: string | null };
export type Lock = { user_id: string; email: string | null; until: string | null; reason: string | null; auto: boolean; locked_by: string | null; locked_at: string };

/** Is this lock in force now? (No end time = until someone unlocks.) */
export const lockActive = (l: Pick<Lock, "until"> | null | undefined, now = Date.now()) => !!l && (l.until == null || Date.parse(l.until) > now);
/** Was a HubSpot user, isn't any more: access is off (unless an owner has since added them back by hand). */
export const leftHubspot = (r: Pick<AccessRow, "in_hubspot" | "seen_in_hubspot" | "added_by"> | null | undefined) => !!r && r.seen_in_hubspot && !r.in_hubspot && !r.added_by;

/** The pages someone may open. `row`: their line in Control (null = none). `noTable`: migration 075 isn't run yet. */
export function pagesFor(o: { email: string | null | undefined; role: string; row: AccessRow | null | undefined; noTable?: boolean }): PageKey[] {
  if (o.role !== "admin" && o.role !== "sales") return [];
  if (isOwner(o.email)) return [...KEYS];
  if (o.noTable || !o.row) return o.role === "admin" ? [...OFFICE_DEFAULT] : ["my_sales"]; // as it was before Control
  if (leftHubspot(o.row) || o.row.removed_at) return [];
  const pages = cleanPages(o.row.pages);
  return o.role === "admin" ? pages.filter((p) => p !== "my_sales") : pages.filter((p) => p === "my_sales");
}
/** The login's role in the database follows the pages: any office page = admin, otherwise sales (which can read far less). */
export const roleFor = (pages: string[]): "admin" | "sales" => (cleanPages(pages).some((p) => p !== "my_sales") ? "admin" : "sales");
export const can = (v: { pages?: string[] } | null | undefined, page: PageKey | PageKey[]) => !!v && (Array.isArray(page) ? page : [page]).some((p) => (v.pages || []).includes(p));
/** Where someone lands: their first page. Nothing ticked = a page that says so. */
export function homeFor(v: { role: string; pages?: string[] }): string {
  if (v.role === "trainer") return "/t";
  if (v.role === "client") return "/c";
  const first = PAGES.find((p) => (v.pages || []).includes(p.key) && (v.role === "admin" ? p.key !== "my_sales" : p.key === "my_sales"));
  return first ? first.home : "/no-access";
}

// ── Locks ──
export type LockChoice = "day" | "week" | "date" | "open";
export const LOCK_CHOICES: { key: LockChoice; label: string }[] = [{ key: "day", label: "24 hours" }, { key: "week", label: "7 days" }, { key: "date", label: "Until a date" }, { key: "open", label: "Until I unlock" }];
/** When a lock ends: an ISO moment, or null for "until unlocked". `date` (YYYY-MM-DD) is the day it opens again, 9 AM Eastern. */
export function lockUntil(choice: LockChoice, date: string | null | undefined, now = Date.now()): string | null {
  if (choice === "day") return new Date(now + 24 * 3600e3).toISOString();
  if (choice === "week") return new Date(now + 7 * 24 * 3600e3).toISOString();
  if (choice === "date") {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Pick the day the lock ends.");
    const t = Date.parse(`${date}T14:00:00Z`); // 9 AM Eastern in winter, 10 AM in summer
    if (!(t > now)) throw new Error("Pick a day after today.");
    if (t > now + 366 * 24 * 3600e3) throw new Error("That's more than a year away. Choose \"Until I unlock\" instead.");
    return new Date(t).toISOString();
  }
  return null;
}
/** The same lock for Supabase's own ban ("none" lifts it). Open-ended = 100 years. */
export const banFor = (until: string | null, now = Date.now()) => (until == null ? "876000h" : `${Math.max(1, Math.ceil((Date.parse(until) - now) / 3600e3))}h`);

// ── The HubSpot feed ──
export type HubUser = { email: string; name: string };
/** What changes when HubSpot's list of active users is read: who is new, who has left, who is back. `tooMany`: so many
 *  people would lose access at once that the list is more likely wrong than right, so nothing should be changed. */
export function hubspotDiff(rows: AccessRow[], users: HubUser[]): { add: HubUser[]; here: string[]; left: string[]; back: string[]; gone: string[]; tooMany: boolean } {
  const now = new Map(users.filter((u) => /^\S+@\S+\.\S+$/.test(u.email)).map((u) => [u.email.trim().toLowerCase(), u]));
  const known = new Map(rows.map((r) => [r.email, r]));
  const add = [...now.values()].filter((u) => !known.has(u.email.trim().toLowerCase())).map((u) => ({ email: u.email.trim().toLowerCase(), name: u.name }));
  const here = rows.filter((r) => now.has(r.email)).map((r) => r.email);
  const left = rows.filter((r) => r.in_hubspot && !now.has(r.email) && !isOwner(r.email)).map((r) => r.email);       // newly gone
  const gone = rows.filter((r) => !now.has(r.email)).map((r) => r.email);                                             // not there (new or old)
  const back = rows.filter((r) => r.seen_in_hubspot && !r.in_hubspot && now.has(r.email)).map((r) => r.email);
  const were = rows.filter((r) => r.in_hubspot).length;
  return { add, here, left, back, gone, tooMany: left.length >= 3 && left.length * 2 >= were };
}

export type StaffState = "owner" | "locked" | "left" | "flagged" | "no_login" | "off" | "on" | "added";
/** One word for where a person stands, for the Control list. */
export function staffState(o: { email: string; row: AccessRow | null; hasLogin: boolean; locked: boolean; pages: string[] }): StaffState {
  if (isOwner(o.email)) return "owner";
  if (o.locked) return "locked";
  if (leftHubspot(o.row)) return "left";
  if (!o.hasLogin) return "no_login";
  if (!o.pages.length) return "off";
  return o.row?.in_hubspot ? "on" : o.row?.added_by ? "added" : "flagged"; // flagged: has access, HubSpot has never known this login, and no owner has said it's fine
}
