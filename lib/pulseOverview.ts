import type { Period, Range, Snapshot } from "./pulse";
import { addDays } from "./dates";
import { median } from "./pulseMath";

// Pulse → Overview: six questions, each one number for the chosen range, the same number for the days before it, and a
// bar for every week. Pure (no database), so it can be tested. `period` is passed in: it's the same sum Pulse always used.

export type Bar = { label: string; v: number | null; text: string; on: boolean };
export type Chart = {
  key: "update" | "reply" | "waiting" | "forms" | "remind" | "todo"; short: string; title: string; value: string; was: string;
  /** up: the number went up; good: that's the direction we want. Both null = no real change, or nothing to compare with. */
  up: boolean | null; good: boolean | null; note: string; bars: Bar[];
  /** "See who": the Pulse view (and sort, or place on the page) that names names. The page adds the range. */
  see?: { v: "trainers" | "office"; s?: string; hash?: string };
};
export type Overview = { charts: Chart[]; better: string[]; worse: string[]; same: string[] };

const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : null);
export const timeLabel = (m: number | null) => (m == null ? "–" : m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h${Math.round(m % 60) ? ` ${Math.round(m % 60)}m` : ""}`);
const timeShort = (m: number) => (m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h${Math.round(m % 60) ? String(Math.round(m % 60)).padStart(2, "0") : ""}`);
const hoursLabel = (h: number | null) => (h == null ? "–" : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** How many weekly bars a range gets. */
export const weeksFor = (days: number) => (days <= 14 ? 6 : days <= 31 ? 8 : 13);
/** The weeks, oldest first, each 7 days, the last ending on the range's last day. A week is "on" when it sits inside the range. */
export function weekBuckets(range: Pick<Range, "from" | "to" | "days">): { from: string; to: string; on: boolean }[] {
  return Array.from({ length: weeksFor(range.days) }, (_, i) => { const to = addDays(range.to, -7 * i), from = addDays(to, -6); return { from, to, on: from >= range.from }; }).reverse();
}

type Nums = { update: number | null; reply: number | null; waiting: number | null; forms: number | null; remind: number | null; todo: number | null };
/** The six figures for one period. `start` = the first day the app has figures for; `nudgeFrom` = the first day it sent reminders. */
export function figures(p: Period, to: string, start: string, nudgeFrom: string | null): Nums {
  if (to < start) return { update: null, reply: null, waiting: null, forms: null, remind: null, todo: null };
  let reminders = 0, care = 0;
  for (const x of p.perTrainer.values()) { reminders += x.reminders; care += x.careAfter; }
  return {
    update: pct(p.postCount, p.careDays), reply: p.teamN >= 3 ? p.teamMedian : null, waiting: p.waiting, forms: p.formsN >= 3 ? pct(p.formsOk, p.formsN) : null,
    remind: nudgeFrom && to >= nudgeFrom && care >= 14 ? Math.round((reminders / care) * 70) / 10 : null,    // per dog, per week; under two dog-weeks is too little to say
    todo: (() => { const h = p.inc.filter((i) => i.byHand && i.hrs != null).map((i) => i.hrs!); return h.length >= 3 ? median(h) : null; })()
  };
}

/** Did it really move? Percentages: 2 points or more. Everything else: 5% or more (and at least 1 for counts). */
export function moved(key: Chart["key"], now: number | null, was: number | null): boolean | null {
  if (now == null || was == null) return null;
  const d = now - was;
  if (key === "update" || key === "forms") return Math.abs(d) >= 2 ? d > 0 : null;
  if (key === "waiting") return Math.abs(d) >= 1 && Math.abs(d) >= Math.max(1, was) * 0.05 ? d > 0 : null;
  if (key === "remind") return Math.abs(d) >= 0.2 && Math.abs(d) >= was * 0.05 ? d > 0 : null;
  return Math.abs(d) >= Math.max(1, was * 0.05) ? d > 0 : null;
}

const SPEC: { key: Chart["key"]; short: string; title: string; wantUp: boolean; text: (n: number) => string; bar: (n: number) => string; see?: Chart["see"] }[] = [
  { key: "update", short: "Daily updates", title: "Dogs that got an update each day", wantUp: true, text: (n) => `${n}%`, bar: (n) => `${n}%`, see: { v: "trainers", s: "updates" } },
  { key: "reply", short: "Reply time", title: "How long clients wait for a reply", wantUp: false, text: timeLabel, bar: timeShort },
  { key: "waiting", short: "Clients left waiting", title: "Clients left waiting 3 hours or more", wantUp: false, text: String, bar: String, see: { v: "office", hash: "waiting" } },
  { key: "forms", short: "Forms on time", title: "Forms sent on time", wantUp: true, text: (n) => `${n}%`, bar: (n) => `${n}%`, see: { v: "trainers", s: "forms" } },
  { key: "remind", short: "Reminders needed", title: "Reminders needed, per dog each week", wantUp: false, text: (n) => n.toFixed(1), bar: (n) => n.toFixed(1), see: { v: "trainers", s: "reminders" } },
  { key: "todo", short: "To do speed", title: "How fast the office clears To do", wantUp: false, text: hoursLabel, bar: (n) => (n < 48 ? `${Math.round(n)}h` : `${Math.round(n / 24)}d`) }
];

export function overview(snap: Pick<Snapshot, "nudgeFrom">, range: Range, start: string, period: (from: string, to: string) => Period, now: Period = period(range.from, range.to), prev: Period = period(range.prevFrom, range.prevTo)): Overview {
  const nf = snap.nudgeFrom || null;
  const a = figures(now, range.to, start, nf), b = figures(prev, range.prevTo, start, nf);
  const weeks = weekBuckets(range).map((w) => ({ ...w, f: figures(period(w.from, w.to), w.to, start, nf) }));
  let reminders = 0; for (const x of now.perTrainer.values()) reminders += x.reminders;
  const byHand = now.inc.filter((i) => i.byHand).length, bySelf = now.inc.filter((i) => !i.byHand && i.hrs != null).length;
  const notes: Record<Chart["key"], string> = {
    update: now.careDays ? `${now.postCount} of ${now.careDays} dog-days. The promise is one a day.` : "No dogs in app chats in this range.",
    reply: now.teamN ? `Half of replies are faster than this.${now.replyMedian != null ? ` Trainers alone: ${timeLabel(now.replyMedian)}.` : ""}` : "No client messages to answer in this range.",
    waiting: "Or who sent 3 messages with no answer.",
    forms: now.formsN ? `${now.formsOk} of ${now.formsN} forms were in by the deadline.` : "No forms were due in this range.",
    remind: a.remind == null ? "The app wasn't sending reminders yet." : `${reminders} reminder${reminders === 1 ? "" : "s"} sent to trainers in this range.`,
    todo: `${byHand} done by a person. ${bySelf} cleared themselves.`
  };
  const charts: Chart[] = SPEC.map((s) => {
    const n = a[s.key], w = b[s.key], up = moved(s.key, n, w);
    const bars = weeks.map((x) => ({ label: dayLabel(x.from), v: x.f[s.key], text: x.f[s.key] == null ? "" : s.bar(x.f[s.key]!), on: x.on }));
    while (bars.length > 1 && bars[0].v == null) bars.shift();       // weeks from before there was anything to count
    return { key: s.key, short: s.short, title: s.title, value: n == null ? "–" : s.text(n), was: w == null ? "" : s.text(w), up, good: up == null ? null : up === s.wantUp, note: notes[s.key], bars, see: s.see };
  });
  const had = charts.filter((c) => c.value !== "–" && c.was);
  return { charts, better: had.filter((c) => c.good === true).map((c) => c.short), worse: had.filter((c) => c.good === false).map((c) => c.short), same: had.filter((c) => c.good === null).map((c) => c.short) };
}
