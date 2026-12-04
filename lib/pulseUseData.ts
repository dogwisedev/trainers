import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { addDays, todayIso } from "./dates";
import { dayET } from "./pulseMath";
import { lockActive } from "./access";
import { SIGNIN_ACTIONS } from "./audit";
import { packUse, type SUse, type SUseDay, type SUsePacked } from "./pulseUseView";

// Pulse → App use: what's read from the database (the last 180 days, squeezed down). Kept with the Pulse snapshot for an hour.
// Never throws: before migration 076 it says so (ready: false) and Pulse shows the rest.

async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 200; i++) {
    const { data, error } = await q(i * 1000, i * 1000 + 999);
    if (error) throw new Error(error.message);
    const rows = data || []; out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
type Row = { user_id: string; day: string; opens: number; pushes: number; selfs: number; reads: number; posts: number; acts: number; installed: boolean | null; last_chat: string | null; last_any: string | null; hours: number[] | null };

export async function buildUsePart(sb: SupabaseClient = serviceClient()): Promise<SUsePacked & { points: number }> {
  const from = addDays(todayIso(), -179), fromTs = `${from}T00:00:00Z`;
  const empty: SUsePacked & { points: number } = { ready: false, from, users: [], rows: [], last: {}, people: [], locked: [], push: [], badges: [], log: [], points: 0 };
  try {
    let days: SUseDay[]; const last: Record<string, { c: string | null; a: string | null }> = {};
    try {
      const got = await all<Row>((a, b) => sb.rpc("pulse_use", { p_from: fromTs }).range(a, b));
      days = got.map((r) => ({ u: r.user_id, d: r.day, o: r.opens, p: r.pushes, s: r.selfs, r: r.reads, m: r.posts, a: r.acts, i: r.installed, h: r.hours || [] }));
      for (const r of got) { const l = (last[r.user_id] ||= { c: null, a: null }); if (r.last_chat && r.last_chat > (l.c || "")) l.c = r.last_chat; if (r.last_any && r.last_any > (l.a || "")) l.a = r.last_any; }
    } catch { return empty; }                                                  // migration 076 hasn't been run yet
    const [profiles, staff, locks, subs, badges, failed, signins] = await Promise.all([
      all<{ id: string; role: string; trainer_id: string | null; display_name: string | null }>((a, b) => sb.from("profiles").select("id, role, trainer_id, display_name").order("id").range(a, b)),
      all<{ user_id: string | null; name: string | null; email: string }>((a, b) => sb.from("staff_access").select("user_id, name, email").order("email").range(a, b)).catch(() => []),
      all<{ user_id: string; until: string | null }>((a, b) => sb.from("login_locks").select("user_id, until").order("user_id").range(a, b)).catch(() => []),
      all<{ user_id: string }>((a, b) => sb.from("push_subscriptions").select("user_id").order("endpoint").range(a, b)).catch(() => []),
      all<{ trainer_id: string; earned_at: string; seen_at: string | null }>((a, b) => sb.from("trainer_badges").select("trainer_id, earned_at, seen_at").order("earned_at").range(a, b)).catch(() => []),
      all<{ at: string; user_id: string | null; who: string | null; role: string | null; action: string; detail: string | null; error: string | null; ok: boolean | null }>((a, b) => sb.from("audit_log").select("at, user_id, who, role, action, detail, error, ok").eq("ok", false).gte("at", fromTs).order("at").range(a, b)).catch(() => []),
      all<{ at: string; user_id: string | null; who: string | null; role: string | null; action: string; detail: string | null; error: string | null; ok: boolean | null }>((a, b) => sb.from("audit_log").select("at, user_id, who, role, action, detail, error, ok").in("action", SIGNIN_ACTIONS).gte("at", fromTs).order("at").range(a, b)).catch(() => [])
    ]);
    const staffName = new Map(staff.filter((s) => s.user_id).map((s) => [s.user_id!, clean(s.name) || s.email.split("@")[0]]));
    const seen = new Set<string>(), log: SUse["log"] = [];
    for (const l of [...failed, ...signins]) {
      const k = `${l.at}|${l.user_id}|${l.action}`; if (seen.has(k)) continue; seen.add(k);          // a failed sign-in is in both lists
      log.push({ d: dayET(l.at), u: l.user_id, who: clean(l.who).replace(/\s*\(.*\)$/, "") || "Someone", role: l.role || "", action: l.action, detail: clean(l.detail).slice(0, 200), error: clean(l.error).slice(0, 160), ok: l.ok });
    }
    const use = packUse({
      ready: true, days, last,
      people: profiles.map((p) => ({ u: p.id, role: p.role, t: p.trainer_id, name: clean(p.display_name) || staffName.get(p.id) || "" })),
      locked: locks.filter((l) => lockActive(l)).map((l) => l.user_id), push: [...new Set(subs.map((s) => s.user_id))],
      badges: badges.map((b) => ({ t: b.trainer_id, e: dayET(b.earned_at), seen: !!b.seen_at })), log
    }, from);
    return { ...use, points: days.length + profiles.length + subs.length + badges.length + failed.length + signins.length };
  } catch { return empty; }
}
