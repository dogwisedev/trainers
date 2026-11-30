import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { etDay, etParts, needsUpdateOn } from "./chatRules";
import { addDays } from "./dates";
import { trainerZone } from "./moveRules";
import { hasTrainerPhoto, type MediaItem } from "./reports";
import { BADGES, DogDay, levelFor, trainerStreak, type BadgeDef } from "./badges";

// Streaks and badges, the part that reads and writes (migration 073).
//  rollBadgeDays   the 10-minute job: for today and yesterday, one row per chat in care (what the trainer posted, how fast
//                  clients were answered). Cheap: two days of messages for the chats with a dog in care.
//  badgeState      a trainer's streaks, what each badge counts so far, and the levels earned. Reaching a level is saved
//                  the moment it's seen here and never taken back. Everything counts from app_state.badges_from only.
// Never throws: a missing table (migration not run) just means there is nothing to show.

type Row = DogDay & { trainer_id: string; fast_replies: number; instant_replies: number; signals: number; late_night: boolean };
const PAGE = 1000;
async function pageAll<T>(run: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await run(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data || []) as T[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}
export async function badgesFrom(sb: SupabaseClient = serviceClient()): Promise<string | null> {
  const { data, error } = await sb.from("app_state").select("value").eq("key", "badges_from").maybeSingle();
  const v = String(data?.value || "");
  return !error && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

type Bk = { id: string; hubspot_deal_id: string | null; trainer_id: string; dog_name: string | null; start_date: string; end_date: string; status: string; picked_up_at: string | null; followup_only?: boolean | null };
type Msg = { chat_id: string; sender_role: string; sender_id: string | null; body: string | null; media: { kind?: string }[] | null; created_at: string };

export async function rollBadgeDays(now = new Date(), sb: SupabaseClient = serviceClient()): Promise<{ rows: number; skipped?: string }> {
  try {
    const from = await badgesFrom(sb);
    if (!from) return { rows: 0, skipped: "migration 073 not run" };
    const today = etParts(now).date, days = [addDays(today, -1), today].filter((d) => d >= from);
    const { data: cr, error } = await sb.from("chats").select("id, deal_key, trainer_id, title, quiet_at").eq("status", "open").not("trainer_id", "is", null);
    if (error) return { rows: 0, skipped: error.message };
    const chats = ((cr || []) as { id: string; deal_key: string; trainer_id: string; title: string | null; quiet_at: string | null }[]).filter((c) => !c.quiet_at); // quiet = finishing on Signal: paused
    const keys = [...new Set(chats.map((c) => c.deal_key))];
    if (!keys.length || !days.length) return { rows: 0 };
    const sel = "id, hubspot_deal_id, trainer_id, dog_name, start_date, end_date, status, picked_up_at, followup_only";
    const bks: Bk[] = [];
    for (let i = 0; i < keys.length; i += 150) {
      const part = keys.slice(i, i + 150), ids = part.filter((k) => /^[0-9a-f-]{36}$/i.test(k)), deals = part.filter((k) => /^\d+$/.test(k));
      const [a, b] = await Promise.all([
        deals.length ? sb.from("bookings").select(sel).in("hubspot_deal_id", deals).neq("status", "cancelled").gte("end_date", days[0]) : Promise.resolve({ data: [] }),
        ids.length ? sb.from("bookings").select(sel).in("id", ids).neq("status", "cancelled").gte("end_date", days[0]) : Promise.resolve({ data: [] })
      ]);
      bks.push(...((a.data || []) as Bk[]), ...((b.data || []) as Bk[]));
    }
    // The chats with a dog in care (picked up) on either day, with that trainer
    const due = new Map<string, Bk[]>(); // `${chat}|${day}`
    const live = chats.filter((c) => {
      let any = false;
      for (const d of days) {
        const mine = bks.filter((b) => (b.hubspot_deal_id || b.id) === c.deal_key && b.trainer_id === c.trainer_id && !b.followup_only && needsUpdateOn(b, d));
        if (mine.length) { due.set(`${c.id}|${d}`, mine); any = true; }
      }
      return any;
    });
    if (!live.length) return { rows: 0 };
    const since = `${addDays(days[0], 0)}T00:00:00Z`; // a little before the Eastern day starts: bucketed by Eastern day below
    const msgs: Msg[] = [];
    for (let i = 0; i < live.length; i += 80) {
      const ids = live.slice(i, i + 80).map((c) => c.id);
      msgs.push(...await pageAll<Msg>((f, t) => sb.from("chat_messages").select("chat_id, sender_role, sender_id, body, media, created_at").in("chat_id", ids).gte("created_at", since).order("created_at").range(f, t), 8000));
    }
    const rows: Record<string, unknown>[] = [];
    for (const c of live) {
      const mine = msgs.filter((m) => m.chat_id === c.id);
      // Replies: the first unanswered client message to the trainer's next one. A person in the office answering ends the wait.
      const credit = new Map<string, { fast: number; instant: number; signal: number }>();
      let wait: { at: number; n: number } | null = null;
      for (const m of mine) {
        const t = Date.parse(m.created_at);
        if (m.sender_role === "client") wait = wait ? { at: wait.at, n: wait.n + 1 } : { at: t, n: 1 };
        else if (m.sender_role === "trainer" && wait) {
          const gap = t - wait.at, d = etDay(m.created_at), x = credit.get(d) || { fast: 0, instant: 0, signal: 0 };
          if (gap <= 3600000) x.fast++;
          if (gap <= 60000) x.instant++;
          if (wait.n >= 2 && gap <= 1800000) x.signal++;
          credit.set(d, x); wait = null;
        } else if (m.sender_role === "admin" && m.sender_id) wait = null;
      }
      for (const d of days) {
        const dogs = due.get(`${c.id}|${d}`);
        if (!dogs) continue;
        const ups = mine.filter((m) => m.sender_role === "trainer" && etDay(m.created_at) === d);
        const kinds = ups.flatMap((m) => (m.media || []).map((x) => x.kind));
        const cr2 = credit.get(d);
        rows.push({ trainer_id: c.trainer_id, chat_id: c.id, day: d, dogs: [...new Set(dogs.map((b) => (b.dog_name || "").trim()).filter(Boolean))].join(" & ") || c.title || "Dog", dog_count: dogs.length,
          updates: ups.length, photo: kinds.includes("photo"), video: kinds.includes("video"), text_len: ups.reduce((n, m) => Math.max(n, (m.body || "").trim().length), 0),
          first_at: ups[0]?.created_at || null, fast_replies: cr2?.fast || 0, instant_replies: cr2?.instant || 0, signals: cr2?.signal || 0,
          late_night: ups.some((m) => etParts(new Date(m.created_at)).hour < 5), updated_at: now.toISOString() });
      }
    }
    for (let i = 0; i < rows.length; i += 200) { const { error: e } = await sb.from("trainer_dog_days").upsert(rows.slice(i, i + 200), { onConflict: "trainer_id,chat_id,day" }); if (e) return { rows: i, skipped: e.message }; }
    return { rows: rows.length };
  } catch (e) { return { rows: 0, skipped: (e as Error).message }; }
}

type B = { id: string; hubspot_deal_id: string | null; dog_name: string | null; client_email: string | null; program: string | null; program_choice?: string | null; rehab: boolean | null; weeks: number | null; start_date: string; end_date: string;
      extra_days: number | null; unpaid_days?: number | null; dropped_off_at: string | null; created_at: string; followup_only?: boolean | null; status: string };
type R = { id: string; booking_id: string; kind: string; status: string; submitted_at: string | null; due_by: string | null; approved_at?: string | null; by_admin: boolean; media: MediaItem[] | null; answers: Record<string, unknown> | null };
export type BadgeProgress = { def: BadgeDef; count: number; level: number; next: number | null; from: number; pct: number };
export type BadgeState = {
  from: string; today: string; streak: ReturnType<typeof trainerStreak>; badges: BadgeProgress[];
  fresh: { def: BadgeDef; level: number }[]; praise: { quote: string; who: string; at: string } | null; hidden: boolean; newsOff: boolean;
};
const FILM_DOGS = ["beethoven", "marley", "toto", "lassie", "hooch", "benji", "bolt", "scooby", "pongo", "perdita", "hachi", "balto", "cujo", "lady", "bruiser", "fang", "einstein", "slinky", "dug", "shadow", "chance"];
const hourIn = (iso: string, tz: string) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
const safe = async <T>(run: () => Promise<T>, or: T): Promise<T> => { try { return await run(); } catch { return or; } };

/** `skipHidden`: for Today, where a trainer who folded it all away costs nothing to load. */
export async function badgeState(trainerId: string, opts: { skipHidden?: boolean } = {}, now = new Date(), sb: SupabaseClient = serviceClient()): Promise<BadgeState | null> {
  try {
    const from = await badgesFrom(sb);
    if (!from) return null;
    const today = etParts(now).date, fromIso = `${from}T00:00:00Z`;
    const { data: tr, error: te } = await sb.from("trainers").select("id, state, capacity, started_on, badges_hidden, badge_news_off").eq("id", trainerId).maybeSingle();
    if (te || !tr) return null;
    const t = tr as { id: string; state: string | null; capacity: number | null; started_on: string | null; badges_hidden: boolean; badge_news_off: boolean };
    if (opts.skipHidden && t.badges_hidden) return null;
    const tz = trainerZone(t.state);
    // Everything that doesn't depend on something else is asked for at once
    const pBookings = safe(() => pageAll<B>((f, to) => sb.from("bookings").select("*").eq("trainer_id", trainerId).neq("status", "cancelled").range(f, to), 5000), [] as B[]);
    const pReps = safe(() => pageAll<R>((f, to) => sb.from("reports").select("id, booking_id, kind, status, submitted_at, due_by, approved_at, by_admin, media, answers").eq("trainer_id", trainerId).gte("due_by", fromIso).order("due_by").range(f, to), 4000), [] as R[]);
    const pChats = safe(async () => ((await sb.from("chats").select("id, deal_key, client_name, title").eq("trainer_id", trainerId).limit(2000)).data || []) as { id: string; deal_key: string; client_name: string | null; title: string | null }[], []);
    const pMemo = safe(async () => new Set((((await sb.from("form_coaching").select("report_id").eq("trainer_id", trainerId).eq("outcome", "first_time").gte("at", fromIso).limit(2000)).data || []) as { report_id: string }[]).map((x) => x.report_id)).size, 0);
    const pUser = safe(async () => ((await sb.from("profiles").select("id").eq("trainer_id", trainerId).eq("role", "trainer").limit(1).maybeSingle()).data?.id as string | undefined) || null, null);
    const pHad = sb.from("trainer_badges").select("badge, level, seen_at").eq("trainer_id", trainerId);
    const rows = await pageAll<Row>((f, to) => sb.from("trainer_dog_days").select("*").eq("trainer_id", trainerId).gte("day", from).order("day").range(f, to));
    const streak = trainerStreak(rows, today);
    const c: Record<string, number> = {};
    // ── From the daily rows ──
    const byDay = new Map<string, Row[]>();
    for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) || []), r]);
    let photo = 0, video = 0, early = 0, sunset = 0, vacancy = 0;
    const all = (rs: Row[]) => rs.every((r) => r.updates > 0);
    for (const [day, rs] of byDay) {
      if (rs.some((r) => r.photo)) photo++;
      if (rs.some((r) => r.video)) video++;
      const firsts = rs.map((r) => r.first_at).filter((x): x is string => !!x).sort();
      if (firsts.some((x) => { const h = hourIn(x, tz); return h >= 5 && h < 10; })) early++; // 2 am is a late night, not an early start
      if (all(rs) && rs.every((r) => r.first_at && etParts(new Date(r.first_at)).hour < 18)) sunset++;
      if (all(rs) && Number(t.capacity) > 0 && rs.reduce((n, r) => n + (r.dog_count || 1), 0) >= Number(t.capacity)) vacancy++;
      const md = day.slice(5), wd = new Date(`${day}T12:00:00Z`).getUTCDay();
      if (md === "05-04" && all(rs)) c.may4 = 1;
      if (md.endsWith("-13") && wd === 5 && all(rs)) c.fri13 = 1;
      if (md === "12-25" && rs.some((r) => r.updates > 0)) c.xmas = 1;
      if (md === "02-02" && rs.some((r) => r.updates > 0)) c.feb2 = 1;
    }
    Object.assign(c, { daily_beagle: photo, show_progress: video, good_morning: early, before_sunset: sunset, vacancy, groundhog: streak.best,
      fast: rows.reduce((n, r) => n + (r.fast_replies || 0), 0), signal: rows.reduce((n, r) => n + (r.signals || 0), 0),
      catch_me: rows.some((r) => r.instant_replies > 0) ? 1 : 0, midnight: rows.some((r) => r.late_night) ? 1 : 0, n101: photo >= 101 ? 1 : 0 });

    // ── Programs ──
    const bookings = await pBookings;
    const done = bookings.filter((b) => !b.followup_only && b.end_date >= from && (b.end_date < today || (!!b.dropped_off_at && b.end_date <= today)));
    const big = (b: B) => /big puppy/i.test(`${b.program || ""} ${b.program_choice || ""}`);
    const perDeal = new Map<string, number>();
    for (const b of done) if (b.hubspot_deal_id) perDeal.set(b.hubspot_deal_id, (perDeal.get(b.hubspot_deal_id) || 0) + 1);
    Object.assign(c, { graduate: done.length, welcome: done.length ? 1 : 0, crate: done.filter(big).length, terrier: done.filter((b) => b.rehab).length, corner: done.some((b) => b.rehab) ? 1 : 0,
      double: [...perDeal.values()].filter((n) => n >= 2).length, extended: done.filter((b) => (b.extra_days || 0) - (b.unpaid_days || 0) > 0).length,
      pawssible: bookings.filter((b) => !b.followup_only && b.created_at >= fromIso && Date.parse(`${b.start_date}T12:00:00Z`) - Date.parse(b.created_at) <= 3.5 * 86400000 && (b.end_date < today || !!b.dropped_off_at)).length,
      seen_this: bookings.some((b) => b.start_date >= from && FILM_DOGS.includes((b.dog_name || "").trim().toLowerCase())) ? 1 : 0 });
    // A client who came back to the same trainer on a new deal
    const deals = new Map<string, Map<string, string>>(); // client email → deal → first booked
    for (const b of bookings) { const e = (b.client_email || "").toLowerCase(); if (!e || !b.hubspot_deal_id) continue; const m = deals.get(e) || new Map<string, string>(); if (!m.has(b.hubspot_deal_id) || b.created_at < m.get(b.hubspot_deal_id)!) m.set(b.hubspot_deal_id, b.created_at); deals.set(e, m); }
    c.sequel = [...deals.values()].some((m) => m.size >= 2 && [...m.values()].sort().slice(1).some((x) => x >= fromIso)) ? 1 : 0;

    // ── Forms ──
    const reps = await pReps;
    const onTime = (r: R) => !!r.submitted_at && !!r.due_by && r.submitted_at <= r.due_by && !r.by_admin;
    let run = 0, bestRun = 0;
    for (const r of reps.filter((x) => x.due_by! <= now.toISOString() || x.submitted_at)) { if (onTime(r)) { run++; bestRun = Math.max(bestRun, run); } else if (r.status !== "waived") run = 0; }
    const handovers = reps.filter((r) => r.kind === "handover" && r.status === "approved" && !r.by_admin);
    const sentBack = handovers.length ? await safe(async () => new Set((((await sb.from("ai_form_checks").select("report_id").in("report_id", handovers.map((r) => r.id)).eq("outcome", "sent_back")).data || []) as { report_id: string }[]).map((x) => x.report_id)), new Set<string>()) : new Set<string>();
    const weekly = reps.filter((r) => r.kind === "weekly");
    const YES = ["skin", "body", "eyes", "potty", "appetite"];
    Object.assign(c, { form_order: bestRun, king: handovers.filter((r) => !sentBack.has(r.id)).length, looking: handovers.filter((r) => hasTrainerPhoto(r.media || [])).length,
      truth: weekly.filter((r) => r.submitted_at && YES.some((k) => r.answers?.[k] === "yes" && String(r.answers?.[`${k}_detail`] || "").trim().length >= 15)).length,
      snout: done.filter((b) => { const w = weekly.filter((r) => r.booking_id === b.id); return w.length >= Math.max(1, (b.weeks || 1) - 1) && w.every(onTime); }).length });
    c.memo = await pMemo;

    // ── Clients ──
    const chatRows = await pChats;
    const chatIds = chatRows.map((x) => x.id);
    type P = { message_id: string; chat_id: string; sent_at: string };
    const praise: P[] = [];
    for (let i = 0; i < chatIds.length; i += 150) praise.push(...await safe(async () => ((await sb.from("message_needs").select("message_id, chat_id, sent_at").eq("praise", true).in("chat_id", chatIds.slice(i, i + 150)).gte("sent_at", fromIso).limit(1000)).data || []) as P[], [] as P[]));
    const keyOf = new Map(chatRows.map((x) => [x.id, x.deal_key]));
    c.they_like = praise.length;
    c.woof = praise.filter((p) => { const k = keyOf.get(p.chat_id), d = etDay(p.sent_at); return bookings.some((b) => (b.hubspot_deal_id || b.id) === k && b.start_date <= d && d < addDays(b.start_date, 7)); }).length;
    // The office never had to chase: no "no update for 2 days" or "form late after 2 reminders" during the stay
    const chased = done.length ? await safe(async () => new Set((((await sb.from("chat_incidents").select("booking_id, chat_id").in("kind", ["trainer_silent", "form_chase"]).gte("opened_at", fromIso).limit(3000)).data || []) as { booking_id: string | null; chat_id: string | null }[])
      .flatMap((x) => [x.booking_id, x.chat_id ? keyOf.get(x.chat_id) : null]).filter((x): x is string => !!x)), new Set<string>()) : new Set<string>();
    c.houston = done.filter((b) => !chased.has(b.id) && !chased.has(b.hubspot_deal_id || b.id)).length;
    c.bark = await safe(async () => {
      const { data } = await sb.from("followups").select("booking_id, bookings!inner(trainer_id, followup_trainer_id)").eq("completed", true).gte("reported_at", fromIso).limit(2000);
      return ((data || []) as unknown as { bookings: { trainer_id: string; followup_trainer_id: string | null } }[]).filter((x) => (x.bookings.followup_trainer_id || x.bookings.trainer_id) === trainerId).length;
    }, 0);
    // Things done as their own login
    const userId = await pUser;
    if (userId) {
      c.great_scott = await safe(async () => ((await sb.from("scheduled_messages").select("id", { count: "exact", head: true }).eq("created_by", userId).gte("created_at", fromIso)).count || 0) > 0 ? 1 : 0, 0);
      c.speech = await safe(async () => ((await sb.from("ai_voice").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("mode", "chat").gte("created_at", fromIso)).count || 0) > 0 ? 1 : 0, 0);
    }
    // Time with Dogwise: the one thing that reaches back, from the date an admin put on their profile
    c.years = t.started_on ? Math.max(0, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${t.started_on}T00:00:00Z`)) / (30.4375 * 86400000))) : 0;

    // ── Levels: save what's newly reached, never take anything back ──
    const { data: had } = await pHad;
    const have = new Map(((had || []) as { badge: string; level: number; seen_at: string | null }[]).map((x) => [`${x.badge}|${x.level}`, x.seen_at]));
    const add: { trainer_id: string; badge: string; level: number }[] = [];
    const badges: BadgeProgress[] = BADGES.map((def) => {
      const count = c[def.id] || 0, l = levelFor(def, count);
      let level = l.level;
      for (let n = 1; n <= def.levels.length; n++) { if (n <= l.level && !have.has(`${def.id}|${n}`)) add.push({ trainer_id: trainerId, badge: def.id, level: n }); if (have.has(`${def.id}|${n}`)) level = Math.max(level, n); }
      const next = level < def.levels.length ? def.levels[level] : null, base = level ? def.levels[level - 1] : 0;
      return { def, count, level, next, from: base, pct: next ? Math.max(0, Math.min(1, count / next)) : 1 };
    });
    if (add.length) await sb.from("trainer_badges").upsert(add, { onConflict: "trainer_id,badge,level", ignoreDuplicates: true });
    const unseen = new Map<string, number>();
    for (const a of add) unseen.set(a.badge, Math.max(unseen.get(a.badge) || 0, a.level));
    for (const [k, seen] of have) if (!seen) { const [b, l] = k.split("|"); unseen.set(b, Math.max(unseen.get(b) || 0, Number(l))); }
    const fresh = [...unseen.entries()].map(([id, level]) => ({ def: BADGES.find((b) => b.id === id)!, level })).filter((x) => x.def);
    // The latest kind words, for the card
    let quote: BadgeState["praise"] = null;
    const last = praise.sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0];
    if (last) {
      const body = await safe(async () => String((await sb.from("chat_messages").select("body").eq("id", last.message_id).maybeSingle()).data?.body || ""), "");
      const ch = chatRows.find((x) => x.id === last.chat_id);
      if (body.trim()) quote = { quote: body.trim().slice(0, 160), who: `${(ch?.client_name || "A client").split(" ")[0]}, about ${ch?.title || "their dog"}`, at: last.sent_at };
    }
    return { from, today, streak, badges, fresh, praise: quote, hidden: !!t.badges_hidden, newsOff: !!t.badge_news_off };
  } catch { return null; }
}
