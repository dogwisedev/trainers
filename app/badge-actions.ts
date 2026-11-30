"use server";
import { revalidatePath } from "next/cache";
import { audited } from "@/lib/audit";
import { getViewer } from "@/lib/data";
import { isDemo, serviceClient } from "@/lib/supabase";

type R = { ok: boolean; message: string };
/** A trainer's own choices: fold streaks and badges away altogether, or just skip the "new badge" card on Today. */
export async function setBadgePrefsAction(hidden: boolean, newsOff: boolean): Promise<R> {
  if (isDemo()) return { ok: false, message: "Demo mode." };
  const v = await getViewer();
  if (!v || v.role !== "trainer" || !v.trainerId) return { ok: false, message: "Sign in again." };
  const { error } = await serviceClient().from("trainers").update({ badges_hidden: hidden, badge_news_off: newsOff }).eq("id", v.trainerId);
  revalidatePath("/t", "layout");
  return error ? { ok: false, message: /badges_hidden|badge_news_off|schema cache/i.test(error.message) ? "This isn't switched on yet (migration 073)." : error.message } : { ok: true, message: "Saved." };
}
/** The "new badge" card was seen: it doesn't come back. */
export async function badgesSeenAction(): Promise<void> {
  if (isDemo()) return;
  const v = await getViewer();
  if (!v || v.role !== "trainer" || !v.trainerId) return;
  await serviceClient().from("trainer_badges").update({ seen_at: new Date().toISOString() }).eq("trainer_id", v.trainerId).is("seen_at", null).then(() => null, () => null);
  revalidatePath("/t", "layout");
}
/** Admin: when a trainer started with Dogwise (the "It's Been 84 Years" badge is the one that reaches back before the app counted). */
export async function setStartedOnAction(trainerId: string, date: string): Promise<R> {
  return audited("setStartedOnAction", { trainerId, date }, async () => {
    if (isDemo()) return { ok: false, message: "Demo mode." };
    const v = await getViewer();
    if (!v || v.role !== "admin") return { ok: false, message: "Admins only." };
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > new Date().toISOString().slice(0, 10) || date < "2005-01-01")) return { ok: false, message: "Pick a date in the past." };
    const { error } = await serviceClient().from("trainers").update({ started_on: date || null }).eq("id", trainerId);
    revalidatePath(`/a/trainers/${trainerId}`);
    return error ? { ok: false, message: /started_on|schema cache/i.test(error.message) ? "Run migration 073 in Supabase first." : error.message } : { ok: true, message: date ? "Saved. Their time with Dogwise counts from this date." : "Cleared." };
  });
}
