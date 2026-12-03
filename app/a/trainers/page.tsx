import { PayRunDates } from "@/components/PayRunDates";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { listBookings, listTimeOff, listTrainers, requireRole } from "@/lib/data";
import { can } from "@/lib/access";
import { soonestOpening, weekUsage } from "@/lib/capacity";
import { short, todayIso, weekStart, weeksFrom } from "@/lib/dates";
import { Row, TrainerList } from "./TrainerList";
import { PayslipBoard } from "@/components/PayslipBoard";
import { buildDrafts, currentRunDate, getRun } from "@/lib/payrollData";
import { mileageFlags } from "@/lib/tripRoutes";
import { serverClient } from "@/lib/supabase";
import { isPayMonday, periodLabel, runDates, usDate } from "@/lib/payroll";
import { isDemo } from "@/lib/supabase";
import { trainerSignins } from "@/lib/trainerSignin";
import { SigninHello } from "@/components/SigninHello";
import { KennelOverview } from "@/components/KennelOverview";
import { auditCall } from "@/lib/audit";

export default async function Trainers({ searchParams }: { searchParams: { view?: string; run?: string } }) {
  const me = await requireRole("admin", ["trainers", "payslips"]);
  // Control: the Payslips view needs the Payslips page, the list and kennels need Trainers. With only one of the two, that's the one shown.
  const mayPay = can(me, "payslips"), mayList = can(me, "trainers");
  const payView = mayPay && (searchParams.view === "pay" || !mayList);
  const kennels = mayList && searchParams.view === "kennels";
  const current = await currentRunDate();
  // A run from the link (Past pay runs): any run that exists, including ones made under the old pay calendar
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.run || "") ? searchParams.run! : null;
  const saved = asked && !isDemo() ? (await serverClient().from("pay_runs").select("submit_date").eq("submit_date", asked).maybeSingle()).data : null;
  const submit = asked && (saved || isPayMonday(asked)) ? asked : current;
  // The current run refreshes itself whenever the Payslips view opens: every booked day in its two weeks,
  // trained yet or not. Approved payslips and hand edits are left alone; archived runs are never touched.
  let refreshError: string | null = null;
  if (payView && !isDemo() && submit === current) {
    try {
      const b = await buildDrafts(serverClient(), submit);
      if (b.changedNames.length) await auditCall("payslipDraftsRefreshed", { period: periodLabel(b.run.period_start, b.run.period_end), updated: b.changedNames }, undefined, { ok: true });
    } catch (e) { refreshError = (e as Error).message; } // shown above the payslips; Refresh drafts can retry
  }
  const pay = await getRun(submit);
  const pendingCount = pay.slips.filter((s) => s.status === "draft").length;
  const header = (
    <div className="mb-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-h1 font-extrabold leading-tight">{mayList ? "Trainers" : "Payslips"}</h1>
        {mayList && <Link prefetch={false} href="/a/materials" className="text-small font-semibold text-ink-soft underline">Training materials</Link>}
        {!payView && !kennels && <Link prefetch={false} href="/a/trainers/new" className="btn-ink h-10 min-h-0 shrink-0 px-3.5 text-body"><UserPlus size={17} />Add trainer</Link>}
      </div>
      {mayList && <nav className={`grid ${mayPay ? "grid-cols-3" : "grid-cols-2"} rounded-2xl border border-line bg-white p-1 text-body font-semibold shadow-card sm:inline-grid sm:w-auto`} aria-label="Trainers views">
        <Link prefetch={false} href="/a/trainers" aria-current={!payView && !kennels ? "page" : undefined} className={`rounded-xl px-3.5 py-2 text-center ${!payView && !kennels ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>Trainers</Link>
        <Link prefetch={false} href="/a/trainers?view=kennels" aria-current={kennels ? "page" : undefined} className={`rounded-xl px-3.5 py-2 text-center ${kennels ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>Kennels</Link>
{mayPay &&         <Link prefetch={false} href={`/a/trainers?view=pay${searchParams.run ? `&run=${submit}` : ""}`} aria-current={payView ? "page" : undefined} className={`rounded-xl px-3.5 py-2 text-center ${payView ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>
          Payslips{pendingCount > 0 && <span className="ml-1.5 rounded-full bg-biscuit px-1.5 text-caption text-ink">{pendingCount}</span>}
        </Link>}
      </nav>}
    </div>
  );
  if (payView) {
    const d = pay.run || runDates(submit); // a saved run keeps its own dates
    const miles = isDemo() ? new Map<string, number>() : await mileageFlags(pay.slips.map((x) => x.trainer_id), d.period_start, d.period_end);
    return (
      <>
        {header}
        {refreshError && <p role="alert" className="mb-3 rounded-xl bg-heart-wash px-3 py-2 text-body text-heart">Couldn&apos;t update the payslips from bookings and trips: {refreshError}. What&apos;s below may be out of date; press Refresh drafts to try again.</p>}
        {pay.run && <PayRunDates key={`${submit}-${d.paid_date}-${(d as { shown_submit_date?: string | null }).shown_submit_date || ""}`} run={submit} submitted={(d as { shown_submit_date?: string | null }).shown_submit_date || d.submit_date} paid={d.paid_date} demo={isDemo()} />}
        <PayslipBoard key={submit} submit={submit} demo={isDemo()} label={periodLabel(d.period_start, d.period_end)} paid={`${new Date(`${d.paid_date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${usDate(d.paid_date)}`}
          slips={pay.slips.map((x) => ({ id: x.id, name: x.name, status: x.status, total: Number(x.total), notes: x.notes, sent_at: x.sent_at, send_error: x.send_error, missing: x.missing, miles: miles.get(x.trainer_id) || 0, lines: x.lines }))} />
      </>
    );
  }
  if (kennels) return <>{header}<KennelOverview /></>;
  const today = todayIso();
  const [trainers, bookings, off] = await Promise.all([listTrainers({ includeInactive: true }), listBookings({ from: today }), listTimeOff({ from: today })]);
  const weeks = weeksFrom(today, 16);
  const rows: Row[] = trainers.map((t) => {
    const use = weekUsage(t, bookings, off, weeks);
    const o = soonestOpening(use, 3);
    return { id: t.id, name: t.name, place: [t.city, t.state].filter(Boolean).join(", "), state: t.state || "", cap: t.capacity,
      inNow: use[0].dogs.length, freeNow: use[0].free, away: use[0].cap > 0 && use[0].blocked >= use[0].cap,
      opening: !o ? "not in 16 weeks" : o === weekStart(today) ? "now" : `from ${short(o)}`, active: t.active, flags: t.data_flags?.length || 0 };
  });
  const notIn = isDemo() ? [] : (await trainerSignins().catch(() => [])).filter((r) => !r.lastSignIn);
  return (
    <>
      {header}
      {notIn.length > 0 && <SigninHello rows={notIn} />}
      <TrainerList rows={rows} />
    </>
  );
}
