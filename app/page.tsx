import { redirect } from "next/navigation";
import { getViewer, lockSeen } from "@/lib/data";
import { homeFor } from "@/lib/access";
import { isDemo, serverClient } from "@/lib/supabase";

export default async function Home() {
  const v = await getViewer();
  if (v) redirect(homeFor(v));
  if (lockSeen().locked) redirect("/locked");
  // Signed in but no profile yet: say so instead of bouncing to the login screen.
  if (!isDemo()) {
    const { data: { user } } = await serverClient().auth.getUser();
    if (user) redirect(`/login?error=noprofile&detail=${encodeURIComponent(user.email || "")}`);
  }
  redirect("/login");
}
