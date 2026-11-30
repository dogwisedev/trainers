import Link from "next/link";
import type { BadgeState } from "@/lib/badgeData";
import { TIERS, levelLabel } from "@/lib/badges";
import { Bar, Emblem, Flame, tierName } from "@/components/BadgeBits";
import { BadgeSeen } from "@/components/BadgeControls";

// Today, for trainers: how they're doing, in one card. A flame per dog, the last seven days, the next badge in reach and
// (when there are some) a client's kind words. Never a red bar: a missed day is a save waiting to be used.
const TIPS = [
  "Owners mostly ask \"how is he?\" on days with no photo. One picture before dinner usually means a quiet evening.",
  "It doesn't have to be a training clip. A photo of the dog asleep counts, and owners love those.",
  "Most \"just checking in\" messages are really \"is he okay?\" A quick yes with a photo does it.",
  "First days are when owners worry most. One picture of the dog settled in is worth ten later.",
  "If you spot something on a dog, say it before the owner sees it. A line with the photo saves a worried message.",
  "Owners check their phones around dinner. An update before then lands at the right time.",
  "Two lines about what you worked on today tells an owner more than a long message at the end of the week."
];
const DAY = ["S", "M", "T", "W", "T", "F", "S"];

export function StreakCard({ s }: { s: BadgeState }) {
  if (s.hidden) return null;
  const { streak } = s;
  const fresh = s.newsOff ? null : [...s.fresh].sort((a, b) => b.level - a.level)[0];
  const hold = streak.dogs.filter((d) => d.state === "hold"), pending = streak.dogs.filter((d) => d.state === "pending" || d.state === "start");
  const nextUp = s.badges.filter((b) => !b.def.hidden && b.def.id !== "years" && b.next != null && b.count > 0).sort((a, b) => b.pct - a.pct)[0];
  const head = hold.length ? "Yesterday got away from you" : streak.current > 0 ? `${streak.current} day${streak.current === 1 ? "" : "s"} on a roll` : streak.dogs.length ? "Day 1 starts with one update" : "No dogs with you right now";
  const sub = hold.length ? `It happens. ${hold.map((d) => `${d.dogs}'s ${d.count} day${d.count === 1 ? " is" : "s are"}`).join(" and ")} still yours to keep.`
    : streak.dogs.length ? (pending.length ? `${pending.map((d) => d.dogs).join(" and ")} still to go today. Any time before 8 pm keeps it going.` : "Every dog updated today.") : "Your streak waits for you. It never breaks because your kennels are empty.";
  const tip = TIPS[Math.floor(Date.parse(`${s.today}T00:00:00Z`) / 86400000) % TIPS.length];
  return (
    <div className="mb-4 space-y-3" data-tour="streak">
      {fresh && (
        <section className="rounded-[22px] bg-ink p-5 text-center text-white">
          <p className="text-caption font-extrabold tracking-wide text-white/75">{fresh.def.hidden ? "YOU FOUND ONE" : fresh.level > 1 ? "NEW LEVEL" : "NEW BADGE"}</p>
          <div className="mx-auto mt-2 w-fit rounded-[24px] bg-[#fff] p-2"><Emblem def={fresh.def} level={fresh.level} size={96} /></div>
          <h2 className="mt-2 text-h3 font-extrabold leading-tight">{fresh.def.name}</h2>
          <p className="text-small text-white/75">{[tierName(fresh.def, fresh.level), fresh.def.origin].filter(Boolean).join(" · ")}</p>
          <p className="mx-auto mt-1 max-w-xs text-body">{fresh.def.what}.</p>
          {s.fresh.length > 1 && <p className="mt-1 text-small text-white/75">And {s.fresh.length - 1} more on your Badges page.</p>}
          <div className="mt-3 flex gap-2"><Link prefetch={false} href="/t/badges" className="btn min-h-[44px] flex-1 bg-[#fff] text-[#281870]">See my badges</Link><BadgeSeen /></div>
        </section>
      )}
      <section className={`panel p-4 ${hold.length ? "border-2 border-lav" : ""}`}>
        <div className="flex items-center gap-3">
          <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${hold.length ? "bg-paper text-lav-deep" : "bg-heart-wash text-heart"}`}><Flame size={28} /></span>
          <div className="min-w-0 flex-1"><p className="text-h3 font-extrabold leading-tight">{head}</p><p className="text-small text-ink-soft">{sub}</p></div>
          <Link prefetch={false} href="/t/badges" className="flex min-h-[44px] shrink-0 items-center text-small font-extrabold underline">Badges</Link>
        </div>
        {hold.length > 0 && <p className="mt-3 text-body">Post a proper update today, a photo or video and a line about yesterday too, and we&apos;ll call it even. One save per dog each week.</p>}
        <div className="mt-3 flex justify-between" aria-label="The last seven days">
          {streak.week.map((d) => (
            <span key={d.day} className="flex flex-col items-center gap-1 text-micro font-semibold text-ink-faint">
              <span className={`grid h-[30px] w-[30px] place-items-center rounded-full ${d.state === "yes" ? "bg-ink text-white" : d.state === "saved" ? "bg-lav text-[#1B0F52]" : d.state === "open" ? "border-2 border-dashed border-lav-deep" : "bg-paper"}`}>
                {d.state === "yes" ? <Flame size={15} /> : d.state === "saved" ? <span className="text-[10px] font-extrabold">save</span> : null}
              </span>
              {DAY[new Date(`${d.day}T12:00:00Z`).getUTCDay()]}
            </span>
          ))}
        </div>
        {streak.dogs.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-line pt-2">
            {streak.dogs.map((d) => (
              <li key={d.chatId}>
                <Link prefetch={false} href={`/t/chats/${d.chatId}`} className="flex min-h-[44px] items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper text-small font-extrabold">{d.dogs.slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><b className="font-extrabold">{d.dogs}</b>
                    <span className={`block truncate text-small ${d.state === "done" ? "text-ink-soft" : "font-semibold text-warn"}`}>{d.state === "done" ? "Updated today" : d.state === "hold" ? "On hold: one proper update today saves it" : d.state === "start" ? "Day 1 starts with one update" : "Nothing yet today"}</span></span>
                  <span className={`flex items-center gap-1 text-lead font-extrabold ${d.count ? "text-heart" : "text-ink-faint"}`}><Flame size={17} />{d.count || "–"}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {nextUp && (
          <Link prefetch={false} href="/t/badges" className="mt-2 flex items-center gap-3 border-t border-line pt-3">
            <Emblem def={nextUp.def} level={nextUp.level} size={46} />
            <span className="min-w-0 flex-1"><span className="block text-caption font-extrabold text-ink-soft">NEXT UP{nextUp.def.levels.length > 1 ? ` · ${TIERS[nextUp.level].name.toUpperCase()}` : ""}</span><span className="block truncate font-extrabold">{nextUp.def.name}</span>
              <span className="mt-1 block"><Bar pct={nextUp.pct} color={TIERS[Math.min(nextUp.level, 3)].color} /></span>
              <span className="mt-0.5 block text-small text-ink-soft">{levelLabel(nextUp.def, nextUp.count)} of {levelLabel(nextUp.def, nextUp.next!)} {nextUp.def.unit}</span></span>
          </Link>
        )}
      </section>
      {s.praise && (
        <section className="rounded-[20px] bg-paper p-4">
          <p className="text-caption font-extrabold text-fern">THEY LIKE YOU</p>
          <p className="mt-1 text-lead font-semibold leading-snug">&ldquo;{s.praise.quote}&rdquo;</p>
          <p className="mt-1 text-small text-ink-soft">{s.praise.who}</p>
        </section>
      )}
      <p className="px-1 text-small text-ink-soft">{tip}</p>
    </div>
  );
}
