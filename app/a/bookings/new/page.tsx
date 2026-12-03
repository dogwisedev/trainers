import { listBookings, listTimeOff, listTrainers, requireRole } from "@/lib/data";
import { soonestOpening, weekUsage } from "@/lib/capacity";
import { short, todayIso, weekStart, weeksFrom } from "@/lib/dates";
import { BookingForm, TrainerOption } from "@/components/forms";

export const maxDuration = 60; // booking saves, reads HubSpot, emails the trainer and makes the chat
export default async function NewBooking({ searchParams }: { searchParams: { trainer?: string; deal?: string; ok?: string; followup?: string; for?: string } }) {
  await requireRole("admin", "dogs");
  const today = todayIso();
  const [trainers, bookings, off] = await Promise.all([listTrainers(), listBookings({ from: today }), listTimeOff({ from: today })]);
  const weeks = weeksFrom(today, 16);
  const opts: TrainerOption[] = trainers.map((t) => {
    const use = weekUsage(t, bookings, off, weeks), o = soonestOpening(use, 3);
    return { id: t.id, name: t.name, place: [t.city, t.state].filter(Boolean).join(", "), free: use[0].free, opening3: o ? (o === weekStart(today) ? "now" : short(o)) : null };
  });
  return (
    <>
      <h1 className="text-h1 font-extrabold">Book a dog</h1>
      <p className="mb-5 mt-1 text-ink-soft">Start with the HubSpot deal. The trainer sees the booking straight away, and the client gets their chat link 7 days before training.</p>
      <div className="panel p-4 md:p-6"><BookingForm trainers={opts} defaultTrainer={searchParams.trainer} defaultDeal={searchParams.deal && /^\d+$/.test(searchParams.deal) ? searchParams.deal : undefined} defaultLaneOk={searchParams.ok} defaultFollowupOnly={searchParams.followup === "1"} forIncident={searchParams.for && /^[0-9a-f-]{36}$/i.test(searchParams.for) ? searchParams.for : undefined} /></div>
    </>
  );
}
