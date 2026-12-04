import Link from "next/link";
import { serviceClient } from "@/lib/supabase";
import { casesByTrainer } from "@/lib/cases";
import { nice } from "@/lib/caseRules";

/** Pulse → Trainers: cases (HubSpot tickets) per trainer, opened in the range and open now. Nothing before migration 078. */
export async function TrainerCases({ from, label }: { from: string; label: string }) {
  const rows = (await (async () => casesByTrainer(`${from}T05:00:00Z`, serviceClient()))().catch(() => [])).filter((r) => r.opened || r.open); // never takes the page down with it
  if (!rows.length) return null;
  const opened = rows.reduce((n, r) => n + r.opened, 0), open = rows.reduce((n, r) => n + r.open, 0);
  return (
    <section className="mt-6" aria-label="Cases">
      <h2 className="mb-2 text-lead font-extrabold">Cases <span className="text-small font-normal text-ink-soft">{label}: {opened} opened, {open} open now</span></h2>
      <ul className="panel divide-y divide-line">{rows.slice(0, 15).map((r) => (
        <li key={r.trainerId || r.trainer} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-body">
          {r.trainerId ? <Link prefetch={false} href={`/a/trainers/${r.trainerId}`} className="min-w-0 flex-1 basis-40 truncate font-bold hover:underline">{r.trainer}</Link> : <b className="min-w-0 flex-1 basis-40 truncate">{r.trainer}</b>}
          <span className="tabular-nums"><b>{r.opened}</b> <span className="text-small text-ink-soft">opened</span></span>
          <span className={`tabular-nums ${r.open ? "text-bad" : "text-ink-soft"}`}><b>{r.open}</b> <span className="text-small">open now</span></span>
          {r.reasons.length > 0 && <span className="w-full text-small text-ink-soft">{r.reasons.map((x) => nice(x)).join(", ")}</span>}
        </li>))}</ul>
      <p className="mt-2 text-small"><Link prefetch={false} href="/a/cases" className="font-semibold text-lav-deep hover:underline">Open the cases</Link> <span className="text-ink-faint">· the trainer is the one on the ticket, or the one named at the top of it.</span></p>
    </section>
  );
}
