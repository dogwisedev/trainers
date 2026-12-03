import { BrandLogo } from "@/components/BrandLogo";
import { signOut } from "@/app/actions";
import { getViewer } from "@/lib/data";
import { redirect } from "next/navigation";
import { homeFor } from "@/lib/access";

export const dynamic = "force-dynamic";
// A staff login with no pages ticked in Control (or someone who has left HubSpot): nothing to open.
export default async function NoAccess() {
  const v = await getViewer();
  if (!v) redirect("/login");
  if (homeFor(v) !== "/no-access") redirect(homeFor(v));
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-5">
      <div className="panel w-full max-w-md p-6 text-center">
        <div className="mb-4 flex justify-center"><BrandLogo width={157} height={50} /></div>
        <h1 className="text-h2 font-extrabold">No pages yet</h1>
        <p className="mt-2 text-body text-ink-soft">You&apos;re signed in as {v.email || v.name}, but no pages are switched on for you. Ask Alma or Sean.</p>
        <form action={signOut} className="mt-5"><button className="btn-ghost w-full">Sign out</button></form>
      </div>
    </main>
  );
}
