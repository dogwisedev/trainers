import type { Period, Range } from "./pulse";
import { addDays, daysBetween } from "./dates";
import { dayET } from "./pulseMath";
import { dayLabel } from "./pulseOverview";
import { vagueName } from "./access";
import { LATE_LABELS } from "./auditWords";

// Pulse → App use: who opens their chats, when, what brought them in, and the problems people hit. Pure, so it can be tested.
// A person "opened a chat" on a day if they opened a chat screen, their read mark moved, or they posted in one that day.
// Office people count as active on a day they did anything in the app.

/** One person, one day (US Eastern): o opens, p of them from a notification, s by themselves, r read marks, m messages, a actions. */
export type SUseDay = { u: string; d: string; o: number; p: number; s: number; r: number; m: number; a: number; i: boolean | null; h: number[] };
export type SUse = {
  ready: boolean;                                                             // migration 076 has been run
  days: SUseDay[];
  last: Record<string, { c: string | null; a: string | null }>;               // each login's latest chat open (c) and latest anything (a)
  people: { u: string; role: string; t: string | null; name: string }[];      // every login
  locked: string[]; push: string[];                                           // logins locked out; logins with notifications on
  badges: { t: string; e: string; seen: boolean }[];                          // a badge level earned (day), and whether its trainer has seen it
  /** Sign-ins, and everything that failed. at = the moment; who = the name the log kept; email = theirs, when the log kept it. */
  log: { d: string; at?: string; u: string | null; who: string; email?: string; role: string; action: string; detail: string; error: string; ok: boolean | null }[];
};

export type UseGroup = { key: "trainers" | "clients" | "office"; label: string; did: string; active: number; total: number; was: number | null; days: { d: string; n: number; on: boolean }[] };
export type UsePerson = { key: string; group: UseGroup["key"]; name: string; sub: string; href: string | null; days: boolean[]; last: string; lastDays: number | null; installed: boolean | null; push: boolean; quiet: boolean };
/** One time it happened: when (Eastern), who (a name), what they were (Trainer, Office…), on what, and what the app said. */
export type UseProblemItem = { when: string; who: string; role: string; about: string; said: string };
/** One kind of problem, every time it happened in the range. why: what the app said (or which screen), counted. machine: not a person (the Claude connector). */
export type UseProblem = { what: string; n: number; people: string[]; last: string; machine: boolean; whyLabel: string; why: { text: string; n: number }[]; items: UseProblemItem[]; more: number };
export type UseView = {
  ready: boolean; groups: UseGroup[]; via: { push: number; self: number } | null; hours: number[];
  badges: { earned: number; seen: number; unseen: { name: string; n: number; href: string }[] };
  signins: { n: number; people: number; failed: number; asked: number };
  quiet: UsePerson[]; people: UsePerson[]; problems: UseProblem[]; problemsNow: number; problemsWas: number;
};

type Ent = { key: string; group: UseGroup["key"]; name: string; sub: string; href: string | null; users: string[]; inNow: boolean; inPrev: boolean; careToday: boolean };
const chatDay = (x: SUseDay) => x.o + x.r + x.m > 0;
const anyDay = (x: SUseDay) => chatDay(x) || x.a > 0;
const ROLE: Record<string, string> = { trainer: "Trainer", client: "Client", admin: "Office", sales: "Sales", "sign-in": "Signing in" };
/** "/t/chats/3f2a…" → "a dog's chat": where a screen error happened, in plain words. */
export function screenName(path: string): string {
  const p = path.replace(/[0-9a-f]{8}-[0-9a-f-]+/gi, "…").replace(/\?.*$/, "");
  const known: [RegExp, string][] = [[/^\/[tca]\/chats\/…/, "a dog's chat"], [/^\/c(\/|$)/, "their chat"], [/^\/t\/reports/, "a form"], [/^\/t\/badges/, "Badges"], [/^\/t\/?$/, "Today"], [/^\/t\/calendar/, "Calendar"],
    [/^\/a\/?$/, "To do"], [/^\/a\/dogs\/…/, "a dog's page"], [/^\/a\/trainers/, "Trainers"], [/^\/a\/pulse/, "Pulse"], [/^\/login/, "the sign-in screen"]];
  return known.find(([re]) => re.test(p))?.[1] || p || "a screen";
}

export function useView(o: {
  use: SUse; today: string; range: Range; now: Period; prev: Period;
  trainers: { id: string; name: string }[]; chats: { id: string; cu?: string | null; quiet: boolean; client: string; title: string }[];
}): UseView {
  const { use, today, range, now, prev } = o;
  const byUser = new Map<string, SUseDay[]>();
  for (const x of use.days) (byUser.get(x.u) || byUser.set(x.u, []).get(x.u)!).push(x);
  const locked = new Set(use.locked), push = new Set(use.push);

  // Who we're looking at: trainers with a dog in an app chat, clients with a dog in care, and the office
  const ents: Ent[] = [];
  const careToday = (p: Period) => p.live.filter((b) => b.start <= today && b.end > today);
  const todayTrainers = new Set(careToday(now).filter((b) => { const c = now.chatOf(b); return c && !c.quiet; }).map((b) => b.t));
  for (const t of o.trainers) {
    if (/\btest\b/i.test(t.name)) continue;
    const a = now.perTrainer.get(t.id), b = prev.perTrainer.get(t.id), inNow = !!a && a.care > 0, inPrev = !!b && b.care > 0;
    if (!inNow && !inPrev && !todayTrainers.has(t.id)) continue;
    const dogs = a?.dogs.size || 0;
    ents.push({ key: `t:${t.id}`, group: "trainers", name: t.name, sub: `Trainer${dogs ? ` · ${dogs} dog${dogs === 1 ? "" : "s"}` : ""}`, href: `/a/trainers/${t.id}`, users: use.people.filter((p) => p.t === t.id && p.role === "trainer").map((p) => p.u), inNow, inPrev, careToday: todayTrainers.has(t.id) });
  }
  const chatsIn = (p: Period, from: string, to: string) => new Set(p.live.filter((b) => b.start <= to && b.end > from).map((b) => p.chatOf(b)).filter((c) => c && !c.quiet).map((c) => c!.id));
  const cNow = chatsIn(now, range.from, range.to), cPrev = chatsIn(prev, range.prevFrom, range.prevTo), cToday = chatsIn(now, today, today);
  const clients = new Map<string, Ent>();
  for (const c of o.chats) {
    if (c.quiet || !(cNow.has(c.id) || cPrev.has(c.id) || cToday.has(c.id))) continue;
    const key = `c:${c.cu || c.id}`, had = clients.get(key);
    if (had) { had.sub += `, ${c.title || "Dog"}`; had.inNow ||= cNow.has(c.id); had.inPrev ||= cPrev.has(c.id); had.careToday ||= cToday.has(c.id); }
    else clients.set(key, { key, group: "clients", name: c.client || "Client", sub: `Client · ${c.title || "Dog"}`, href: `/a/chats/${c.id}`, users: c.cu ? [c.cu] : [], inNow: cNow.has(c.id), inPrev: cPrev.has(c.id), careToday: cToday.has(c.id) });
  }
  ents.push(...clients.values());
  for (const p of use.people) if ((p.role === "admin" || p.role === "sales") && !locked.has(p.u)) ents.push({ key: `o:${p.u}`, group: "office", name: p.name || "Office", sub: p.role === "sales" ? "Sales" : "Office", href: null, users: [p.u], inNow: true, inPrev: true, careToday: false });

  const rows = (e: Ent) => e.users.flatMap((u) => byUser.get(u) || []);
  const on = (e: Ent) => (e.group === "office" ? anyDay : chatDay);
  const activeIn = (e: Ent, from: string, to: string) => rows(e).some((x) => x.d >= from && x.d <= to && on(e)(x));
  const last28 = Array.from({ length: 28 }, (_, i) => addDays(today, i - 27)), last14 = last28.slice(14);

  const groups: UseGroup[] = ([["trainers", "Trainers", "opened a chat"], ["clients", "Clients", "opened their chat"], ["office", "Office", "used the app"]] as const).map(([key, label, did]) => {
    const g = ents.filter((e) => e.group === key), inNow = g.filter((e) => e.inNow), inPrev = g.filter((e) => e.inPrev);
    const daySets = new Map<string, number>();
    for (const e of g) for (const d of new Set(rows(e).filter((x) => x.d >= last28[0] && on(e)(x)).map((x) => x.d))) daySets.set(d, (daySets.get(d) || 0) + 1);
    return { key, label, did, active: inNow.filter((e) => activeIn(e, range.from, range.to)).length, total: inNow.length, was: inPrev.length ? inPrev.filter((e) => activeIn(e, range.prevFrom, range.prevTo)).length : null,
      days: last28.map((d) => ({ d, n: daySets.get(d) || 0, on: d >= range.from && d <= range.to })) };
  });

  const person = (e: Ent): UsePerson => {
    const r = rows(e), f = on(e), stamps = e.users.map((u) => (e.group === "office" ? use.last[u]?.a : use.last[u]?.c)).filter((x): x is string => !!x).sort();
    const lastIso = stamps[stamps.length - 1] || null, lastDays = lastIso ? Math.max(0, daysBetween(dayET(lastIso), today)) : null;
    const inst = [...r].sort((a, b) => b.d.localeCompare(a.d)).find((x) => x.i != null)?.i ?? null;
    const set = new Set(r.filter(f).map((x) => x.d));
    return { key: e.key, group: e.group, name: e.name, sub: e.sub, href: e.href, days: last14.map((d) => set.has(d)), last: lastDays == null ? "never" : lastDays === 0 ? "today" : lastDays === 1 ? "yesterday" : `${lastDays} days ago`, lastDays, installed: inst, push: e.users.some((u) => push.has(u)), quiet: e.careToday && e.group !== "office" && (lastDays ?? 9999) >= 3 };
  };
  const all = ents.filter((e) => e.inNow || e.careToday).map((e) => ({ e, p: person(e) }));
  const far = (p: UsePerson) => p.lastDays ?? 9999;
  const quiet = all.filter(({ p }) => p.quiet).map((x) => x.p).sort((a, b) => far(b) - far(a) || a.name.localeCompare(b.name));
  const people = all.map((x) => x.p).sort((a, b) => far(a) - far(b) || a.name.localeCompare(b.name));

  // How they got in, and when: trainers and clients only (it's about chats)
  const chatUsers = new Set(ents.filter((e) => e.group !== "office").flatMap((e) => e.users));
  let pushN = 0, selfN = 0; const hours = Array.from({ length: 24 }, () => 0);
  for (const x of use.days) { if (x.d < range.from || x.d > range.to || !chatUsers.has(x.u)) continue; pushN += x.p; selfN += x.s; for (const h of x.h) if (h >= 0 && h < 24) hours[h]++; }

  const inR = (d: string) => d >= range.from && d <= range.to, inP = (d: string) => d >= range.prevFrom && d <= range.prevTo;
  const tName = new Map(o.trainers.map((t) => [t.id, t.name]));
  const earned = use.badges.filter((b) => inR(b.e)), unseen = new Map<string, number>();
  for (const b of use.badges) if (!b.seen) unseen.set(b.t, (unseen.get(b.t) || 0) + 1);

  // Who did it, by name: the trainer, the client, the office person; then the name the log kept; then their email
  const person2 = new Map(use.people.map((p) => [p.u, p])), clientOf = new Map(o.chats.filter((c) => c.cu).map((c) => [c.cu!, c.client]));
  const whoOf = (l: SUse["log"][number]): string => {
    const p = l.u ? person2.get(l.u) : null;
    const known = p ? (p.role === "trainer" ? tName.get(p.t || "") : p.role === "client" ? clientOf.get(p.u) : p.name) : (l.u && clientOf.get(l.u)) || "";
    return known || (!vagueName(l.who) && !/^someone/i.test(l.who) ? l.who : "") || l.email || (l.role === "sign-in" ? "Not signed in" : "Not known");
  };
  const whenOf = (l: SUse["log"][number]) => (l.at ? new Date(l.at).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : dayLabel(l.d));
  /** An action the log kept under its code name ("scheduleMessageAction") reads as words. */
  const words = (a: string) => LATE_LABELS[a] || (/^[a-z]+(?:[A-Z][a-z0-9]+)+$/.test(a) ? a.replace(/Action$/, "").replace(/([A-Z])/g, " $1").toLowerCase().replace(/^./, (c) => c.toUpperCase()) : a);
  const CONNECTOR = /through Claude$/i;

  const signIn = use.log.filter((l) => inR(l.d) && /^Signed in/i.test(l.action));
  const fails = use.log.filter((l) => l.ok === false && !/^Tried (to sign in|a sign-in code)/i.test(l.action));
  const people1 = fails.filter((l) => !CONNECTOR.test(l.action));                       // what people hit; the connector's own slips are listed, not counted
  const kinds = new Map<string, SUse["log"]>();
  for (const l of fails.filter((l) => inR(l.d))) { const what = /^Saw an error screen/i.test(l.action) ? "A screen didn't load" : words(l.action); (kinds.get(what) || kinds.set(what, []).get(what)!).push(l); }
  const problems: UseProblem[] = [...kinds.entries()].map(([what, list]) => {
    const screen = what === "A screen didn't load", rows = [...list].sort((a, b) => (b.at || b.d).localeCompare(a.at || a.d));
    const pageOf = (l: SUse["log"][number]) => screenName(l.detail.match(/page: (\S+)/)?.[1] || ""), device = (l: SUse["log"][number]) => l.detail.match(/device: ([^·]+)/)?.[1]?.trim() || "";
    const why = new Map<string, number>();
    for (const l of rows) { const k = screen ? pageOf(l).replace(/^./, (c) => c.toUpperCase()) : l.error || "No reason kept"; why.set(k, (why.get(k) || 0) + 1); }
    const names = [...new Set(rows.map(whoOf))];
    return { what, n: rows.length, people: names, last: dayLabel(rows[0].d), machine: CONNECTOR.test(what), whyLabel: screen ? "Where" : "What the app said", why: [...why.entries()].map(([text, n]) => ({ text, n })).sort((a, b) => b.n - a.n),
      items: rows.slice(0, 25).map((l) => ({ when: whenOf(l), who: whoOf(l), role: ROLE[l.role] || "", about: screen ? [pageOf(l), device(l)].filter(Boolean).join(" · ") : l.detail, said: screen ? l.error : l.error || "" })), more: Math.max(0, rows.length - 25) };
  }).sort((a, b) => Number(a.machine) - Number(b.machine) || b.n - a.n || a.what.localeCompare(b.what));

  return {
    ready: use.ready, groups, via: pushN + selfN > 0 ? { push: pushN, self: selfN } : null, hours,
    badges: { earned: earned.length, seen: earned.filter((b) => b.seen).length, unseen: [...unseen.entries()].map(([t, n]) => ({ name: tName.get(t) || "Trainer", n, href: `/a/trainers/${t}` })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)) },
    signins: { n: signIn.length, people: new Set(signIn.map((l) => l.u || l.who)).size, failed: use.log.filter((l) => inR(l.d) && /^Tried (to sign in|a sign-in code)/i.test(l.action)).length, asked: use.log.filter((l) => inR(l.d) && /^Asked for a sign-in/i.test(l.action)).length },
    quiet, people, problems, problemsNow: people1.filter((l) => inR(l.d)).length, problemsWas: people1.filter((l) => inP(l.d)).length
  };
}

// ── Kept small: the snapshot holds 180 days of these, and the cache takes 2 MB at most ──
/** The same thing as SUse, with each day as a short row of numbers: [login, days since `from`, o, p, s, r, m, a, installed (1, 0, -1 unknown), hours as bits]. */
export type SUsePacked = Omit<SUse, "days"> & { from: string; users: string[]; rows: number[][] };
export function packUse(use: SUse, from: string): SUsePacked {
  const users: string[] = [], at = new Map<string, number>();
  const idx = (u: string) => { if (!at.has(u)) { at.set(u, users.length); users.push(u); } return at.get(u)!; };
  const rows = use.days.filter((x) => x.d >= from).map((x) => [idx(x.u), daysBetween(from, x.d), x.o, x.p, x.s, x.r, x.m, x.a, x.i == null ? -1 : x.i ? 1 : 0, x.h.reduce((n, h) => n | (1 << h), 0)]);
  const { days: _d, ...rest } = use;
  return { ...rest, from, users, rows };
}
export function unpackUse(p: SUsePacked): SUse {
  const { from, users, rows, ...rest } = p;
  return { ...rest, days: rows.map(([u, d, o, pp, s, r, m, a, i, bits]) => ({ u: users[u], d: addDays(from, d), o, p: pp, s, r, m, a, i: i < 0 ? null : i === 1, h: Array.from({ length: 24 }, (_, h) => h).filter((h) => bits & (1 << h)) })) };
}
