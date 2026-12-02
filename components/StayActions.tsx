"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { extendStayAction, removeMistakeAction } from "@/app/stay-actions";
import { Charge, daysLabel } from "@/lib/extensions";

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export type PayWays = { client: string; canLink: boolean; whyNoLink: string; emailTo: string };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const amount = (s: string) => { const n = Number(s.replace(/[$,\s]/g, "")); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };

/** What the client pays for the extra days, and how: a payment link, already paid, or no charge. Shared by the Extend
 *  pop-up and "Set price" on an extension that was typed into HubSpot. */
export function PayFields({ days, ways, price, setPrice, charge, setCharge, paidOn, setPaidOn, today }: { days: number; ways: PayWays; price: string; setPrice: (v: string) => void;
  charge: Charge; setCharge: (c: Charge) => void; paidOn: string; setPaidOn: (v: string) => void; today: string }) {
  const n = amount(price), opt = "flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border bg-white px-3.5 py-3 text-body";
  const on = (c: Charge) => `${opt} ${charge === c ? "border-lav ring-4 ring-lav/15" : "border-line"}`;
  return (
    <>
      {charge !== "free" && (
        <label className="mt-3 block"><span className="label">Price to the client{days ? ` for ${days} more day${days === 1 ? "" : "s"}` : ""}</span>
          <span className="relative block"><span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-input text-ink-soft">$</span>
            <input type="text" inputMode="decimal" className="field pl-8" placeholder="0" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={price !== "" && !(n > 0)} /></span></label>
      )}
      <fieldset className="mt-3 space-y-2">
        <legend className="label">Payment</legend>
        <label className={`${on("link")} ${ways.canLink ? "" : "cursor-not-allowed opacity-60"}`}>
          <input type="radio" name="ext-pay" className="mt-0.5 h-5 w-5 shrink-0" checked={charge === "link"} disabled={!ways.canLink} onChange={() => setCharge("link")} />
          <span><b>Send {ways.client} a payment link</b>{n > 0 ? ` for ${usd(n)}` : ""}{ways.canLink ? (ways.emailTo ? `, by email to ${ways.emailTo}` : ": there's no client email, so you'll copy the link and send it") : `: ${ways.whyNoLink}`}</span>
        </label>
        <label className={on("paid")}>
          <input type="radio" name="ext-pay" className="mt-0.5 h-5 w-5 shrink-0" checked={charge === "paid"} onChange={() => setCharge("paid")} />
          <span className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-2"><span><b>Already paid</b>{charge === "paid" ? " on" : ""}</span>
            {charge === "paid" && <input type="date" aria-label="Day it was paid" className="field-sm w-auto" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />}</span>
        </label>
        <label className={on("free")}>
          <input type="radio" name="ext-pay" className="mt-0.5 h-5 w-5 shrink-0" checked={charge === "free"} onChange={() => setCharge("free")} />
          <span><b>No charge</b> to the client</span>
        </label>
      </fieldset>
    </>
  );
}
/** Is the price filled in for the way chosen? */
export const payReady = (price: string, charge: Charge) => charge === "free" || amount(price) > 0;
export const payOf = (price: string, charge: Charge, paidOn: string) => ({ price: charge === "free" ? 0 : amount(price), charge, paidOn: charge === "paid" ? paidOn : null });

/** Dog page: Extend. A new drop-off date, what the client pays for the extra days and how, and whether the trainer is paid
 *  (pro bono: tracked, not paid). One press writes the date, Program extension, Extension cost and a note to HubSpot, makes
 *  the Stripe link for just the extension and emails it. */
export function ExtendStay({ bookingId, dog, trainer, end, maxEnd, ways, today }: { bookingId: string; dog: string; trainer: string; end: string; maxEnd: string; ways: PayWays; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [to, setTo] = useState(""), [free, setFree] = useState(false);
  const [price, setPrice] = useState(""), [charge, setCharge] = useState<Charge>(ways.canLink ? "link" : "paid"), [paidOn, setPaidOn] = useState(today);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const first = trainer.split(" ")[0], added = to && to > end ? between(end, to) : 0, n = amount(price);
  if (!open) return (
    <span className="inline-flex flex-col">
      <button type="button" className="btn-ghost" onClick={() => { setOpen(true); setMsg(null); }}>Extend</button>
      {msg && <span className={`mt-1 max-w-2xl text-caption ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</span>}
    </span>
  );
  const quick = [[3, "+3 days"], [7, "+1 week"], [14, "+2 weeks"]] as const;
  const will = [
    `Move drop-off to ${to ? day(to) : "the new date"} in HubSpot and on ${first}'s calendar`,
    charge === "free" ? `Add "${daysLabel(added || 7)} ext${free ? " (pro bono)" : " (no charge)"}" to Program extension` : `Add "${daysLabel(added || 7)} ext" to Program extension and ${n > 0 ? usd(n) : "the price"} to Extension cost`,
    charge === "link" ? `Make a ${n > 0 ? usd(n) : ""} Stripe link${ways.emailTo ? ` and email it to ${ways.client}` : " for you to send"}` : charge === "paid" ? `Add ${n > 0 ? usd(n) : "the payment"} to Amount Paid` : "",
    "Leave a note on the deal with your name"
  ].filter(Boolean);
  return (
    <div className="w-full rounded-2xl border border-line bg-paper p-4">
      <p className="text-lead font-bold">Extend {dog}&apos;s stay</p>
      <p className="mt-1 text-body text-ink-soft">Drop-off is {day(end)} now. The kennel stays taken until the new date.</p>
      <label className="mt-3 block"><span className="label">New drop-off date</span>
        <input type="date" className="field" value={to} min={plus(end, 1)} max={maxEnd} onChange={(e) => setTo(e.target.value)} /></label>
      <div className="mt-2 flex flex-wrap gap-2">
        {quick.filter(([d]) => plus(end, d) <= maxEnd).map(([d, label]) => <button key={d} type="button" onClick={() => setTo(plus(end, d))} className={`rounded-full border px-3 py-1.5 text-small font-bold ${to === plus(end, d) ? "border-ink bg-ink text-white" : "border-line bg-white text-ink"}`}>{label}</button>)}
      </div>
      <PayFields days={added} ways={ways} price={price} setPrice={setPrice} charge={charge} setCharge={setCharge} paidOn={paidOn} setPaidOn={setPaidOn} today={today} />
      <label className="mt-3 flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-body">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={free} onChange={(e) => setFree(e.target.checked)} />
        <span><b>Pro bono</b>: {first} is keeping {dog} for free. The extra days are tracked but not on {first}&apos;s payslip.</span>
      </label>
      {added > 0 && (
        <div className="mt-3 rounded-xl border border-dashed border-lav bg-white px-3.5 py-3 text-small">
          <p className="font-bold">{added} more day{added === 1 ? "" : "s"}. Pressing Extend will:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">{will.map((w) => <li key={w}>{w}</li>)}<li>{free ? `Keep the extra days off ${first}'s payslip` : `Pay ${first} the extra days at the usual day rate`}</li></ul>
        </div>
      )}
      {msg && !msg.ok && <p role="alert" className="mt-2 text-small font-semibold text-heart">{msg.text}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-ink" disabled={pending || !added || !payReady(price, charge)} onClick={() => start(async () => { const r = await extendStayAction(bookingId, to, free, payOf(price, charge, paidOn)); setMsg({ ok: r.ok, text: r.message }); if (r.ok) { setOpen(false); setTo(""); setFree(false); setPrice(""); router.refresh(); } })}>{pending ? "Extending…" : charge === "link" && ways.emailTo ? "Extend and send link" : "Extend"}</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)}>Leave it</button>
      </div>
    </div>
  );
}

/** Dog page, before pickup: take away a booking that was made by mistake. Quiet: no HubSpot change, no alert, no client email. */
export function RemoveMistake({ bookingId, dog, trainer, after }: { bookingId: string; dog: string; trainer: string; after: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [tell, setTell] = useState(true), [why, setWhy] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const first = trainer.split(" ")[0];
  if (!open) return <button type="button" className="font-semibold text-ink-soft underline" onClick={() => setOpen(true)}>Booked by mistake? Remove it</button>;
  return (
    <div className="w-full rounded-2xl border border-line bg-paper p-4">
      <p className="text-lead font-bold">Remove {dog}&apos;s booking with {trainer}?</p>
      <p className="mt-1 text-body text-ink-soft">For a booking that should never have been made (the wrong trainer, booked twice). The booking and its empty forms are deleted. Nothing goes to HubSpot, the client or Sean, and if the deal is also booked with another trainer, the chat moves to them. It&apos;s kept in the activity log.</p>
      <label className="mt-3 flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-body">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={tell} onChange={(e) => setTell(e.target.checked)} />
        <span>Take it off {first}&apos;s calendar (emails {first} a cancellation)</span>
      </label>
      <label className="mt-3 block"><span className="label">What was the mistake?</span>
        <input className="field" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Booked again on Jarret instead of using Change trainer" /></label>
      {msg && <p role="alert" className="mt-2 text-small font-semibold text-heart">{msg}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-danger" disabled={pending || why.trim().length < 5} onClick={() => start(async () => { const r = await removeMistakeAction(bookingId, tell, why); if (r.ok) { router.push(after); router.refresh(); } else setMsg(r.message); })}>{pending ? "Removing…" : "Remove the booking"}</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)}>Keep it</button>
      </div>
    </div>
  );
}
