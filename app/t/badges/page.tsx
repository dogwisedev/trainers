import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireRole } from "@/lib/data";
import { isDemo } from "@/lib/supabase";
import { badgeState } from "@/lib/badgeData";
import { TIERS, levelLabel } from "@/lib/badges";
import { Bar, Emblem, Pips, tierName } from "@/components/BadgeBits";
import { BadgePrefs } from "@/components/BadgeControls";
import { Empty } from "@/components/ui";

export const dynamic = "force-dynamic";
// A trainer's badges: the ones earned, the closest ones, the hidden ones as "?", then every badge and what each level
// takes, how it all works, and the two switches to turn it down or off. Only they see this.
export default async function TrainerBadges() {
  const v = await requireRole("trainer");
  const s = v.trainerId && !isDemo() ? await badgeState(v.trainerId) : null;
  const back = <Link prefetch={false} href="/t" className="grid h-10 w-10 place-items-center rounded-full hover:bg-mint-wash" aria-label="Back to Today"><ChevronLeft /></Link>;
  if (!s) return <><div className="mb-4 flex items-center gap-3">{back}<h1 className="text-h2 font-extrabold">Badges</h1></div><Empty title="Badges aren't switched on yet.">They&apos;ll appear here once the team turns them on.</Empty></>;
  const shown = s.badges.filter((b) => !b.def.hidden), eggs = s.badges.filter((b) => b.def.hidden);
  const mine = shown.filter((b) => b.level > 0).sort((a, b) => b.level - a.level), found = eggs.filter((b) => b.level > 0);
  const close = shown.filter((b) => b.def.id !== "years" && b.next != null && b.count > 0).sort((a, b) => b.pct - a.pct).slice(0, 4);
  const groups = [...new Set(shown.map((b) => b.def.group))];
  return (
    <>
      <div className="mb-4 flex items-center gap-3">{back}
        <div><h1 className="text-h2 font-extrabold leading-tight">Badges</h1><p className="text-body text-ink-soft">{mine.length} earned · {shown.length - mine.length} to go · some you&apos;ll have to find</p></div>
      </div>
      <h2 className="mb-2 text-lead font-extrabold">Yours</h2>
      {mine.length ? (
        <ul className="grid grid-cols-3 gap-2 md:grid-cols-5">
          {mine.map((b) => (
            <li key={b.def.id} className="panel flex min-h-[168px] flex-col items-center gap-1 rounded-2xl p-2.5 text-center">
              <Emblem def={b.def} level={b.level} size={58} />
              <span className="text-caption font-extrabold leading-tight">{b.def.name}</span>
              <span className="mt-auto flex flex-col items-center gap-1 text-micro font-semibold text-ink-soft">{tierName(b.def, b.level)}{b.def.levels.length > 1 && <Pips level={b.level} />}</span>
            </li>
          ))}
        </ul>
      ) : <p className="panel p-4 text-body text-ink-soft">Nothing yet, and that&apos;s fine: everyone starts from the day badges were switched on ({new Date(`${s.from}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" })}). Bronze comes quickly.</p>}

      {close.length > 0 && <>
        <h2 className="mb-2 mt-6 text-lead font-extrabold">Closest to earning</h2>
        <ul className="space-y-2">
          {close.map((b) => (
            <li key={b.def.id} className="panel flex min-h-[76px] items-center gap-3 rounded-2xl p-3">
              <Emblem def={b.def} level={b.level} size={50} />
              <span className="min-w-0 flex-1"><span className="block font-extrabold leading-tight">{b.def.name}</span>
                <span className="block text-caption text-ink-soft">{b.def.origin}{b.def.levels.length > 1 ? ` · ${TIERS[b.level].name} at ${levelLabel(b.def, b.next!)}` : ""}</span>
                <span className="mt-1.5 block"><Bar pct={b.pct} color={TIERS[Math.min(b.level, 3)].color} /></span></span>
              <span className="whitespace-nowrap text-small font-extrabold">{levelLabel(b.def, b.count)} / {levelLabel(b.def, b.next!)}</span>
            </li>
          ))}
        </ul>
      </>}

      <h2 className="mb-2 mt-6 text-lead font-extrabold">Hidden <span className="text-small font-normal text-ink-soft">{found.length} found. Nobody will tell you how.</span></h2>
      <ul className="grid grid-cols-4 gap-2 md:grid-cols-6">
        {found.map((b) => <li key={b.def.id} className="panel flex min-h-[104px] flex-col items-center justify-center gap-1 rounded-2xl p-1.5 text-center"><Emblem def={b.def} level={1} size={44} /><span className="text-micro font-extrabold leading-tight">{b.def.name}</span><span className="text-micro text-ink-soft">{b.def.origin}</span></li>)}
        {eggs.filter((b) => b.level === 0).map((b) => <li key={b.def.id} className="grid min-h-[104px] place-items-center rounded-2xl border border-dashed border-line bg-white"><Emblem def={b.def} level={0} size={48} hidden /></li>)}
      </ul>

      <details className="panel mt-6 p-4">
        <summary className="cursor-pointer text-lead font-extrabold">Every badge, and what it takes</summary>
        <p className="mt-1 text-small text-ink-soft">Each level asks for several times more than the one before. Bronze comes in the first weeks; Platinum takes about a year of doing it right.</p>
        {groups.map((g) => (
          <div key={g} className="mt-4">
            <h3 className="mb-1 font-extrabold">{g}</h3>
            <ul className="divide-y divide-line">
              {shown.filter((b) => b.def.group === g).map((b) => (
                <li key={b.def.id} className="flex items-start gap-3 py-3">
                  <Emblem def={b.def} level={b.level} size={48} />
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold leading-tight">{b.def.name}</p>
                    <p className="text-caption font-semibold text-lav-deep">{b.def.origin}</p>
                    <p className="text-small text-ink-soft">{b.def.what}</p>
                    {b.def.levels.length > 1 && <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-caption font-semibold text-ink-soft">{b.def.levels.map((n, i) => <span key={i} className={`flex items-center gap-1 ${i < b.level ? "text-ink" : ""}`}><span className="h-2 w-2 rounded-full" style={{ background: TIERS[i].color }} />{TIERS[i].name} {levelLabel(b.def, n)}</span>)}</p>}
                    <p className="mt-0.5 text-caption text-ink-soft">So far: {levelLabel(b.def, b.count)}{b.def.unit ? ` ${b.def.unit}` : ""}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </details>

      <details className="panel mt-3 p-4">
        <summary className="cursor-pointer text-lead font-extrabold">How streaks and badges work</summary>
        <ul className="mt-3 space-y-3 text-body">
          <li><b>A streak is one dog, updated every day.</b> <span className="text-ink-soft">Any update in the dog&apos;s chat counts, a message included. Each dog keeps its own count.</span></li>
          <li><b>Miss a day and you get one save.</b> <span className="text-ink-soft">One per dog each week. A photo or video the next day, with a line about the day you missed, and the count carries on.</span></li>
          <li><b>No dogs, no pressure.</b> <span className="text-ink-soft">Between programs your streak waits for you. It never breaks because your kennels are empty.</span></li>
          <li><b>Photos and videos earn badges.</b> <span className="text-ink-soft">A message keeps a streak alive. Badges count days, so one good photo does as much as ten.</span></li>
          <li><b>Four levels, each harder than the last.</b> <span className="text-ink-soft">Bronze comes quickly. Platinum is meant to be rare.</span></li>
          <li><b>Nothing is ever taken away.</b> <span className="text-ink-soft">A badge you earn stays. There&apos;s no ranking and nobody else sees yours.</span></li>
          <li><b>Everyone starts level.</b> <span className="text-ink-soft">Badges count from the day they were switched on. The one exception is your time with Dogwise.</span></li>
        </ul>
      </details>

      <h2 className="mb-2 mt-6 text-lead font-extrabold">Not for you?</h2>
      <BadgePrefs hidden={s.hidden} newsOff={s.newsOff} />
      <p className="mt-3 pb-4 text-small text-ink-soft">Only you can see these. A badge you&apos;ve earned is yours for good.</p>
    </>
  );
}
