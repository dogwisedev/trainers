import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Bell, ChevronRight, Smartphone } from "lucide-react";
import type { TrainerRow } from "@/lib/pulse";
import type { Chart } from "@/lib/pulseOverview";
import { timeLabel } from "@/lib/pulseOverview";
import type { UseGroup, UsePerson, UseProblem, UseView } from "@/lib/pulseUseView";

// The Pulse front page, the trainers table and App use: one question per chart, weekly bars, the chosen range against the
// same number of days before it. Numbers first, as few words as will do.

const tone = (good: boolean | null) => (good === null ? "text-ink-soft" : good ? "text-ok" : "text-bad");

function Was({ was, up, good }: { was: string; up: boolean | null; good: boolean | null }) {
  if (!was) return null;                                                     // nothing before to compare with
  if (up === null) return <span className="text-small font-semibold text-ink-soft">about the same (was {was})</span>;
  return <span className={`inline-flex items-center gap-0.5 text-small font-bold ${tone(good)}`}>{up ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}was {was}</span>;
}

export function ChartCard({ c, href }: { c: Chart; href?: string }) {
  const max = Math.max(1, ...c.bars.map((b) => b.v ?? 0)), small = c.bars.length > 8;
  return (
    <section className="panel flex flex-col p-4 md:p-5" aria-label={`${c.title}: ${c.value}${c.was ? `, was ${c.was}` : ""}`}>
      <div className="flex items-start justify-between gap-2"><h3 className="text-body font-bold leading-snug">{c.title}</h3>{href && <Link prefetch={false} href={href} className="inline-flex shrink-0 items-center whitespace-nowrap text-small font-semibold text-lav-deep hover:underline">See who<ChevronRight size={14} /></Link>}</div>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1"><span className="text-display font-extrabold leading-none tabular-nums tracking-tight">{c.value}</span><Was was={c.was} up={c.up} good={c.good} /></p>
      <p className="mt-1.5 text-small text-ink-soft">{c.note}</p>
      <div className={`mt-auto flex h-28 items-end pt-4 ${small ? "gap-1" : "gap-1.5"}`} aria-hidden>
        {c.bars.map((b, i) => (
          <div key={b.label} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
            {(!small || b.on || i % 2 === 0) && <span className={`mb-1 whitespace-nowrap tabular-nums ${small ? "text-micro" : "text-caption"} ${b.on ? "font-extrabold text-ink" : "font-semibold text-ink-faint"}`}>{b.text}</span>}
            <div className={`w-full rounded-t-[5px] ${b.v == null ? "bg-line" : b.on ? "bg-lav-deep" : "bg-lav/30"}`} style={{ height: b.v == null ? "2px" : `${Math.max(3, Math.round((b.v / max) * 68))}%` }} />
          </div>
        ))}
      </div>
      <div className={`flex border-t border-line pt-1 ${small ? "gap-1" : "gap-1.5"}`} aria-hidden>{c.bars.map((b, i) => <span key={b.label} className={`min-w-0 flex-1 whitespace-nowrap text-center text-micro ${b.on ? "font-bold text-ink" : "text-ink-faint"}`}>{!small || i % 3 === (c.bars.length - 1) % 3 ? b.label : ""}</span>)}</div>
    </section>
  );
}

export function Verdict({ better, worse, same }: { better: string[]; worse: string[]; same: string[] }) {
  if (!better.length && !worse.length && !same.length) return null;
  const Row = ({ label, items, cls }: { label: string; items: string[]; cls: string }) => !items.length ? null : (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5"><span className={`w-16 shrink-0 text-small font-extrabold ${cls}`}>{label}</span>{items.map((x) => <span key={x} className="rounded-full border border-line bg-white px-2.5 py-1 text-small font-semibold">{x}</span>)}</p>
  );
  return <section className="panel mb-5 space-y-2 p-4" aria-label="Against the days before"><Row label="Better" items={better} cls="text-ok" /><Row label="Worse" items={worse} cls="text-bad" /><Row label="Same" items={same} cls="text-ink-soft" /></section>;
}

export function NowStrip({ items }: { items: { n: number; label: string; href: string }[] }) {
  return (
    <section className="mb-6 grid grid-cols-2 gap-2 md:grid-cols-4">
      {items.map((x) => <Link key={x.label} prefetch={false} href={x.href} className="panel flex items-center gap-3 p-3 hover:bg-paper/60"><span className={`text-h2 font-extrabold tabular-nums ${x.n ? "text-ink" : "text-ink-faint"}`}>{x.n}</span><span className="text-small font-semibold leading-tight text-ink-soft">{x.label}</span></Link>)}
    </section>
  );
}

// ── Trainers ──
const lvl = (v: number | null, good: number, ok: number, lowIsGood = false) => (v == null ? "text-ink-faint" : (lowIsGood ? v <= good : v >= good) ? "text-ok" : (lowIsGood ? v <= ok : v >= ok) ? "text-amber" : "text-bad");
const Dot = ({ cls }: { cls: string }) => <span className={`mr-1.5 inline-block h-2 w-2 rounded-full bg-current align-middle ${cls}`} />;
const pc = (n: number | null) => (n == null ? "–" : `${n}%`);

export const TRAINER_SORTS = [["hand", "Needs a hand first"], ["best", "Best first"], ["name", "A to Z"]] as const;
/** Sorted for the table. Columns sort worst first, so the people to talk to are on top. */
export function sortTrainers(rows: TrainerRow[], by: string | undefined): TrainerRow[] {
  const num = (f: (t: TrainerRow) => number | null, dir: 1 | -1) => (a: TrainerRow, b: TrainerRow) => { const x = f(a), y = f(b); return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (x - y) * dir; };
  const how: Record<string, (a: TrainerRow, b: TrainerRow) => number> = {
    best: num((t) => t.score, -1), name: (a, b) => a.name.localeCompare(b.name), updates: num((t) => t.updateRate, 1), reply: num((t) => (t.replyN ? t.replyMedian : null), -1),
    forms: num((t) => t.formsOnTime, 1), reminders: num((t) => t.reminders + 3 * t.alerts, -1), hand: num((t) => t.score, 1)
  };
  return [...rows].sort((a, b) => (how[by || "hand"] || how.hand)(a, b) || a.name.localeCompare(b.name));
}

export function TrainerTable({ rows, sort, sortHref }: { rows: TrainerRow[]; sort: string; sortHref: (s: string) => string }) {
  const Th = ({ k, children, right }: { k: string; children: React.ReactNode; right?: boolean }) => <Link prefetch={false} href={sortHref(k)} className={`hover:text-ink ${sort === k ? "text-ink underline underline-offset-4" : ""} ${right ? "text-right" : ""}`}>{children}</Link>;
  const cols = "md:grid-cols-[minmax(0,2.2fr)_repeat(5,minmax(0,1fr))]";
  return (
    <div className="panel overflow-hidden">
      <div className={`hidden gap-3 border-b border-line px-4 py-2.5 text-caption font-bold uppercase tracking-wide text-ink-faint md:grid ${cols}`}>
        <Th k="name">Trainer</Th><Th k="updates">Daily updates</Th><Th k="reply">Replies in</Th><Th k="forms">Forms on time</Th><Th k="reminders">Reminders</Th><Th k={sort === "hand" ? "best" : "hand"} right>Score</Th>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((t) => {
          const d = t.score != null && t.baseline != null && t.confidence !== "none" ? t.score - t.baseline : null;
          return (
            <li key={t.id}>
              <Link prefetch={false} href={`/a/trainers/${t.id}`} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 hover:bg-paper/50 ${cols}`}>
                <span className="min-w-0 truncate"><b>{t.name}</b> <span className="text-small text-ink-soft">· {t.dogs} dog{t.dogs === 1 ? "" : "s"}</span></span>
                <span className="order-last col-span-2 grid grid-cols-4 gap-2 text-small tabular-nums md:order-none md:col-span-4 md:gap-3 md:text-body">
                  <span><Dot cls={lvl(t.updateRate, 80, 60)} /><b>{pc(t.updateRate)}</b><span className="block text-micro text-ink-faint md:hidden">updates</span></span>
                  <span><Dot cls={lvl(t.replyN ? t.replyMedian : null, 120, 240, true)} /><b>{t.replyN ? timeLabel(t.replyMedian) : "–"}</b><span className="block text-micro text-ink-faint md:hidden">replies</span></span>
                  <span><Dot cls={lvl(t.formsOnTime, 80, 60)} /><b>{pc(t.formsOnTime)}</b><span className="block text-micro text-ink-faint md:hidden">forms</span></span>
                  <span><b>{t.reminders}</b>{t.alerts > 0 && <span className="whitespace-nowrap text-caption text-bad"> +{t.alerts} office</span>}<span className="block text-micro text-ink-faint md:hidden">reminders</span></span>
                </span>
                <span className="whitespace-nowrap text-right"><b className={`text-lead tabular-nums ${t.confidence === "low" ? "text-ink-soft" : ""}`}>{t.score ?? "–"}</b>{d != null && d !== 0 && <span className={`ml-1 inline-flex items-center text-caption font-bold ${d > 0 ? "text-ok" : "text-bad"}`}>{d > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(d)}</span>}</span>
              </Link>
            </li>
          );
        })}
        {!rows.length && <li className="px-4 py-3 text-small text-ink-soft">No trainers had dogs in this range.</li>}
      </ul>
      <p className="border-t border-line px-4 py-2.5 text-caption text-ink-faint"><span className="text-ok">●</span> on track <span className="ml-2 text-amber">●</span> slipping <span className="ml-2 text-bad">●</span> behind · &ldquo;+ office&rdquo; = times the office had to step in · Score out of 100: updates 40, replies 25, forms 20, reminders 15. A grey score has little to go on. The arrow is against their own last 90 days.</p>
    </div>
  );
}

/** Overview: five names, the three things a client feels, the score. */
export function TrainerShort({ rows }: { rows: TrainerRow[] }) {
  const cell = "whitespace-nowrap text-small tabular-nums";
  if (!rows.length) return <p className="panel p-4 text-small text-ink-soft">Not enough to go on in this range.</p>;
  return (
    <ul className="panel divide-y divide-line">
      {rows.map((t) => (
        <li key={t.id}>
          <Link prefetch={false} href={`/a/trainers/${t.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper/50">
            <span className="min-w-0 flex-1"><b className="block truncate">{t.name}</b><span className="mt-0.5 flex flex-wrap gap-x-3 text-ink-soft">
              <span className={cell}><Dot cls={lvl(t.updateRate, 80, 60)} />{pc(t.updateRate)} updates</span>
              <span className={cell}><Dot cls={lvl(t.replyN ? t.replyMedian : null, 120, 240, true)} />{t.replyN ? timeLabel(t.replyMedian) : "–"} replies</span>
              <span className={cell}><Dot cls={lvl(t.formsOnTime, 80, 60)} />{pc(t.formsOnTime)} forms</span>
            </span></span>
            <b className="shrink-0 text-h3 tabular-nums">{t.score ?? "–"}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// ── App use ──
function Who({ g }: { g: UseGroup }) {
  const max = Math.max(1, ...g.days.map((d) => d.n)), up = g.was == null || g.active === g.was ? null : g.active > g.was;
  return (
    <section className="panel p-4">
      <h3 className="text-body font-bold">{g.label}</h3>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2"><span className="text-display font-extrabold leading-none tabular-nums">{g.active}</span><span className="text-body font-semibold text-ink-soft">of {g.total} {g.did}</span></p>
      <p className="mt-1 min-h-[18px]">{g.was != null && <Was was={String(g.was)} up={up} good={up} />}</p>
      <div className="mt-3 flex h-12 items-end gap-[3px]" aria-hidden>{g.days.map((d) => <div key={d.d} title={`${d.d}: ${d.n}`} className={`flex-1 rounded-t-[3px] ${d.on ? "bg-lav-deep" : "bg-lav/30"}`} style={{ height: `${Math.max(4, (d.n / max) * 100)}%` }} />)}</div>
      <p className="mt-1 text-micro text-ink-faint">People each day, last 4 weeks</p>
    </section>
  );
}

function Split({ title, parts }: { title: string; parts: { label: string; n: number; cls: string }[] }) {
  const sum = Math.max(1, parts.reduce((n, p) => n + p.n, 0));
  return (
    <section className="panel p-4">
      <h3 className="text-body font-bold">{title}</h3>
      <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-paper">{parts.map((p) => <span key={p.label} className={p.cls} style={{ width: `${(p.n / sum) * 100}%` }} />)}</div>
      <ul className="mt-3 space-y-1.5">{parts.map((p) => <li key={p.label} className="flex items-center justify-between gap-2 text-body"><span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${p.cls}`} />{p.label}</span><span className="whitespace-nowrap tabular-nums"><b>{Math.round((p.n / sum) * 100)}%</b> <span className="text-small text-ink-faint">{p.n}</span></span></li>)}</ul>
    </section>
  );
}

function Hours({ hours }: { hours: number[] }) {
  const max = Math.max(...hours), hr = (h: number) => `${h === 0 ? 12 : h > 12 ? h - 12 : h}${h < 12 ? "am" : "pm"}`;
  return (
    <section className="panel p-4">
      <h3 className="text-body font-bold">When they open their chats</h3>
      <div className="mt-3 flex h-16 items-end gap-[3px]" aria-hidden>{hours.map((n, h) => <div key={h} title={`${hr(h)}: ${n}`} className="flex-1 rounded-t-[3px] bg-lav-deep" style={{ height: `${Math.max(3, max ? (n / max) * 100 : 0)}%`, opacity: max ? 0.35 + 0.65 * (n / max) : 0.2 }} />)}</div>
      <div className="mt-1 flex text-micro text-ink-faint" aria-hidden>{[0, 6, 12, 18].map((h) => <span key={h} className="flex-1">{hr(h)}</span>)}</div>
      <p className="mt-2 text-small text-ink-soft">{max ? <>Busiest at <b className="text-ink">{hr(hours.indexOf(max))}</b> Eastern.</> : "Nothing in this range."}</p>
    </section>
  );
}

function Fact({ title, big, of, lines }: { title: string; big: number; of: string; lines: React.ReactNode[] }) {
  return (
    <section className="panel p-4">
      <h3 className="text-body font-bold">{title}</h3>
      <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2"><span className="text-display font-extrabold leading-none tabular-nums">{big}</span><span className="text-body font-semibold text-ink-soft">{of}</span></p>
      <ul className="mt-2 space-y-1 text-small text-ink-soft">{lines.filter(Boolean).map((l, i) => <li key={i}>{l}</li>)}</ul>
    </section>
  );
}

function PeopleTable({ rows, empty, first }: { rows: UsePerson[]; empty: string; first?: number }) {
  if (!rows.length) return <p className="panel p-4 text-small text-ink-soft">{empty}</p>;
  const row = (p: UsePerson) => {
          const inner = <>
            <span className="min-w-0 flex-1 truncate"><b>{p.name}</b> <span className="text-small text-ink-soft">· {p.sub}</span></span>
            <span className="hidden gap-[3px] sm:flex" aria-label={`Opened on ${p.days.filter(Boolean).length} of the last 14 days`}>{p.days.map((on, i) => <span key={i} className={`h-4 w-2.5 rounded-[3px] ${on ? "bg-lav-deep" : "bg-paper"}`} />)}</span>
            <span className={`w-24 shrink-0 whitespace-nowrap text-right text-small tabular-nums ${p.quiet ? "font-bold text-bad" : "text-ink-soft"}`}>{p.last}</span>
            <span className="flex w-12 shrink-0 justify-end gap-1.5"><Smartphone size={15} className={p.installed ? "text-ink" : "text-ink-faint/40"} aria-label={p.installed ? "Opens it from their home screen" : p.installed === false ? "Opens it in a browser" : "Not known yet"} /><Bell size={15} className={p.push ? "text-ink" : "text-ink-faint/40"} aria-label={p.push ? "Notifications on" : "Notifications off"} /></span>
          </>;
          return <li key={p.key}>{p.href ? <Link prefetch={false} href={p.href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-paper/50">{inner}</Link> : <div className="flex items-center gap-3 px-4 py-2.5">{inner}</div>}</li>;
  };
  const top = first && rows.length > first + 3 ? rows.slice(0, first) : rows, rest = rows.slice(top.length);
  return (
    <div className="panel overflow-hidden">
      <ul className="divide-y divide-line">{top.map(row)}</ul>
      {rest.length > 0 && <details className="group border-t border-line"><summary className="cursor-pointer list-none px-4 py-2.5 text-small font-semibold text-lav-deep hover:bg-paper/50 group-open:hidden [&::-webkit-details-marker]:hidden">Show all {rows.length}</summary><ul className="divide-y divide-line">{rest.map(row)}</ul></details>}
      <p className="border-t border-line px-4 py-2.5 text-caption text-ink-faint">Each square is one of the last 14 days, filled if they opened a chat (office: used the app). <Smartphone size={12} className="inline align-[-2px]" /> on their home screen · <Bell size={12} className="inline align-[-2px]" /> notifications on.</p>
    </div>
  );
}

/** Each kind of problem once. Tap it: what the app said (counted), then every time it happened, with who and when. */
function Problems({ rows }: { rows: UseProblem[] }) {
  if (!rows.length) return <p className="panel p-4 text-small text-ink-soft">Nobody hit a problem in this range.</p>;
  const names = (p: string[]) => (p.length <= 3 ? p.join(", ") : `${p.slice(0, 3).join(", ")} and ${p.length - 3} more`);
  return (
    <ul className="panel divide-y divide-line">
      {rows.map((r) => (
        <li key={r.what}>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-paper/50 [&::-webkit-details-marker]:hidden">
              <span className="w-10 shrink-0 text-lead font-extrabold tabular-nums">{r.n}×</span>
              <span className="min-w-0 flex-1"><b className="block">{r.what}{r.machine && <span className="ml-2 rounded-full bg-paper px-2 py-0.5 align-middle text-caption font-semibold text-ink-soft">Claude connector, not a person</span>}</b><span className="block text-small text-ink-soft">{r.machine ? "" : `${names(r.people)} · `}last {r.last}</span></span>
              <ChevronRight size={18} className="shrink-0 text-ink-faint transition-transform group-open:rotate-90" />
            </summary>
            <div className="border-t border-line bg-canvas px-4 py-3">
              <p className="text-caption font-bold uppercase tracking-wide text-ink-faint">{r.whyLabel}</p>
              <ul className="mt-1 space-y-1">{r.why.map((w) => <li key={w.text} className="flex gap-2 text-body"><span className="w-9 shrink-0 font-bold tabular-nums">{w.n}×</span><span className="min-w-0 break-words">{w.text}</span></li>)}</ul>
              <p className="mt-3 text-caption font-bold uppercase tracking-wide text-ink-faint">Each time</p>
              <ul className="mt-1 divide-y divide-line rounded-xl border border-line bg-white">
                {r.items.map((x, i) => (
                  <li key={i} className="px-3 py-2">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-body"><span><b>{x.who}</b>{x.role && <span className="text-small text-ink-soft"> · {x.role}</span>}</span><span className="whitespace-nowrap text-small tabular-nums text-ink-soft">{x.when} ET</span></p>
                    {x.said && <p className="break-words text-small text-bad">{x.said}</p>}
                    {x.about && <p className="break-words text-small text-ink-soft">{x.about}</p>}
                  </li>
                ))}
              </ul>
              {r.more > 0 && <p className="mt-2 text-small text-ink-soft">And {r.more} more before these.</p>}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

export const WHO_FILTERS = [["all", "Everyone"], ["trainers", "Trainers"], ["clients", "Clients"], ["office", "Office"]] as const;
export function AppUse({ u, who, whoHref }: { u: UseView; who: string; whoHref: (k: string) => string }) {
  const people = who === "all" ? u.people : u.people.filter((p) => p.group === who);
  const up = u.problemsNow === u.problemsWas ? null : u.problemsNow > u.problemsWas;
  return (
    <>
      <div className="mb-5 grid gap-3 md:grid-cols-3">{u.groups.map((g) => <Who key={g.key} g={g} />)}</div>
      <div className={`mb-6 grid gap-3 sm:grid-cols-2 ${u.via ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        {u.via && <Split title="What brought them in" parts={[{ label: "Tapped a notification", n: u.via.push, cls: "bg-lav-deep" }, { label: "Opened it themselves", n: u.via.self, cls: "bg-lav/40" }]} />}
        <Hours hours={u.hours} />
        <Fact title="Badges" big={u.badges.seen} of={`of ${u.badges.earned} earned in this range were seen`} lines={[u.badges.unseen.length ? <>Not seen yet: {u.badges.unseen.slice(0, 6).map((x, i) => <span key={x.href}>{i ? ", " : ""}<Link prefetch={false} href={x.href} className="font-semibold text-ink hover:underline">{x.name}</Link>{x.n > 1 ? ` (${x.n})` : ""}</span>)}{u.badges.unseen.length > 6 ? ` and ${u.badges.unseen.length - 6} more` : ""}</> : "Every badge earned has been seen."]} />
        <Fact title="Sign-ins" big={u.signins.n} of={`by ${u.signins.people} ${u.signins.people === 1 ? "person" : "people"}`} lines={[`${u.signins.asked} asked for a link or a code`, <span key="f" className={u.signins.failed ? "font-semibold text-bad" : ""}>{u.signins.failed} wrong password or code</span>, "People stay signed in, so this is new phones and signing back in."]} />
      </div>
      <h2 className="mb-2 text-lead font-extrabold">Gone quiet <span className="font-semibold text-ink-soft">· has a dog today, hasn&apos;t opened a chat in 3 days</span></h2>
      <PeopleTable rows={u.quiet} empty="Everyone with a dog today has opened a chat in the last 3 days." />
      <div className="mb-2 mt-6 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lead font-extrabold">Everyone <span className="font-semibold text-ink-soft">· most recent first</span></h2>
        <div className="flex flex-wrap gap-1.5">{WHO_FILTERS.map(([k, l]) => <Link key={k} prefetch={false} href={whoHref(k)} className={who === k ? "chip chip-on" : "chip"}>{l}</Link>)}</div>
      </div>
      <PeopleTable rows={people} empty="Nobody here in this range." first={12} />
      <h2 id="problems" className="mb-2 mt-6 scroll-mt-4 text-lead font-extrabold">Problems people hit <span className="font-semibold text-ink-soft">· {u.problemsNow}</span> {u.problemsNow + u.problemsWas > 0 && <Was was={String(u.problemsWas)} up={up} good={up === null ? null : !up} />}</h2>
      <Problems rows={u.problems} />
    </>
  );
}
