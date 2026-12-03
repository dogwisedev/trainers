import { BrandLogo } from "@/components/BrandLogo";
import { signOut } from "@/app/actions";
import { getViewer, lockSeen } from "@/lib/data";
import { redirect } from "next/navigation";
import { homeFor } from "@/lib/access";

export const dynamic = "force-dynamic";
// Where a locked login lands (Control, lib/access.ts). Says so plainly, and lets them sign out.
export default async function Locked() {
  const v = await getViewer();
  if (v) redirect(homeFor(v)); // not locked (any more)
  const until = lockSeen().until;
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-5">
      <div className="panel w-full max-w-md p-6 text-center">
        <div className="mb-4 flex justify-center"><BrandLogo width={157} height={50} /></div>
        <h1 className="text-h2 font-extrabold">This login is locked</h1>
        <p className="mt-2 text-body text-ink-soft">{until ? `It opens again on ${new Date(until).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" })}.` : "It stays locked until the Dogwise team opens it again."} If you think this is a mistake, email <a className="font-semibold underline" href="mailto:info@dogwiseacademy.com">info@dogwiseacademy.com</a>.</p>
        <form action={signOut} className="mt-5"><button className="btn-ghost w-full">Sign out</button></form>
      </div>
    </main>
  );
}
