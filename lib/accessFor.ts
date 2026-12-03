import "server-only";
import { serviceClient } from "./supabase";
import { AccessRow, Lock, PageKey, isOwner, lockActive, pagesFor } from "./access";

// Asked on every page: what may this person open, and is their login locked? Kept apart from lib/accessData.ts so that
// lib/data.ts doesn't pull in HubSpot and email just to answer it.

/** What this signed-in person may open, and whether their login is locked. Never throws: if the tables aren't there
 *  (migration 075 not run) or can't be read, staff get what they had before Control and nobody is treated as locked. */
export async function accessFor(userId: string, email: string | null | undefined, role: string): Promise<{ pages: PageKey[]; owner: boolean; lock: Lock | null }> {
  const owner = isOwner(email) && (role === "admin" || role === "sales");
  if (owner) return { pages: pagesFor({ email, role, row: null }), owner: true, lock: null }; // owners can't be locked or cut
  try {
    const sb = serviceClient(), staff = role === "admin" || role === "sales";
    const [l, r] = await Promise.all([
      sb.from("login_locks").select("*").eq("user_id", userId).maybeSingle(),
      staff && email ? sb.from("staff_access").select("*").eq("email", email.trim().toLowerCase()).maybeSingle() : Promise.resolve({ data: null, error: null })
    ]);
    const lock = !l.error && l.data && lockActive(l.data as Lock) ? (l.data as Lock) : null;
    return { pages: pagesFor({ email, role, row: r.error ? null : (r.data as AccessRow | null), noTable: !!r.error }), owner: false, lock };
  } catch { return { pages: pagesFor({ email, role, row: null, noTable: true }), owner: false, lock: null }; }
}

