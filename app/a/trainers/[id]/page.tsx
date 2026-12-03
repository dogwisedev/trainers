import { StartedOn } from "@/components/BadgeControls";
import Link from "next/link";
import { pickedUp } from "@/lib/moveRules";
import { isDemo, serviceClient } from "@/lib/supabase";
import { notFound } from "next/navigation";
import { CalendarPlus, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { getTrainer, listBookings, listTimeOff, requireRole } from "@/lib/data";
import { soonestOpening, utilisation, weekUsage } from "@/lib/capacity";
import { addDays, range, short, todayIso, weekStart, weeksFrom } from "@/lib/dates";
import { clearFlag, decideProbationAction, deleteTrainerAction, inviteTrainer, setTrainerActive } from "@/app/actions";
import { probationHeld, probationTrainings } from "@/lib/payrollData";
import { KennelLegend, KennelStrip } from "@/components/KennelStrip";
import { ActionButton, DeleteTimeOff, TimeOffForm, TrainerForm } from "@/components/forms";
import { Avatar, Pill, Section } from "@/components/ui";
import { PayRatesForm } from "@/components/PayRatesForm";
import { getRates } from "@/lib/payrollData";
import { bookingHistory } from "@/lib/history";
import { CONFIRM_FROM } from "@/lib/moveRules";
import { BookingHistory } from "@/components/BookingHistory";

export default async function TrainerDetail({ params, searchParams }: { params: { id: string }; searchParams: { saved?: string; emailed?: string } }) {
  await requireRole("admin", "trainers");
  const t = await getTrainer(params.id);
  if (!t) notFound();
  const today = todayIso();
  const [bookings, off, rates] = await Promise.all([listBookings({ trainerId: t.id, from: addDays(today, -30) }), listTimeOff({ trainerId: t.id, from: addDays(today, -7) }), getRates(t.id)]);
  const use = weekUsage(t, bookings, off, weeksFrom(today, 16));
  const o2 = soonestOpening(use, 2), o3 = soonestOpening(use, 3);
  const when = (o: string | null) => (!o ? "None in 16 weeks" : o === weekStart(today) ? "Now" : short(o));
  // Still with the trainer: not finished by date, or past the end date with the drop-off not confirmed (an extension
  // HubSpot hasn't passed on yet, or a drop-off nobody tapped)
  const notHome = (b: (typeof bookings)[number]) => b.end_date < today && b.start_date >= CONFIRM_FROM && !(b as { dropped_off_at?: string | null }).dropped_off_at;
  const upcoming = bookings.filter((b) => b.status !== "cancelled" && (b.end_date >= today || notHome(b)));
  const id = t.id;
  const finished = await bookingHistory({ tab: "finished", trainerId: id, limit: 8 });
  const probRow = isDemo() ? null : (await serviceClient().from("trainers").select("probation, probation_decided_by, probation_release_run, probation_release_amount").eq("id", id).maybeSingle()).data as { probation: string; probation_decided_by: string | null; probation_release_run: string | null; probation_release_amount: number | null } | null;
  const prob = probRow && probRow.probation !== "none" ? { probation: probRow.probation, by: probRow.probation_decided_by, releaseRun: probRow.probation_release_run, releaseAmount: probRow.probation_release_amount, done: await probationTrainings(id), held: await probationHeld(id) } : null;

  return (
    <>
      {searchParams.saved === "booking" && (
        <p className={`mb-4 rounded-xl px-3 py-2 text-body ${searchParams.emailed === "failed" ? "bg-heart-wash text-heart" : "bg-mint-wash text-fern"}`}>
          Booking saved.{searchParams.emailed === "1" ? " The trainer has been emailed with a calendar invite." : searchParams.emailed === "off" ? " Email isn't set up yet, so the trainer wasn't emailed." : searchParams.emailed === "failed" ? " The email to the trainer failed: check their email address." : ""}
        </p>
      )}
      <div className="flex items-start gap-4">
        <Avatar name={t.name} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="text-h1 font-extrabold leading-tight">{t.name}</h1>
          <p className="mt-0.5 inline-flex items-center gap-1 text-ink-soft"><MapPin size={15} />{[t.city, t.state].filter(Boolean).join(", ") || "No location"}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">{t.active ? <Pill>Active</Pill> : <Pill tone="heart">Inactive</Pill>}{t.poc && <Pill tone="line">Contact: {t.poc}</Pill>}</div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {t.phone && <a href={`tel:${t.phone}`} className="btn-ghost"><Phone size={17} />Call</a>}
        {t.email && <a href={`mailto:${t.email}`} className="btn-ghost"><Mail size={17} />Email</a>}
        <Link prefetch={false} href={`/a/messages/${id}`} className="btn-ghost"><MessageCircle size={17} />Message</Link>
      </div>

      <div className="mt-5 rounded-[26px] bg-mint p-4 md:p-6">
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          <div><p className="text-h2 font-extrabold">{t.capacity}</p><p className="text-caption text-ink-soft">dogs at once</p></div>
          <div><p className="text-h2 font-extrabold">{when(o3)}</p><p className="text-caption text-ink-soft">3-week opening</p></div>
          <div><p className="text-h2 font-extrabold">{Math.round(utilisation(use.slice(0, 8)) * 100)}%</p><p className="text-caption text-ink-soft">full, next 8 wks</p></div>
        </div>
        <div className="rounded-[20px] bg-white/70 p-4"><KennelStrip use={use} /><KennelLegend /></div>
        <p className="mt-3 text-small text-ink-soft">2-week opening: {when(o2)}. Range: {t.range_text || `${t.range_miles} mi`} (matching uses {t.range_miles} mi).</p>
      </div>

      {t.data_flags?.length > 0 && (
        <Section title="Check these details">
          <ul className="space-y-2">
            {t.data_flags.map((f) => (
              <li key={f} className="flex items-center justify-between gap-3 rounded-xl bg-biscuit-wash px-3.5 py-2.5 text-body">
                <span>{f}</span><ActionButton className="btn-ghost h-9 min-h-0 px-3 text-small" action={clearFlag.bind(null, id, f)}>Checked</ActionButton>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {prob && prob.probation !== "none" && (
        <section id="probation" className={`panel mt-6 scroll-mt-20 p-4 ${prob.probation === "on" && prob.done >= 4 ? "border-biscuit" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lead font-extrabold">Probation</h2>
            <Pill tone={prob.probation === "approved" ? "mint" : prob.probation === "declined" ? "heart" : "biscuit"}>{prob.probation === "approved" ? "Approved" : prob.probation === "declined" ? "Declined" : "On probation"}</Pill>
          </div>
          <p className="mt-1 text-body text-ink-soft">{prob.done} training{prob.done === 1 ? "" : "s"} finished. {prob.probation === "approved" ? `Approved by ${prob.by || "admin"}. Held pay ($${Number(prob.releaseAmount || 0).toFixed(2)}) is paid in the pay run of ${prob.releaseRun}.` : `Program pay is at 75%; $${prob.held.toFixed(2)} held so far (from approved payslips).`}</p>
          {prob.probation !== "approved" && (
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton className="btn-ink" confirm={`Approve ${t.name}'s probation? The $${prob.held.toFixed(2)} held so far is paid in the next pay run, and their pay is 100% from now on.`} action={decideProbationAction.bind(null, t.id, true)}>Approve probation</ActionButton>
              {prob.probation === "on" && <ActionButton className="btn-ghost" confirm={`Decline ${t.name}'s probation? Their 25% stays held, and you can approve later.`} action={decideProbationAction.bind(null, t.id, false)}>Decline</ActionButton>}
            </div>
          )}
        </section>
      )}

      {!isDemo() && <StartedOn trainerId={t.id} value={(t as { started_on?: string | null }).started_on || null} />}
      <Section title="Dogs" action={<Link prefetch={false} href={`/a/bookings/new?trainer=${id}`} className="btn-mint h-10 min-h-0 px-3 text-body"><CalendarPlus size={16} />Book a dog</Link>}>
        {upcoming.length ? (
          <ul className="panel divide-y divide-line">
            {upcoming.map((b) => (
              <li key={b.id}>
                <Link prefetch={false} href={`/a/dogs/${b.id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-mint-wash">
                  <div><p className="font-semibold">{b.dog_name || "Dog"} <span className="font-normal text-ink-soft">with {b.client_name}</span></p><p className="text-body text-ink-soft">{range(b.start_date, b.end_date)}, {b.program || `${b.weeks}-week`}{b.extra_days ? ` + ${b.extra_days} day${b.extra_days > 1 ? "s" : ""}` : ""}{b.rehab ? ", rehab" : ""}</p></div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!b.notified_at && <Pill tone="heart">Trainer not emailed</Pill>}
                    {notHome(b) && <Pill tone="heart">Past its end date: drop-off not confirmed</Pill>}
                    {(() => { const p = pickedUp(b as Parameters<typeof pickedUp>[0]); const late = !p && b.start_date < today; return <Pill tone={late ? "heart" : p ? "biscuit" : b.status === "pending" ? "line" : "mint"}>{late ? "Pickup not confirmed" : p ? "In care" : b.status === "pending" ? "Pending" : "Upcoming"}</Pill>; })()}
                    <span className="btn-ghost h-9 min-h-0 px-3 text-small">Open</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-body text-ink-soft">No dogs booked.</p>}
      </Section>

      <Section title="Finished" action={finished.rows.length ? <Link prefetch={false} href={`/a/dogs?f=finished&t=${id}`} className="btn-ghost h-10 min-h-0 px-3 text-body">See all</Link> : undefined}>
        {finished.rows.length ? <BookingHistory rows={finished.rows} role="admin" showTrainer={false} /> : <p className="text-body text-ink-soft">No finished trainings yet.</p>}
      </Section>

      <Section title="Time off">
        {off.length > 0 && (
          <ul className="panel mb-3 divide-y divide-line">
            {off.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
                <div><p className="font-semibold">{range(o.start_date, o.end_date)}</p><p className="text-small text-ink-soft">{o.reason}{o.slots_blocked ? `, ${o.slots_blocked} kennel${o.slots_blocked > 1 ? "s" : ""}` : ", whole calendar"}{o.note ? `. ${o.note}` : ""}</p></div>
                <DeleteTimeOff id={o.id} />
              </li>
            ))}
          </ul>
        )}
        <details className="panel p-4"><summary className="cursor-pointer font-semibold">Block dates for {t.name.split(" ")[0]}</summary><div className="mt-4"><TimeOffForm trainerId={id} capacity={t.capacity} /></div></details>
      </Section>


      <Section title="Pay rates (admins only)"><div className="panel p-4 md:p-5"><PayRatesForm trainerId={id} rates={rates} /></div></Section>

      <Section title="Profile"><TrainerForm t={t} admin /></Section>

      <Section title="Login and status">
        <div className="panel flex flex-wrap gap-3 p-4">
          <ActionButton className="btn-ink" action={inviteTrainer.bind(null, id)}>Send login to {t.email || "trainer"}</ActionButton>
          {t.active
            ? <ActionButton className="btn-danger" confirm={`Mark ${t.name} inactive? They disappear from matching and can't sign in to new bookings. History is kept.`} action={setTrainerActive.bind(null, id, false)}>Mark inactive</ActionButton>
            : <ActionButton className="btn-mint" action={setTrainerActive.bind(null, id, true)}>Make active again</ActionButton>}
          <ActionButton className="btn-ghost" confirm={`Delete ${t.name}'s record for good? Only for a duplicate made by mistake: it only works if nothing is attached to it (no bookings, forms, chats, trips, payslips, messages or login).`} action={deleteTrainerAction.bind(null, id)}>Delete this record</ActionButton>
        </div>
      </Section>
    </>
  );
}
