import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { hubspotConfigured, listOwners } from "./hubspot";
import { userIdByEmail } from "./userLookup";
import { sendSignInLink } from "./authEmail";
import { auditSystem } from "./audit";
import { AccessRow, Lock, PageKey, StaffState, banFor, cleanPages, hubspotDiff, isOwner, lockActive, pagesFor, roleFor, staffState } from "./access";

// Control, the part that touches the database, HubSpot and Supabase's login service (migration 075). Rules: lib/access.ts.

/** Lock a login: the app turns them away at once, Supabase refuses new sign-ins, open sessions are ended and their phone
 *  stops getting notifications. Returns what couldn't be done (the lock in the app holds regardless). */
export async function lockLogin(sb: SupabaseClient, o: { userId: string; email: string | null; until: string | null; reason: string; by: string; auto?: boolean }): Promise<string[]> {
  const problems: string[] = [];
  const { error } = await sb.from("login_locks").upsert({ user_id: o.userId, email: o.email, until: o.until, reason: o.reason.slice(0, 300) || null, auto: !!o.auto, locked_by: o.by, locked_at: new Date().toISOString() });
  if (error) throw new Error(/login_locks|schema cache/i.test(error.message) ? "Run migration 075 in Supabase first (Control)." : error.message);
  const ban = await sb.auth.admin.updateUserById(o.userId, { ban_duration: banFor(o.until) } as never);
  if (ban.error) problems.push(`Supabase didn't take the ban (${ban.error.message}): the app still turns them away, but ban them in Supabase too.`);
  const end = await sb.rpc("end_sessions", { p_user: o.userId });
  if (end.error) problems.push("Their open sessions couldn't be ended in Supabase (the app still turns them away on their next click).");
  await sb.from("push_subscriptions").delete().eq("user_id", o.userId); // no chat previews on a locked phone; they turn notifications on again after
  return problems;
}
export async function unlockLogin(sb: SupabaseClient, userId: string): Promise<string[]> {
  const { error } = await sb.from("login_locks").delete().eq("user_id", userId);
  if (error) throw new Error(error.message);
  const ban = await sb.auth.admin.updateUserById(userId, { ban_duration: "none" } as never);
  return ban.error ? [`Supabase didn't lift the ban (${ban.error.message}): lift it there too, or they can't sign in.`] : [];
}

/** Reads HubSpot's active users into Control. New people appear with no pages. Someone who has left HubSpot is marked,
 *  loses their pages and has their login locked (it opens again by itself if they come back). If HubSpot can't be read, or
 *  the list looks wrong (half the staff gone at once), nothing is changed. */
export async function syncStaff(opts: { fresh?: boolean; sb?: SupabaseClient } = {}): Promise<{ ok: boolean; note: string; added: number; left: string[]; back: string[] }> {
  const out = { ok: false, note: "", added: 0, left: [] as string[], back: [] as string[] };
  if (!hubspotConfigured()) return { ...out, note: "HubSpot isn't connected." };
  const sb = opts.sb || serviceClient();
  const { data: raw, error } = await sb.from("staff_access").select("*");
  if (error) return { ...out, note: "Migration 075 isn't run yet." };
  let users: { email: string; name: string }[];
  try { users = (await listOwners(!!opts.fresh)).filter((u) => u.email).map((u) => ({ email: u.email, name: u.name })); }
  catch (e) { return { ...out, note: `HubSpot couldn't be read (${(e as Error).message}). Nothing changed.` }; }
  if (!users.length) return { ...out, note: "HubSpot gave an empty list of users. Nothing changed." };
  const rows = (raw || []) as AccessRow[], d = hubspotDiff(rows, users), now = new Date().toISOString();
  if (d.tooMany) {
    const note = `HubSpot's list of users is missing ${d.left.length} of the ${rows.filter((r) => r.in_hubspot).length} people it had (${d.left.join(", ")}). That looks like a HubSpot problem, so nobody's access was changed. If it's right, lock them in Control.`;
    await auditSystem("Control: HubSpot's user list looked wrong", note, { ok: false, error: "Too many people missing at once", link: "/a/control" });
    return { ...out, note };
  }
  if (d.add.length) { const { error: e } = await sb.from("staff_access").insert(d.add.map((u) => ({ email: u.email, name: u.name, pages: [], in_hubspot: true, seen_in_hubspot: true, hubspot_checked_at: now, updated_by: "HubSpot" }))); if (!e) out.added = d.add.length; }
  if (d.here.length) await sb.from("staff_access").update({ in_hubspot: true, seen_in_hubspot: true, hubspot_checked_at: now }).in("email", d.here);
  if (d.gone.length) await sb.from("staff_access").update({ in_hubspot: false, hubspot_checked_at: now }).in("email", d.gone);
  for (const u of users) { const r = rows.find((x) => x.email === u.email.trim().toLowerCase()); if (r && !r.name && u.name) await sb.from("staff_access").update({ name: u.name }).eq("email", r.email); }
  // Left HubSpot since the last look: lock the login (this is the removal the team asked for)
  for (const email of d.left) {
    const r = rows.find((x) => x.email === email)!, id = r.user_id || await userIdByEmail(email).catch(() => null);
    out.left.push(email);
    if (!id) { await auditSystem("Control: left HubSpot", `${r.name || email} is no longer a HubSpot user. They had no app login, so there was nothing to lock.`, { link: "/a/control" }); continue; }
    // The same email can be a trainer's (or client's) login: that isn't a staff login, so leaving HubSpot doesn't lock it
    const { data: pr } = await sb.from("profiles").select("role").eq("id", id).maybeSingle();
    const role = (pr as { role: string } | null)?.role;
    if (role !== "admin" && role !== "sales") { await auditSystem("Control: left HubSpot", `${r.name || email} is no longer a HubSpot user. Their app login is a ${role || "login with no profile"}, not staff, so it was left alone.`, { link: "/a/control" }); continue; }
    try { await lockLogin(sb, { userId: id, email, until: null, reason: "No longer a HubSpot user", by: "HubSpot", auto: true }); await auditSystem("Control: locked a login", `${r.name || email} is no longer a HubSpot user, so their app login is locked and their pages are off.`, { link: "/a/control" }); }
    catch (e) { await auditSystem("Control: couldn't lock a login", `${r.name || email} left HubSpot but the lock failed: ${(e as Error).message}`, { ok: false, error: (e as Error).message, link: "/a/control" }); }
  }
  // Back in HubSpot: a lock the app put on by itself comes off (their pages are as they were)
  for (const email of d.back) {
    const r = rows.find((x) => x.email === email)!;
    if (!r.user_id) continue;
    const { data: l } = await sb.from("login_locks").select("*").eq("user_id", r.user_id).maybeSingle();
    if (l && (l as Lock).auto) { await unlockLogin(sb, r.user_id).catch(() => []); out.back.push(email); await auditSystem("Control: unlocked a login", `${r.name || email} is a HubSpot user again, so the lock the app put on came off.`, { link: "/a/control" }); }
  }
  return { ...out, ok: true, note: `${users.length} HubSpot users read.` };
}

export type StaffEntry = { email: string; name: string; userId: string | null; pages: PageKey[]; saved: PageKey[]; state: StaffState; inHubspot: boolean; role: string | null; lastSignIn: string | null; lock: Lock | null; bannedUntil: string | null };
export type OtherLock = { userId: string; email: string; role: string | null; lock: Lock };
/** Everyone for the Control page: HubSpot's users, plus any staff login HubSpot doesn't know, with where each stands. */
export async function staffList(sb: SupabaseClient = serviceClient()): Promise<{ ready: boolean; staff: StaffEntry[]; others: OtherLock[] }> {
  const { data: raw, error } = await sb.from("staff_access").select("*");
  if (error) return { ready: false, staff: [], others: [] };
  const rows = (raw || []) as AccessRow[];
  const [{ data: profs }, { data: lockRows }] = await Promise.all([sb.from("profiles").select("id, role, display_name").in("role", ["admin", "sales"]), sb.from("login_locks").select("*")]);
  const profiles = (profs || []) as { id: string; role: string; display_name: string | null }[], locks = ((lockRows || []) as Lock[]).filter((l) => lockActive(l));
  // Each login's email, last sign-in and Supabase ban, straight from the login service
  const ids = [...new Set([...rows.map((r) => r.user_id), ...profiles.map((p) => p.id), ...locks.map((l) => l.user_id)].filter((x): x is string => !!x))].slice(0, 120);
  const users = new Map<string, { email: string; last: string | null; banned: string | null }>();
  await Promise.all(ids.map(async (id) => { const { data } = await sb.auth.admin.getUserById(id); const u = data?.user as { email?: string; last_sign_in_at?: string | null; banned_until?: string | null } | undefined; if (u?.email) users.set(id, { email: u.email.toLowerCase(), last: u.last_sign_in_at || null, banned: u.banned_until && Date.parse(u.banned_until) > Date.now() ? u.banned_until : null }); }));
  const idOf = new Map([...users.entries()].map(([id, u]) => [u.email, id]));
  const emails = [...new Set([...rows.map((r) => r.email), ...profiles.map((p) => users.get(p.id)?.email).filter((x): x is string => !!x)])];
  const staff = emails.map((email): StaffEntry => {
    const row = rows.find((r) => r.email === email) || null, userId = row?.user_id || idOf.get(email) || null, prof = profiles.find((p) => p.id === userId) || null, u = userId ? users.get(userId) : undefined;
    const lock = locks.find((l) => l.user_id === userId) || null, role = prof?.role || null;
    const pages = role ? pagesFor({ email, role, row }) : [];
    return { email, name: row?.name || prof?.display_name || email, userId, saved: row ? cleanPages(row.pages) : pages, pages, inHubspot: !!row?.in_hubspot, role, lastSignIn: u?.last || null, lock, bannedUntil: u?.banned || null,
      state: staffState({ email, row, hasLogin: !!prof, locked: !!lock || !!u?.banned, pages }) };
  });
  const order: Record<StaffState, number> = { owner: 0, flagged: 1, left: 2, locked: 3, on: 4, off: 5, no_login: 6 };
  staff.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
  const staffIds = new Set(staff.map((s) => s.userId));
  const others: OtherLock[] = [];
  for (const l of locks.filter((x) => !staffIds.has(x.user_id))) {
    const { data: p } = await sb.from("profiles").select("role").eq("id", l.user_id).maybeSingle();
    others.push({ userId: l.user_id, email: users.get(l.user_id)?.email || l.email || "", role: (p as { role: string } | null)?.role || null, lock: l });
  }
  return { ready: true, staff, others };
}

/** A login made elsewhere in the app (the Sales page's "invite") gets its page in Control too, so it works and shows there. */
export async function grantPage(sb: SupabaseClient, emailIn: string, userId: string, name: string | null, page: PageKey) {
  const email = emailIn.trim().toLowerCase();
  const { data, error } = await sb.from("staff_access").select("*").eq("email", email).maybeSingle();
  if (error) return; // migration 075 not run: everything is as before
  const r = data as AccessRow | null;
  await sb.from("staff_access").upsert({ email, user_id: userId, name: r?.name || name, pages: cleanPages([...(r?.pages || []), page]), in_hubspot: r?.in_hubspot ?? false, seen_in_hubspot: r?.seen_in_hubspot ?? false, hubspot_checked_at: r?.hubspot_checked_at ?? null, updated_by: "Sales page", updated_at: new Date().toISOString() });
}

/** Sets someone's pages. A first page makes their login (and emails them a sign-in code); the login's role in the database
 *  follows the pages. Owners can't be changed here. */
export async function setPages(sb: SupabaseClient, emailIn: string, pagesIn: string[], by: string): Promise<string> {
  const email = emailIn.trim().toLowerCase(), pages = cleanPages(pagesIn);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("That isn't an email address.");
  if (isOwner(email)) throw new Error("Owners always have every page. To change who the owners are, change the list in the code.");
  const { data: row, error } = await sb.from("staff_access").select("*").eq("email", email).maybeSingle();
  if (error) throw new Error("Run migration 075 in Supabase first (Control).");
  const r = row as AccessRow | null;
  let userId = r?.user_id || await userIdByEmail(email), made = false;
  const { data: prof } = userId ? await sb.from("profiles").select("role").eq("id", userId).maybeSingle() : { data: null };
  const role = (prof as { role: string } | null)?.role || null;
  if (role === "trainer" || role === "client") throw new Error(`${email} is already a ${role}'s login in the app, and a login can only be one thing. Give them a staff login on another email address.`);
  if (pages.length && !userId) {
    const c = await sb.auth.admin.createUser({ email, email_confirm: true });
    if (c.error || !c.data?.user) throw new Error(c.error?.message || "Couldn't make their login.");
    userId = c.data.user.id; made = true;
  }
  if (userId && (pages.length || role)) {
    const want = pages.length ? roleFor(pages) : "sales"; // nothing ticked: the role that can read least
    const { error: e } = role ? await sb.from("profiles").update({ role: want }).eq("id", userId) : await sb.from("profiles").insert({ id: userId, role: want, display_name: r?.name || email });
    if (e) throw new Error(e.message);
  }
  const { error: e2 } = await sb.from("staff_access").upsert({ email, user_id: userId || null, name: r?.name || null, pages, in_hubspot: r?.in_hubspot ?? false, seen_in_hubspot: r?.seen_in_hubspot ?? false, hubspot_checked_at: r?.hubspot_checked_at ?? null, updated_by: by, updated_at: new Date().toISOString() });
  if (e2) throw new Error(e2.message);
  let mailed = "";
  if (made) { try { await sendSignInLink(email); mailed = " Their login was made and a sign-in email is on its way."; } catch (e) { mailed = ` Their login was made, but the sign-in email didn't go (${(e as Error).message}). They can use "Email me a code" on the sign-in page.`; } }
  return `${r?.name || email}: ${pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : "no pages"}.${mailed}`;
}
