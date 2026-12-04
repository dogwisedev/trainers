import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/data";
import { isDemo } from "@/lib/supabase";
import { casesBoard } from "@/lib/cases";
import { CaseRow, openDays, overdue, parseSubject, quietDays } from "@/lib/caseRules";
import { CaseBody, CaseChips, OpenHash, RefreshCases } from "@/components/CasePanel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cases: every open HubSpot ticket, worked from here or from HubSpot (they stay the same). Sean's first, then the ones
 *  that have gone quiet, then the rest. Admins with the Tower page. */
export default async function Cases() {
  await requireRole("admin", "tower");
  if (isDemo()) return <p className="panel p-6 text-ink-soft">Cases need HubSpot: not available in demo mode.</p>;
  const board = await casesBoard(30);
  const sean = board.open.filter((c) => c.for_sean).sort((a, b) => (a.sean_since || a.created_at || "").localeCompare(b.sean_since || b.created_at || ""));
  const quiet = board.open.filter((c) => !c.for_sean && overdue(c)).sort((a, b) => quietDays(b) - quietDays(a));
  const rest = board.open.filter((c) => !c.for_sean && !overdue(c)).sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  const byTrainer = new Map<string, number>();
  for (const c of board.open) byTrainer.set(c.trainer || "No trainer named", (byTrainer.get(c.trainer || "No trainer named") || 0) + 1);
  const stale = !board.syncedAt || Date.now() - Date.parse(board.syncedAt) > 10 * 60e3;
  const row = (c: CaseRow) => (
    <li key={c.ticket_id}>
      <details id={`c-${c.ticket_id}`} className="group scroll-mt-20">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-paper/50">
          <span className="min-w-0 flex-1 basis-56"><b>{parseSubject(c.subject).rest || c.subject || "Ticket"}</b><span className="block truncate text-small text-ink-soft">{[c.trainer, c.open ? (openDays(c) ? `open ${openDays(c)} day${openDays(c) === 1 ? "" : "s"}` : "opened today") : ""].filter(Boolean).join(" · ")}</span></span>
          <CaseChips c={c} />
        </summary>
        <div className="border-t border-line bg-paper/30 px-4 py-4">
          {c.booking_id && <p className="mb-2 text-small"><Link prefetch={false} href={`/a/dogs/${c.booking_id}#case`} className="font-semibold underline">Open {c.dog || "the dog"}&apos;s page</Link></p>}
          <CaseBody c={c} chips={false} />
        </div>
      </details>
    </li>
  );
  const section = (title: string, hint: string, list: CaseRow[]) => list.length > 0 && (
    <section className="mt-6">
      <h2 className="mb-1 text-lead font-extrabold">{title} <span className="font-normal text-ink-soft">{list.length}</span></h2>
      <p className="mb-2 text-small text-ink-soft">{hint}</p>
      <ul className="panel divide-y divide-line overflow-hidden">{list.map(row)}</ul>
    </section>
  );
  return (
    <>
      <OpenHash />
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <Link prefetch={false} href="/a/tower" className="grid h-10 w-10 place-items-center rounded-full hover:bg-mint-wash" aria-label="Back to the Tower"><ChevronLeft /></Link>
        <div className="min-w-0 flex-1"><h1 className="text-h2 font-extrabold leading-tight">Cases</h1><p className="text-body text-ink-soft">The same tickets as HubSpot. Change one here or there: both stay the same.</p></div>
        {board.ready && <RefreshCases syncedAt={board.syncedAt} auto={stale} />}
      </div>
      {!board.ready ? <p className="panel p-5 text-body text-ink-soft">Cases switch on once <b className="text-ink">078_cases.sql</b> has been run in Supabase.</p> : <>
        {board.open.length > 0 && <p className="mt-3 text-body text-ink-soft"><b className="text-ink">{board.open.length}</b> open · <b className="text-ink">{sean.length}</b> with Sean · <b className="text-ink">{quiet.length}</b> gone quiet. By trainer: {[...byTrainer.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(", ")}.</p>}
        {!board.open.length && <p className="panel mt-4 p-5 text-body text-ink-soft">{board.syncedAt ? "No open cases." : "Reading the tickets from HubSpot for the first time…"}</p>}
        {section("With Sean", "Waiting on Sean's decision, longest first.", sean)}
        {section("Gone quiet", "Nothing new for longer than this stage should take. Chase, move it on, or close it.", quiet)}
        {section("Open", "Moving along. Newest first.", rest)}
        {board.closed.length > 0 && (
          <details className="mt-6">
            <summary className="cursor-pointer text-body font-semibold text-ink-soft underline">Closed in the last 30 days ({board.closed.length})</summary>
            <ul className="panel mt-2 divide-y divide-line overflow-hidden">{board.closed.map(row)}</ul>
          </details>
        )}
      </>}
    </>
  );
}
