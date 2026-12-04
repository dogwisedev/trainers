import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronRight, Info } from "lucide-react";
import { Pill } from "@/components/ui";
import { AiHelp } from "@/components/AiHelp";
import { WorkPanel } from "@/components/WorkPanel";
import { TodoAge } from "@/components/TodoAge";
import { TrainerCases } from "@/components/TrainerCases";
import { TrainerWins } from "@/components/TrainerWins";
import { PulseRefresh } from "@/components/PulseRefresh";
import type { Card, OfficeView, Pulse, SalesView, Tile, View } from "@/lib/pulse";
import { dayLabel } from "@/lib/pulseOverview";
import { AppUse, ChartCard, NowStrip, sortTrainers, TRAINER_SORTS, TrainerShort, TrainerTable, Verdict, WHO_FILTERS } from "@/components/PulseNew";
import { PRESETS } from "@/lib/pulse";
import { US_COLS, US_ROWS, US_TILES } from "@/lib/usTiles";

// Pulse. Overview: six questions, each a number for the range against the days before, with a bar a week. Trainers: one
// line each. App use: who opens their chats, and the problems people hit. Sales. More: the office lists, where the work
// goes, AI and automation. Mobile first: one chart per row, tabs scroll sideways.

type Q = { r?: string; from?: string; to?: string; v?: string; state?: string; s?: string; who?: string };
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const TABS: { key: View; label: string }[] = [{ key: "overview", label: "Overview" }, { key: "trainers", label: "Trainers" }, { key: "app", label: "App use" }, { key: "sales", label: "Sales" }, { key: "office", label: "More" }];
const MORE: { key: View; label: string }[] = [{ key: "office", label: "Office lists" }, { key: "work", label: "Where the work goes" }, { key: "auto", label: "AI and automation" }];
const href = (q: Q, patch: Partial<Q>) => { const p = new URLSearchParams(); const all = { ...q, ...patch }; for (const k of ["v", "r", "from", "to", "state", "s", "who"] as const) if (all[k]) p.set(k, all[k]!); const s = p.toString(); return s ? `/a/pulse?${s}` : "/a/pulse"; };
function dlt(now: number, before: number, pctMode: boolean): { text: string; up: boolean | null } {
  if (before === 0) return { text: now ? "new" : "same", up: now ? true : null };
  const d = now - before; if (!d) return { text: "same", up: null };
  return { text: pctMode ? `${d > 0 ? "+" : "−"}${Math.abs(Math.round((d / before) * 100))}%` : `${d > 0 ? "+" : "−"}${Math.abs(d)}`, up: d > 0 };
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return <div className="h-7" />;
  const max = Math.max(1, ...values), w = 100, h = 28;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 2 - (v / max) * (h - 4)] as const);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-7 w-full text-lav" aria-hidden><polygon points={`0,${h} ${line} ${w},${h}`} fill="currentColor" opacity="0.15" /><polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
}
function Delta({ t }: { t: Tile }) {
  if (!t.delta.text || t.delta.up === null) return t.delta.text ? <span className="text-small text-ink-faint">{t.delta.text}</span> : null;
  const good = t.good ? (t.good === "up") === t.delta.up : null, cls = good === null ? "text-ink-soft" : good ? "text-fern" : "text-heart";
  return <span className={`inline-flex items-center gap-0.5 text-small font-semibold ${cls}`}>{t.delta.up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{t.delta.text}</span>;
}
function TileCard({ t }: { t: Tile }) {
  const num = <p className="mt-1 text-[30px] font-extrabold leading-none tabular-nums tracking-tight md:text-[36px]">{t.value}</p>;
  return (
    <div className="panel flex flex-col p-4">
      <div className="flex items-start justify-between gap-2"><p className="text-small font-semibold text-ink-soft">{t.label}</p><Delta t={t} /></div>
      {t.to ? <Link prefetch={false} href={t.to} className="group inline-flex items-baseline gap-1 hover:underline">{num}<ChevronRight size={16} className="text-ink-faint group-hover:text-ink" /></Link> : num}
      <p className="mt-1.5 text-small text-ink-soft">{t.sub}</p>
      <div className="mt-2">{t.spark.length ? <Spark values={t.spark} /> : <div className="h-7" />}</div>
      <details className="group mt-1"><summary className="flex cursor-pointer list-none items-center gap-1 text-caption text-ink-faint [&::-webkit-details-marker]:hidden"><Info size={12} />How it&apos;s worked out{t.n ? ` · ${t.n}` : ""}</summary><p className="mt-1 text-caption text-ink-soft">{t.how}</p></details>
    </div>
  );
}
function CardView({ c }: { c: Card }) {
  const tone = c.tone === "heart" ? "border-heart/30 bg-heart-wash" : c.tone === "biscuit" ? "border-biscuit/40 bg-biscuit-wash" : "border-mint-deep/30 bg-mint-wash", text = c.tone === "heart" ? "text-heart" : c.tone === "biscuit" ? "text-warn" : "text-fern";
  const inner = <><p className={`text-body font-bold leading-snug ${text}`}>{c.title}</p><p className="mt-1 text-small text-ink-soft">{c.evidence}</p>{c.action && <p className={`mt-2 inline-flex items-center gap-1 text-small font-semibold ${text}`}>{c.action}<ChevronRight size={14} /></p>}
    {c.more && c.more.items.length > 0 && <details className="mt-2"><summary className="cursor-pointer list-none text-small font-semibold text-ink-soft [&::-webkit-details-marker]:hidden">{c.more.label} ▾</summary><ul className="mt-1 text-small text-ink-soft">{c.more.items.map((x) => <li key={x}>{x}</li>)}</ul></details>}</>;
  const cls = `block w-[82vw] shrink-0 snap-start rounded-2xl border p-4 md:w-auto ${tone}`;
  return c.href ? <Link prefetch={false} href={c.href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}
const Bar = ({ v, tone = "bg-lav" }: { v: number | null; tone?: string }) => <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper"><div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(0, Math.min(100, v ?? 0))}%` }} /></div>;
const H = ({ children, n, id }: { children: React.ReactNode; n?: number; id?: string }) => <h2 id={id} className="mb-2 mt-5 scroll-mt-4 text-lead font-extrabold first:mt-0">{children}{n !== undefined && <span className="ml-2 text-body font-semibold text-ink-soft">{n}</span>}</h2>;
const Empty = ({ children }: { children: React.ReactNode }) => <li className="px-4 py-3 text-small text-ink-soft">{children}</li>;

// ── Office ──
function Office({ o }: { o: OfficeView }) {
  const joinedPct = o.chats ? Math.round((o.joined / o.chats) * 100) : 0;
  return (
    <>
      <h2 className="mb-2 text-lead font-extrabold">Right now</h2>
      <section className="mb-4 grid grid-cols-3 gap-2 md:grid-cols-6">
        {([["To do", o.counts.todo, "/a"], ["Need a person today", o.counts.now, "/a#todo-now"], ["Forms to check", o.counts.toReview, "/a#todo-week"], ["Forms late", o.counts.late, "/a#todo-week"], ["Won, not booked", o.counts.notBooked, "/a#todo-now"], ["Not signed in", o.counts.notSignedIn, "/a/trainers#signin"]] as [string, number, string][]).map(([l, n, h]) => (
          <Link key={l} prefetch={false} href={h} className="panel p-3 hover:bg-paper/60"><p className="text-caption font-semibold text-ink-soft">{l}</p><p className={`mt-1 text-[24px] font-extrabold leading-none tabular-nums ${n ? "" : "text-ink-faint"}`}>{n}</p></Link>
        ))}
      </section>


      <TodoAge />
      <h2 className="mb-1 mt-8 text-lead font-extrabold">Clients and bookings</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <H>Clients</H>
          <div className="panel p-4">
            <p className="text-[26px] font-extrabold leading-none tabular-nums">{joinedPct}% <span className="text-body font-semibold text-ink-soft">of clients with a dog in care have opened their chat</span></p>
            <div className="mt-3"><Bar v={joinedPct} tone="bg-fern" /></div>
            <p className="mt-2 text-small text-ink-soft">{o.joined} of {o.chats}. <Link prefetch={false} href="/a/chats?j=no" className="font-semibold underline">See who hasn&apos;t</Link></p>
          </div>
          <H n={o.silent24.length} id="silent">No word from Dogwise for 24 h+</H>
          <ul className="panel divide-y divide-line">
            {o.silent24.slice(0, 10).map((x) => <li key={x.href}><Link prefetch={false} href={x.href} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-paper/60"><span className="min-w-0 truncate"><b>{x.dog}</b> <span className="text-ink-soft">· {x.client} · {x.trainer}</span></span><span className={`shrink-0 text-small font-semibold tabular-nums ${x.hours >= 48 ? "text-heart" : "text-warn"}`}>{x.hours >= 48 ? `${Math.round(x.hours / 24)} d` : `${x.hours} h`}</span></Link></li>)}
            {!o.silent24.length && <Empty>Every client has heard from Dogwise in the last 24 hours.</Empty>}
          </ul>
          <H n={o.waitingClients.length} id="waiting">Clients below the promised frequency</H>
          <ul className="panel divide-y divide-line">
            {o.waitingClients.slice(0, 10).map((x) => <li key={x.href}><Link prefetch={false} href={x.href} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-paper/60"><span className="min-w-0 truncate"><b>{x.client}</b> <span className="text-ink-soft">· {x.dog}</span></span><span className="shrink-0 text-small font-semibold tabular-nums text-heart">{x.n}× waiting</span></Link></li>)}
            {!o.waitingClients.length && <Empty>No client was left waiting twice in this range.</Empty>}
          </ul>
          <H n={o.balances.length}>Balance still owed, start coming up</H>
          <ul className="panel divide-y divide-line">
            {o.balances.slice(0, 8).map((x, i) => <li key={i}>{x.href ? <Link prefetch={false} href={x.href} className="block px-4 py-2.5 text-body hover:bg-paper/60">{x.text}</Link> : <span className="block px-4 py-2.5 text-body">{x.text}</span>}</li>)}
            {!o.balances.length && <Empty>Nobody starting soon still owes a balance.</Empty>}
          </ul>
        </section>
        <section>
          <H>Bookings in this range</H>
          <div className="panel p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div><p className="text-[24px] font-extrabold leading-none tabular-nums">{o.newBookings.reduce((n, x) => n + x.n, 0)}</p><p className="mt-1 text-caption text-ink-soft">new bookings</p></div>
              <div><p className="text-[24px] font-extrabold leading-none tabular-nums">{o.dateChanges}</p><p className="mt-1 text-caption text-ink-soft">date changes</p></div>
              <div><p className={`text-[24px] font-extrabold leading-none tabular-nums ${o.overbooked ? "text-heart" : ""}`}>{o.overbooked}</p><p className="mt-1 text-caption text-ink-soft">overbooked</p></div>
            </div>
            {o.newBookings.length > 0 && <p className="mt-3 text-small text-ink-soft">New: {o.newBookings.slice(0, 12).map((x) => `${x.name} ${x.n}`).join(" · ")}{o.newBookings.length > 12 ? ` · +${o.newBookings.length - 12} more` : ""}</p>}
          </div>
          <H n={o.cancellations.length}>Cancelled, and why</H>
          <ul className="panel divide-y divide-line">
            {o.cancellations.slice(0, 8).map((x, i) => <li key={i} className="px-4 py-2.5"><p className="text-body"><b>{x.dog}</b> <span className="text-ink-soft">· {x.client} · {x.trainer} · {x.when.slice(5).replace("-", "/")}</span></p><p className="text-small text-ink-soft">{x.reason}</p></li>)}
            {!o.cancellations.length && <Empty>No cancellations in this range.</Empty>}
          </ul>
          <H n={o.incidents.length}>Incidents reported by trainers</H>
          <ul className="panel divide-y divide-line">
            {o.incidents.slice(0, 8).map((x, i) => <li key={i} className="px-4 py-2.5"><p className="text-body"><b>{x.title}</b> <span className="text-ink-soft">· {x.when.slice(5).replace("-", "/")}</span></p>{x.detail && <p className="text-small text-ink-soft">{x.detail}</p>}</li>)}
            {!o.incidents.length && <Empty>No incident reports in this range.</Empty>}
          </ul>
        </section>
      </div>
      <div className="mt-8">
      <details className="group panel overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between p-4 [&::-webkit-details-marker]:hidden">
          <h2 className="text-lead font-extrabold m-0">How To do is being handled</h2>
          <ChevronRight size={20} className="text-ink-soft transition-transform group-open:rotate-90" />
        </summary>
        <div className="px-4 pb-4">
          <p className="mb-2 text-small text-ink-soft">A burst is 6+ items marked Done or approved each within 15 seconds of the last: clearing, not checking. A fast approval is a form approved under 20 seconds after the previous one. &ldquo;Cleared, not fixed&rdquo; is a &ldquo;no update today&rdquo; alert marked Done while the trainer still hadn&apos;t posted that day.</p>
          <ul className="panel divide-y divide-line">
            {o.handling.people.map((p) => (
              <li key={p.who} className="p-3.5">
                <div className="flex items-center justify-between gap-2"><b className="min-w-0 truncate">{p.who}</b><span className="shrink-0 text-small tabular-nums text-ink-soft">{p.done} done · {p.approved} approved{p.sentBack ? ` · ${p.sentBack} sent back` : ""}</span></div>
                <p className={`mt-0.5 text-small tabular-nums ${p.share >= 50 || p.notFixed >= 5 ? "text-heart font-semibold" : "text-ink-soft"}`}>
                  {p.bursts ? `${p.share}% in bursts (${p.bursts} burst${p.bursts > 1 ? "s" : ""}, ${p.inBursts} items, ${p.gap} s apart)` : "no bursts"}{p.fastApprovals ? ` · ${p.fastApprovals} forms approved in under 20 s` : ""}{p.notFixed ? ` · ${p.notFixed} cleared, not fixed` : ""}
                </p>
              </li>
            ))}
            {!o.handling.people.length && <Empty>Nothing marked Done or approved in this range.</Empty>}
          </ul>
          {o.handling.bursts.length > 0 && (
            <ul className="mt-2 space-y-1 text-small text-ink-soft">
              {o.handling.bursts.map((b, i) => <li key={i}><b className="text-ink">{b.who}</b>, {b.when}: {b.n} items in {b.minutes} min, {b.gap} s apart ({b.what}).</li>)}
            </ul>
          )}
        </div>
      </details>
      </div>
    </>
  );
}

// ── Sales ──
/** Each square: the state in the corner, its leads in the middle, a purple fill from the bottom for sales (height = share of the busiest state), and the sales count in a dark badge. Red edge = that state's kennels are 80%+ full today. */
function TileMap({ s, q }: { s: SalesView; q: Q }) {
  const by = new Map(s.states.map((x) => [x.st, x])), maxWon = Math.max(1, ...s.states.map((x) => x.won)), sel = q.state;
  return (
    <div className="panel p-3 md:p-4">
      <div className="mb-3 grid gap-x-4 gap-y-1 text-caption text-ink-soft sm:grid-cols-2">
        <span><b className="text-ink">Big number</b> = leads from that state</span>
        <span><span className="mr-1 inline-block h-3 w-3 rounded-[3px] bg-lav/60 align-[-2px]" /><b className="text-ink">Purple fill</b> = sales, as a share of the busiest state</span>
        <span><span className="mr-1 inline-block rounded bg-canvas px-1 text-[9px] font-bold text-ink ring-1 ring-line">12</span><b className="text-ink">Badge</b> = number of sales</span>
        <span><span className="mr-1 inline-block h-3 w-3 rounded-[3px] ring-2 ring-heart align-[-2px]" /><b className="text-ink">Red edge</b> = kennels there 80%+ full today</span>
      </div>
      {sel && <p className="mb-2 text-caption"><Link prefetch={false} href={href(q, { state: undefined })} className="font-semibold underline">Show all states</Link></p>}
      <div className="grid gap-[3px] md:gap-1" style={{ gridTemplateColumns: `repeat(${US_COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${US_ROWS}, minmax(0, 1fr))` }}>
        {US_TILES.map((t) => {
          const c = by.get(t.st), leads = c?.leads || 0, won = c?.won || 0, any = !!(c && (leads || won)), on = sel === t.st;
          const fill = won ? Math.max(14, Math.round((won / maxWon) * 100)) : 0;
          return (
            <Link key={t.st} prefetch={false} href={href(q, { state: on ? undefined : t.st })} aria-label={`${t.name}: ${leads} leads, ${won} sales${c?.full ? ", kennels 80%+ full" : ""}`}
              className={`relative isolate flex aspect-square flex-col items-center justify-center overflow-hidden rounded-[6px] ${any ? "bg-paper text-ink" : "bg-paper/50 text-ink-faint"} ${c?.full ? "ring-2 ring-inset ring-heart" : ""} ${on ? "outline outline-2 outline-ink" : ""}`}
              style={{ gridColumn: t.col + 1, gridRow: t.row + 1 }}>
              {fill > 0 && <span className="absolute inset-x-0 bottom-0 -z-10 bg-lav/60" style={{ height: `${fill}%` }} aria-hidden />}
              <span className={`absolute left-1 top-0.5 text-[8px] font-bold leading-none md:text-[10px] ${any ? "text-ink-soft" : "text-ink-faint"}`}>{t.st}</span>
              {leads > 0 && <span className="text-[11px] font-extrabold leading-none tabular-nums md:text-[15px]">{leads}</span>}
              {won > 0 && <span className="absolute bottom-0.5 right-0.5 rounded bg-canvas px-1 text-[8px] font-bold leading-[1.4] tabular-nums text-ink ring-1 ring-line md:text-[10px]">{won}</span>}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
/** Sales per day or week, this range in front, the same dates last year behind. */
function SalesChart({ s }: { s: SalesView }) {
  const max = Math.max(1, ...s.chart.map((b) => Math.max(b.now, b.ly))), w = 100, h = 40, n = s.chart.length, bw = w / Math.max(1, n);
  return (
    <div className="panel p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-caption text-ink-soft">
        <span>Sales per {s.chartUnit}{s.chartState ? ` in ${s.chartState}` : ""} · <span className="inline-block h-2.5 w-2.5 rounded-sm bg-lav align-[-1px]" /> this range · <span className="inline-block h-2.5 w-2.5 rounded-sm bg-line align-[-1px]" /> same dates last year</span>
        <span className="tabular-nums">{s.chart.reduce((k, b) => k + b.now, 0)} vs {s.chart.reduce((k, b) => k + b.ly, 0)} last year</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-28 w-full" aria-hidden>
        {s.chart.map((b, i) => <g key={i}><rect x={i * bw + bw * 0.1} y={h - (b.ly / max) * (h - 2)} width={bw * 0.8} height={(b.ly / max) * (h - 2)} className="fill-line" /><rect x={i * bw + bw * 0.28} y={h - (b.now / max) * (h - 2)} width={bw * 0.44} height={(b.now / max) * (h - 2)} className="fill-lav" rx="0.6" /></g>)}
      </svg>
      <div className="mt-1 flex justify-between text-[10px] text-ink-faint md:text-caption"><span>{s.chart[0]?.label}</span>{n > 2 && <span>{s.chart[Math.floor(n / 2)]?.label}</span>}<span>{s.chart[n - 1]?.label}</span></div>
    </div>
  );
}
function Sales({ s, q }: { s: SalesView; q: Q }) {
  const sel = q.state, cell = sel ? s.states.find((x) => x.st === sel) : null;
  const tiles: Tile[] = [
    { key: "leads", label: "Leads", value: s.leads.toLocaleString("en-US"), sub: s.leadsLY ? `${s.leadsLY.toLocaleString("en-US")} on the same dates last year` : "deals created in HubSpot", delta: s.leadsLY ? dlt(s.leads, s.leadsLY, true) : { text: "", up: null }, good: "up", how: `Deals created in HubSpot in the range (every contact becomes a deal, so this is leads), against the same dates one year earlier. The map and the salespeople's lead counts use the newest ${s.sample.toLocaleString("en-US")} leads' shares, scaled to this total; sources are counted exactly.`, spark: [] },
    { key: "sold", label: "Sold", value: money(s.wonAmount), sub: `${s.won} closed won · last year ${s.wonLY.n} (${money(s.wonLY.amount)})`, delta: s.wonLY.amount ? dlt(s.wonAmount, s.wonLY.amount, true) : { text: "", up: null }, good: "up", how: "Closed Won by close date, program price, against the same dates last year.", spark: [], to: "/a/sales" },
    { key: "conv", label: "Conversion", value: s.conversion == null ? "–" : `${s.conversion}%`, sub: `${s.conversionLY != null ? `${s.conversionLY}% last year · ` : ""}${s.closeN ? `${s.closeDays} days to close (median)` : ""}`, delta: s.conversionLY ? dlt(s.conversion || 0, s.conversionLY, true) : { text: "", up: null }, good: "up", how: "Won in the range ÷ leads created in the range (same window, not the same cohort), and the same for last year. Days to close: created to closed, median, for deals won in the range.", spark: [] },
    { key: "cost", label: "Cost per sale", value: s.perSale, sub: `per lead ${s.perLead} · average of ${s.perLeadN.toLocaleString("en-US")} leads with credits`, delta: { text: "", up: null }, how: `Average credits per lead, measured only on leads that carry Bark credits (${s.perLeadN.toLocaleString("en-US")} of the newest ${s.sample.toLocaleString("en-US")}), applied to all ${s.leads.toLocaleString("en-US")} leads, divided by all ${s.perSaleN} sales. ${s.creditUsd ? `1 credit = $${s.creditUsd}.` : "Set BARK_CREDIT_USD in Vercel to see dollars."}`, spark: [] }
  ];
  return (
    <>
      <section className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">{tiles.map((t) => <TileCard key={t.key} t={t} />)}</section>
      <section className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="panel p-4">
          <p className="text-small font-semibold text-ink-soft">What to beat: {s.month.label}</p>
          <p className="mt-1 text-[26px] font-extrabold leading-none tabular-nums">{s.month.n} <span className="text-body font-semibold text-ink-soft">so far · {money(s.month.amount)}</span></p>
          <p className="mt-2 text-small text-ink-soft">By this day last year: <b>{s.month.lyToDate}</b> ({money(s.month.lyToDateAmount)}). The whole of {s.month.label} last year: <b>{s.month.lyFull}</b> ({money(s.month.lyFullAmount)}).</p>
        </div>
        <div className="panel p-4">
          <p className="text-small font-semibold text-ink-soft">What last year says about {s.nextMonth.label}</p>
          <p className="mt-1 text-[26px] font-extrabold leading-none tabular-nums">{s.nextMonth.n} <span className="text-body font-semibold text-ink-soft">sales · {money(s.nextMonth.amount)}</span></p>
          <p className="mt-2 text-small text-ink-soft">Closed Won in {s.nextMonth.label} last year. Not a forecast, just what happened.</p>
        </div>
      </section>
      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <section>
          <H>Where leads come from, and where they close{cell ? `: ${US_TILES.find((x) => x.st === sel)?.name}` : ""}</H>
          <TileMap s={s} q={q} />
          {cell && <p className="mt-2 text-body"><b>{cell.leads}</b> leads · <b>{cell.won}</b> sales ({money(cell.wonAmount)}) · {cell.leads ? Math.round((cell.won / cell.leads) * 100) : 0}% closed{cell.full ? <> · <span className="font-semibold text-heart">kennels 80%+ full</span></> : null}</p>}
          <div className="mt-4"><SalesChart s={s} /></div>
          {!sel && <p className="mt-1 text-caption text-ink-faint">Tap a state on the map to see its chart.</p>}
        </section>
        <section>
          <H>By source</H>
          <ul className="panel divide-y divide-line">
            {s.bySource.map((x) => (
              <li key={x.source} className="p-3">
                <div className="flex justify-between gap-2 text-small"><span className="min-w-0 truncate font-semibold">{x.source}</span><span className="shrink-0 tabular-nums text-ink-soft">{x.leads} → {x.won} won · {x.conversion}%{x.perSale ? ` · ${x.perSale} per sale` : ""}</span></div>
                <Bar v={x.conversion * 4} tone="bg-fern" />
              </li>
            ))}
            {!s.bySource.length && <Empty>No source on these deals.</Empty>}
          </ul>
          <p className="mt-1 text-caption text-ink-faint">Leads per source counted in HubSpot for {s.peopleRange.toLowerCase()}. Bar = conversion (full at 25%). Per sale = that source&apos;s average credits per lead × its leads, ÷ its sales.</p>
          <H>Salespeople</H>
          <ul className="panel divide-y divide-line">
            {s.people.map((p) => (
              <li key={p.name} className="p-3">
                <div className="flex items-center justify-between gap-2"><b className="min-w-0 truncate">{p.name}</b><span className="shrink-0 text-body font-semibold tabular-nums">{money(p.amount)}</span></div>
                <p className="mt-0.5 text-small tabular-nums text-ink-soft">{p.leads} leads → {p.won} won{p.conversion != null ? ` (${p.conversion}%)` : ""} · {p.calls ? `${p.calls.toLocaleString("en-US")} calls${p.won ? `, ${Math.round(p.calls / p.won)} per sale` : ""}` : "no calls logged under their name"}{s.emailsLogged ? ` · ${p.emails} emails` : ""}</p>
              </li>
            ))}
            {!s.people.length && <Empty>No salespeople with activity in this range.</Empty>}
          </ul>
          <p className="mt-1 text-caption text-ink-faint">Calls counted for {s.peopleRange.toLowerCase()}, as logged in HubSpot. Won and dollars from the app&apos;s deal copy.{s.emailsLogged ? "" : " Emails aren't logged in HubSpot, so they're not shown."}</p>
        </section>
      </div>
    </>
  );
}

export function PulseView({ p, q, people = false }: { p: Pulse; q: Q; people?: boolean }) {
  const active = q.from ? "custom" : (q.r || "14d");
  const more = MORE.some((m) => m.key === p.view);
  const scored = p.trainers.filter((t) => t.score != null && t.confidence !== "none"), busy = p.trainers.filter((t) => t.careDays > 0 || t.formsN > 0 || t.replyN > 0);
  const sort = q.s || "hand", who = WHO_FILTERS.some(([k]) => k === q.who) ? q.who! : "all";
  const o = p.overview;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold leading-tight">Pulse</h1>
          <p className="text-body text-ink-soft">{dayLabel(p.range.from)} to {dayLabel(p.range.to)} · against the {p.range.days} days before</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((x) => <Link key={x.key} prefetch={false} href={href(q, { r: x.key, from: undefined, to: undefined })} aria-current={active === x.key ? "true" : undefined} className={`rounded-full px-3.5 py-1.5 text-small font-semibold ${active === x.key ? "bg-ink text-white" : "border border-line bg-white text-ink-soft"}`}>{x.days} days</Link>)}
          <details className="relative">
            <summary className={`cursor-pointer list-none rounded-full px-3.5 py-1.5 text-small font-semibold [&::-webkit-details-marker]:hidden ${active === "custom" ? "bg-ink text-white" : "border border-line bg-white text-ink-soft"}`}>Dates</summary>
            <form method="get" className="absolute right-0 z-10 mt-2 flex items-center gap-1 rounded-2xl border border-line bg-white p-2 shadow-lift">
              <input type="hidden" name="v" value={p.view} />
              <input type="date" name="from" defaultValue={q.from || ""} className="field h-9 w-[9.5rem] px-2 text-small" aria-label="From" />
              <input type="date" name="to" defaultValue={q.to || ""} className="field h-9 w-[9.5rem] px-2 text-small" aria-label="To" />
              <button type="submit" className="btn-ink h-9 min-h-0 px-3 text-small">Go</button>
            </form>
          </details>
        </div>
      </div>
      <nav className="-mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0" aria-label="View"><div className="inline-flex gap-1 rounded-2xl border border-line bg-white p-1 text-body font-semibold shadow-card">
        {TABS.map((v) => { const on = v.key === "office" ? more : p.view === v.key; return <Link key={v.key} prefetch={false} href={href(q, { v: v.key, state: undefined, s: undefined, who: undefined })} aria-current={on ? "page" : undefined} className={`whitespace-nowrap rounded-xl px-4 py-2 ${on ? "bg-ink text-white" : "text-ink-soft hover:text-ink"}`}>{v.label}</Link>; })}
      </div></nav>

      {p.view === "overview" && o && <>
        <Verdict better={o.better} worse={o.worse} same={o.same} />
        <h2 className="mb-2 text-lead font-extrabold">Clients <span className="font-semibold text-ink-soft">· are they hearing from us?</span></h2>
        <div className="mb-6 grid gap-3 md:grid-cols-3">{o.charts.slice(0, 3).map((c) => <ChartCard key={c.key} c={c} href={c.see && href(q, { v: c.see.v, s: c.see.s }) + (c.see.hash ? `#${c.see.hash}` : "")} />)}</div>
        <h2 className="mb-2 text-lead font-extrabold">Trainers and office <span className="font-semibold text-ink-soft">· are we keeping up?</span></h2>
        <div className="mb-6 grid gap-3 md:grid-cols-3">{o.charts.slice(3).map((c) => <ChartCard key={c.key} c={c} href={c.see && href(q, { v: c.see.v, s: c.see.s }) + (c.see.hash ? `#${c.see.hash}` : "")} />)}</div>
        {p.rightNow && <>
          <h2 className="mb-2 text-lead font-extrabold">Right now</h2>
          <NowStrip items={[{ n: p.rightNow.silent24, label: "dogs with no word for 24 hours", href: href(q, { v: "office" }) + "#silent" }, { n: p.rightNow.waiting, label: "clients waiting for a reply", href: "/a#todo-now" }, { n: p.rightNow.lateForms, label: "forms late", href: "/a#todo-week" },
            ...(p.use?.ready ? [{ n: p.use.problemsNow, label: "problems people hit, in this range", href: href(q, { v: "app" }) + "#problems" }] : [])]} />
        </>}
        <div className="grid gap-5 lg:grid-cols-2">
          <div><h2 className="mb-2 text-lead font-extrabold">Could use a hand</h2><TrainerShort rows={sortTrainers(scored, "hand").slice(0, 5)} /></div>
          <div><h2 className="mb-2 text-lead font-extrabold">Doing great</h2><TrainerShort rows={sortTrainers(scored, "best").slice(0, 5)} /></div>
        </div>
        <p className="mt-3"><Link prefetch={false} href={href(q, { v: "trainers" })} className="inline-flex items-center gap-0.5 text-body font-semibold text-lav-deep hover:underline">All {busy.length} trainers<ChevronRight size={16} /></Link></p>
      </>}

      {p.view === "trainers" && <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-body text-ink-soft"><b className="text-ink">{busy.length}</b> trainer{busy.length === 1 ? "" : "s"} had dogs · <b className="text-ink">{busy.filter((t) => (t.updateRate ?? 0) >= 80).length}</b> posted on 8 days in 10 or more</p>
          <div className="flex flex-wrap gap-1.5">{TRAINER_SORTS.map(([k, l]) => <Link key={k} prefetch={false} href={href(q, { s: k === "hand" ? undefined : k })} className={sort === k ? "chip chip-on" : "chip"}>{l}</Link>)}</div>
        </div>
        <TrainerTable rows={sortTrainers(busy, sort)} sort={sort} sortHref={(k) => href(q, { s: k === "hand" ? undefined : k })} />
        {p.trainers.length > busy.length && <p className="mt-3 text-small text-ink-soft">{p.trainers.length - busy.length} trainers had no dogs in this range.</p>}
        <TrainerCases from={p.range.from} label={p.range.label} />
        <TrainerWins from={p.range.from} label={p.range.label} />
      </>}

      {p.view === "app" && (p.use?.ready ? <AppUse u={p.use} who={who} whoHref={(k) => href(q, { who: k === "all" ? undefined : k })} /> : <p className="panel p-5 text-body text-ink-soft">App use switches on once <b className="text-ink">076_chat_opens.sql</b> has been run in Supabase, then press Refresh.</p>)}

      {p.view === "sales" && <>
        {p.cards.length > 0 && <section aria-label="Needs a decision" className="-mx-4 mb-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 lg:grid-cols-3">{p.cards.map((c, i) => <CardView key={i} c={c} />)}</section>}
        {p.sales ? <Sales s={p.sales} q={q} /> : <p className="text-body text-ink-soft">Sales couldn&apos;t load from HubSpot this time. Press Refresh to take a new snapshot.</p>}
      </>}

      {more && <>
        <div className="mb-4 flex flex-wrap gap-1.5">{MORE.map((m) => <Link key={m.key} prefetch={false} href={href(q, { v: m.key, state: undefined })} className={p.view === m.key ? "chip chip-on" : "chip"}>{m.label}</Link>)}{people && <Link prefetch={false} href="/a/pulse/people" className="chip">How the office works</Link>}</div>
        {p.view === "office" && <>
          {p.cards.length > 0 && <section aria-label="Needs a decision" className="-mx-4 mb-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 lg:grid-cols-3">{p.cards.map((c, i) => <CardView key={i} c={c} />)}</section>}
          {p.office && <Office o={p.office} />}
        </>}
        {p.view === "auto" && <AiHelp from={p.range.from} label={p.range.label} />}
        {p.view === "work" && <WorkPanel from={p.range.from} to={p.range.to} label={p.range.label} />}
      </>}

      {p.notes.length > 0 && <p className="mt-4 text-caption text-ink-faint">{p.notes.join(" ")}</p>}
      <p className="mt-6 flex flex-wrap items-center gap-2 text-caption text-ink-faint">
        <span>Numbers taken {new Date(p.stats.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" })} ET</span>
        <PulseRefresh />
      </p>
    </>
  );
}
