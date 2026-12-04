"use server";
// Control (owners only; migration 075, lib/access.ts): each person's pages, locking and unlocking a login, and reading
// HubSpot's list of users now. Owners are written in the code and can't be changed, locked or unlocked from here.
import { revalidatePath } from "next/cache";
import { audited } from "@/lib/audit";
import { getViewer } from "@/lib/data";
import { isDemo, serviceClient } from "@/lib/supabase";
import { LockChoice, isOwner, lockUntil } from "@/lib/access";
import { addPerson, lockLogin, removePerson, setPages, syncStaff, unlockLogin } from "@/lib/accessData";
import { userIdByEmail } from "@/lib/userLookup";

type R = { ok: boolean; message: string };
const DEMO: R = { ok: false, message: "Demo mode: nothing saves." };
async function owner() {
  const v = await getViewer();
  if (!v || !v.owner) throw new Error("Only Alma and Sean can do this.");
  return v;
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "");

/** The pages one person may open. A first page makes their login and emails them a sign-in code. */
export async function savePagesAction(email: string, pages: string[]): Promise<R> {
  return audited("savePagesAction", { email, pages: pages.join(", ") || "none" }, async () => {
    if (isDemo()) return DEMO;
    try { const v = await owner(); const message = await setPages(serviceClient(), email, pages, v.name); revalidatePath("/", "layout"); return { ok: true, message }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}

/** Lock a login (staff, trainer or client) for a while, or until it's unlocked. */
export async function lockLoginAction(email: string, choice: LockChoice, date: string, reason: string): Promise<R> {
  return audited("lockLoginAction", { email, choice, date, reason }, async () => {
    if (isDemo()) return DEMO;
    try {
      const v = await owner(), e = email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(e)) return { ok: false, message: "Type the email they sign in with." };
      if (isOwner(e)) return { ok: false, message: "Owners can't be locked from the app." };
      const until = lockUntil(choice, date);
      const id = await userIdByEmail(e);
      if (!id) return { ok: false, message: `${e} has no login in the app, so there's nothing to lock.` };
      const problems = await lockLogin(serviceClient(), { userId: id, email: e, until, reason: reason.trim(), by: v.name });
      revalidatePath("/", "layout");
      return { ok: true, message: `${e} is locked ${until ? `until ${when(until)}` : "until you unlock it"}. Their open sessions are ended and their notifications are off.${problems.length ? ` ${problems.join(" ")}` : ""}` };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}

export async function unlockLoginAction(userId: string): Promise<R> {
  return audited("unlockLoginAction", { userId }, async () => {
    if (isDemo()) return DEMO;
    try {
      await owner();
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return { ok: false, message: "That login wasn't found. Refresh the page." };
      const problems = await unlockLogin(serviceClient(), userId);
      revalidatePath("/", "layout");
      return { ok: true, message: `Unlocked. They can sign in again (and need to turn notifications back on).${problems.length ? ` ${problems.join(" ")}` : ""}` };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}

/** Add someone who isn't a HubSpot user, with their pages (migration 077). `pages: null` = keep a flagged login as it is. */
export async function addPersonAction(email: string, name: string, pages: string[] | null): Promise<R> {
  return audited("addPersonAction", { email, name, pages: pages === null ? "kept as they are" : pages.join(", ") || "none" }, async () => {
    if (isDemo()) return DEMO;
    try { const v = await owner(); const message = await addPerson(serviceClient(), email, name, pages, v.name); revalidatePath("/", "layout"); return { ok: true, message }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}

/** Take someone off Control: pages gone, staff login deleted. */
export async function removePersonAction(email: string): Promise<R> {
  return audited("removePersonAction", { email }, async () => {
    if (isDemo()) return DEMO;
    try { const v = await owner(); const message = await removePerson(serviceClient(), email, v.name); revalidatePath("/", "layout"); return { ok: true, message }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}

/** Read HubSpot's users now (it happens by itself every 30 minutes). */
export async function refreshStaffAction(): Promise<R> {
  if (isDemo()) return DEMO;
  try {
    await owner();
    const r = await syncStaff({ fresh: true });
    revalidatePath("/a/control");
    return { ok: r.ok, message: `${r.note}${r.added ? ` ${r.added} new.` : ""}${r.left.length ? ` Left HubSpot, now locked: ${r.left.join(", ")}.` : ""}${r.back.length ? ` Back, unlocked: ${r.back.join(", ")}.` : ""}` };
  } catch (e) { return { ok: false, message: (e as Error).message }; }
}
