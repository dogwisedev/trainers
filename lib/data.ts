import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import seed from "./demo-seed.json";
import { isDemo, serverClient } from "./supabase";
import { Booking, Message, TimeOff, Trainer, Viewer } from "./types";
import { PAGES, PageKey, can, homeFor } from "./access";
import { accessFor } from "./accessFor";

const demo = seed as unknown as { trainers: Trainer[]; bookings: Booking[]; time_off: TimeOff[] };
const DEMO_MESSAGES: Message[] = [
  { id: "m1", trainer_id: demo.trainers[5].id, sender_role: "trainer", sender_name: demo.trainers[5].name, body: "Hi team, I can take one more for the 3-week program starting Nov 1 if you have someone in Dallas.", created_at: new Date(Date.now() - 3 * 3600e3).toISOString(), read_at: null },
  { id: "m2", trainer_id: demo.trainers[5].id, sender_role: "admin", sender_name: "Dogwise team", body: "Perfect, we have a lead nearby. Will confirm by tonight.", created_at: new Date(Date.now() - 2 * 3600e3).toISOString(), read_at: null },
  { id: "m3", trainer_id: demo.trainers[3].id, sender_role: "trainer", sender_name: demo.trainers[3].name, body: "Heads up: pickup for Moose moved to Saturday morning.", created_at: new Date(Date.now() - 26 * 3600e3).toISOString(), read_at: null }
];

/** Who is looking. Demo mode: pick a role with ?as=admin or ?as=<trainerId> on /login. */
// Looked up once per request, however many layouts, pages and helpers ask for it (each lookup is 3 round trips to Supabase).
export const getViewer = cache(loadViewer);
async function loadViewer(): Promise<Viewer | null> {
  if (isDemo()) {
    const as = cookies().get("demo_as")?.value;
    if (!as) return null;
    if (as === "admin") return { userId: "demo-admin", role: "admin", trainerId: null, name: "Dogwise team", demo: true, pages: PAGES.map((p) => p.key), owner: true };
    if (as === "client") return { userId: "demo-client", role: "client", trainerId: null, name: "Rolanda", demo: true };
    const t = demo.trainers.find((x) => x.id === as);
    return t ? { userId: "demo-" + t.id, role: "trainer", trainerId: t.id, name: t.name, demo: true } : null;
  }
  const sb = serverClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (!p) return null;
  let name = p.display_name || user.email || "";
  if (p.role === "trainer" && p.trainer_id) {
    const { data: t } = await sb.from("trainers").select("name").eq("id", p.trainer_id).maybeSingle();
    name = t?.name || name;
  }
  // Control (migration 075): a locked login is treated as signed out everywhere; staff get the pages ticked for them
  const acc = await accessFor(user.id, user.email, p.role);
  if (acc.lock) { lockSeen().until = acc.lock.until; lockSeen().locked = true; return null; }
  return { userId: user.id, role: p.role, trainerId: p.trainer_id, name, demo: false, passwordSet: p.password_set !== false, email: user.email || "", pages: acc.pages, owner: acc.owner };
}
/** Set while this request is being answered, when the person is signed in but their login is locked. */
export const lockSeen = cache(() => ({ locked: false, until: null as string | null }));

export const homeOf = (role: string) => (role === "admin" ? "/a" : role === "client" ? "/c" : role === "sales" ? "/s" : "/t");
/** The page must be opened by this kind of login. `page`: for staff, they must also have that page ticked in Control
 *  (any one of a list). Without it they go to their own first page; a locked login goes to /locked. */
export async function requireRole(role: "admin" | "trainer" | "client" | "sales", page?: PageKey | PageKey[]): Promise<Viewer> {
  const v = await getViewer();
  if (!v) redirect(lockSeen().locked ? "/locked" : "/login");
  if (v.role !== role) redirect(homeFor(v));
  if ((role === "admin" || role === "sales") && !(v.pages || []).length) redirect("/no-access");
  if (page && !can(v, page)) redirect(homeFor(v));
  return v;
}
/** Only the two owners (lib/access.ts). Everyone else lands on their own first page. */
export async function requireOwner(): Promise<Viewer> {
  const v = await requireRole("admin");
  if (!v.owner) redirect(homeFor(v));
  return v;
}

export async function listTrainers(opts: { includeInactive?: boolean } = {}): Promise<Trainer[]> {
  if (isDemo()) return demo.trainers.filter((t) => opts.includeInactive || t.active).sort((a, b) => a.name.localeCompare(b.name));
  let q = serverClient().from("trainers").select("*").order("name");
  if (!opts.includeInactive) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as Trainer[];
}

export async function getTrainer(id: string): Promise<Trainer | null> {
  if (isDemo()) return demo.trainers.find((t) => t.id === id) || null;
  const { data } = await serverClient().from("trainers").select("*").eq("id", id).maybeSingle();
  return data as Trainer | null;
}

export async function listBookings(opts: { trainerId?: string; from?: string } = {}): Promise<Booking[]> {
  if (isDemo()) return demo.bookings.filter((b) => (!opts.trainerId || b.trainer_id === opts.trainerId) && (!opts.from || b.end_date >= opts.from)).map((b) => ({ ...b, program: b.program || `${b.weeks}-week`, notes: null, hubspot_deal_id: null }));
  let q = serverClient().from("bookings").select("*").order("start_date");
  if (opts.trainerId) q = q.eq("trainer_id", opts.trainerId);
  if (opts.from) q = q.gte("end_date", opts.from);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as Booking[];
}

export async function listTimeOff(opts: { trainerId?: string; from?: string } = {}): Promise<TimeOff[]> {
  if (isDemo()) return demo.time_off.filter((o) => (!opts.trainerId || o.trainer_id === opts.trainerId) && (!opts.from || o.end_date >= opts.from));
  let q = serverClient().from("time_off").select("*").order("start_date");
  if (opts.trainerId) q = q.eq("trainer_id", opts.trainerId);
  if (opts.from) q = q.gte("end_date", opts.from);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data as TimeOff[];
}

export async function listMessages(trainerId: string): Promise<Message[]> {
  if (isDemo()) return DEMO_MESSAGES.filter((m) => m.trainer_id === trainerId);
  const { data } = await serverClient().from("messages").select("*").eq("trainer_id", trainerId).order("created_at").limit(300);
  return (data || []) as Message[];
}

export type Thread = { trainer: Trainer; last: Message; unread: number };
export async function listThreads(): Promise<Thread[]> {
  const trainers = await listTrainers({ includeInactive: true });
  const msgs: Message[] = isDemo()
    ? DEMO_MESSAGES
    : (((await serverClient().from("messages").select("*").order("created_at", { ascending: false }).limit(1000)).data) || []) as Message[];
  const by = new Map<string, Thread>();
  for (const m of [...msgs].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const t = trainers.find((x) => x.id === m.trainer_id);
    if (!t) continue;
    const th = by.get(t.id) || { trainer: t, last: m, unread: 0 };
    if (m.sender_role === "trainer" && !m.read_at) th.unread++;
    by.set(t.id, th);
  }
  return [...by.values()].sort((a, b) => b.last.created_at.localeCompare(a.last.created_at));
}

// Unread counts for the nav badges: a count query, not "download every message and count them" (this runs on every page).
export async function unreadForTrainer(trainerId: string): Promise<number> {
  if (isDemo()) return DEMO_MESSAGES.filter((m) => m.trainer_id === trainerId && m.sender_role === "admin" && !m.read_at).length;
  const { count } = await serverClient().from("messages").select("id", { count: "exact", head: true }).eq("trainer_id", trainerId).eq("sender_role", "admin").is("read_at", null);
  return count || 0;
}
export async function unreadForAdmin(): Promise<number> {
  if (isDemo()) return DEMO_MESSAGES.filter((m) => m.sender_role === "trainer" && !m.read_at).length;
  const { count } = await serverClient().from("messages").select("id", { count: "exact", head: true }).eq("sender_role", "trainer").is("read_at", null);
  return count || 0;
}
