"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { badgesSeenAction, setBadgePrefsAction, setStartedOnAction } from "@/app/badge-actions";

/** "Nice": the new-badge card has been seen and goes away. */
export function BadgeSeen({ label = "Nice" }: { label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <button type="button" disabled={pending} onClick={() => start(async () => { await badgesSeenAction(); router.refresh(); })} className="btn min-h-[44px] flex-1 border border-white/40 text-white">{label}</button>;
}

/** The trainer's two switches: no "new badge" cards, or no streaks and badges at all. */
export function BadgePrefs({ hidden, newsOff }: { hidden: boolean; newsOff: boolean }) {
  const router = useRouter();
  const [h, setH] = useState(hidden), [n, setN] = useState(newsOff);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const save = (nh: boolean, nn: boolean) => { setH(nh); setN(nn); start(async () => { const r = await setBadgePrefsAction(nh, nn); setMsg(r.ok ? "" : r.message); router.refresh(); }); };
  const row = "flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-body";
  return (
    <div className="space-y-2">
      <label className={row}><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={n} disabled={pending || h} onChange={(e) => save(h, e.target.checked)} />
        <span><b>Don&apos;t tell me about new badges</b><span className="block text-small text-ink-soft">No card on Today when you earn one. They still land on your Badges page.</span></span></label>
      <label className={row}><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={h} disabled={pending} onChange={(e) => save(e.target.checked, n)} />
        <span><b>Hide streaks and badges</b><span className="block text-small text-ink-soft">Nothing on Today at all. Your updates count either way, and you can switch it back whenever you like.</span></span></label>
      {msg && <p role="alert" className="text-small font-semibold text-heart">{msg}</p>}
    </div>
  );
}

/** Admin, on a trainer's page: the day they started with Dogwise. */
export function StartedOn({ trainerId, value }: { trainerId: string; value: string | null }) {
  const router = useRouter();
  const [d, setD] = useState(value || "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="panel mt-6 p-4">
      <h2 className="text-lead font-extrabold">Started with Dogwise</h2>
      <p className="mt-0.5 text-small text-ink-soft">For their &quot;It&apos;s Been 84 Years&quot; badge: 3 months, 1, 2 and 4 years. Every other badge counts only from the day badges were switched on.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block"><span className="label">First day as a Dogwise trainer</span><input type="date" className="field-sm w-auto" value={d} onChange={(e) => { setD(e.target.value); setMsg(null); }} /></label>
        <button type="button" className="btn-ink h-10 min-h-0 px-4" disabled={pending || d === (value || "")} onClick={() => start(async () => { const r = await setStartedOnAction(trainerId, d); setMsg({ ok: r.ok, text: r.message }); if (r.ok) router.refresh(); })}>{pending ? "Saving…" : "Save"}</button>
      </div>
      {msg && <p role="status" className={`mt-2 text-small font-semibold ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</p>}
    </div>
  );
}
