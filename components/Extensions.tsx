"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "lucide-react";
import { markExtensionPaidAction, sendExtensionLinkAction, settleExtensionAction } from "@/app/stay-actions";
import { Charge, Extension, extStatus } from "@/lib/extensions";
import { PayFields, PayWays, payOf, payReady } from "@/components/StayActions";

const usd = (n: number | null | undefined) => (n == null ? "-" : Number(n).toLocaleString("en-US", { style: "currency", currency: "USD" }));
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Dog page, under Payment: one line per extension. Period, price, paid, status and the payment link, with what's left to
 *  do on it: set the price (an extension typed into HubSpot), send the link again, or mark it paid. */
export function ExtensionLines({ rows, dog, trainer, ways, today, bookingEnd, live }: { rows: Extension[]; dog: string; trainer: string; ways: PayWays; today: string; bookingEnd: string; live: boolean }) {
  return <div className="space-y-2">{rows.map((x) => <Line key={x.id} x={x} dog={dog} trainer={trainer} ways={ways} today={today} bookingEnd={bookingEnd} live={live} />)}</div>;
}

function Line({ x, dog, trainer, ways, today, bookingEnd, live }: { x: Extension; dog: string; trainer: string; ways: PayWays; today: string; bookingEnd: string; live: boolean }) {
  const router = useRouter();
  const st = extStatus(x), first = trainer.split(" ")[0];
  const [mode, setMode] = useState<"" | "set" | "paid">(""), [copied, setCopied] = useState(false);
  const [price, setPrice] = useState(x.price != null && x.price > 0 ? String(x.price) : ""), [charge, setCharge] = useState<Charge>(ways.canLink ? "link" : "paid"), [paidOn, setPaidOn] = useState(today), [free, setFree] = useState(x.pro_bono);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (f: () => Promise<{ ok: boolean; message: string }>) => start(async () => { const r = await f(); setMsg({ ok: r.ok, text: r.message }); if (r.ok) { setMode(""); router.refresh(); } });
  const tone = st === "due" ? "border-amber/30 bg-amber-wash" : st === "needs_price" || st === "check" ? "border-heart/30 bg-heart-wash" : "border-line bg-paper";
  const pill = st === "due" ? ["bg-white text-amber", "Not paid yet"] : st === "paid" ? ["bg-ok-wash text-ok", `Paid${x.paid_on ? ` ${day(x.paid_on)}` : ""}`]
    : st === "free" ? ["bg-fern text-white", x.pro_bono ? "Pro bono" : "No charge"] : st === "check" ? ["bg-heart text-white", "Is it paid?"] : ["bg-heart text-white", "Needs a price"];
  const under = st === "due" ? (x.link_sent_at ? `Link emailed to ${x.link_sent_to || "the client"}, ${day(x.link_sent_at)}` : x.link_url ? "Link not emailed yet" : "The link couldn't be made")
    : st === "needs_price" || st === "check" ? "From HubSpot: nobody has said how it's paid" : "";
  return (
    <div className={`rounded-2xl border px-3.5 py-3 ${tone}`}>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-[1.5fr_.8fr_.8fr_1.4fr]">
        <div><dt className="text-small text-ink-soft">Period</dt><dd className="text-body font-semibold">{day(x.from_date)} to {day(x.to_date)} · {x.days} day{x.days === 1 ? "" : "s"}</dd></div>
        <div><dt className="text-small text-ink-soft">Price</dt><dd className="text-body font-semibold">{x.price == null ? "Not set" : usd(x.price)}</dd></div>
        <div><dt className="text-small text-ink-soft">Paid</dt><dd className="text-body font-semibold">{st === "free" ? "n/a" : st === "needs_price" || st === "check" ? "?" : usd(x.paid_amount)}</dd></div>
        <div><dt className="text-small text-ink-soft">Status</dt><dd><span className={`inline-block rounded-full px-2.5 py-0.5 text-caption font-bold ${pill[0]}`}>{pill[1]}</span>{under && <span className="mt-0.5 block text-caption text-ink-soft">{under}</span>}</dd></div>
      </dl>
      {(x.pro_bono || x.to_date > bookingEnd) && <p className="mt-1.5 text-caption font-semibold text-ink-soft">{x.pro_bono ? `Pro bono: not on ${first}'s payslip. ` : ""}{x.to_date > bookingEnd ? `The stay now ends ${day(bookingEnd)}, before this extension did: check what the client owes.` : ""}</p>}
      {st === "due" && x.link_url && (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-small"><span className="text-ink-soft">Payment link</span>
          <a href={x.link_url} target="_blank" rel="noopener" className="break-all font-semibold underline">{x.link_url.replace(/^https?:\/\//, "")}</a>
          <button type="button" className="btn-ghost h-8 min-h-0 px-2.5 text-caption" onClick={() => { navigator.clipboard?.writeText(x.link_url!).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); }}>{copied ? <><Check size={14} />Copied</> : <><Copy size={14} />Copy</>}</button></p>
      )}
      {live && mode === "" && (st === "due" || st === "needs_price" || st === "check") && (
        <div className="mt-2 flex flex-wrap gap-2">
          {(st === "needs_price" || st === "check") && <button type="button" className="btn-ink h-9 min-h-0 px-3.5 text-small" onClick={() => { setMode("set"); setMsg(null); }}>{st === "check" ? "Say how it's paid" : "Set price or pro bono"}</button>}
          {st === "due" && <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" disabled={pending} onClick={() => run(() => sendExtensionLinkAction(x.id))}>{pending ? "Sending…" : x.link_url ? (x.link_sent_at ? "Email the link again" : "Email the link") : "Make the link"}</button>}
          {st === "due" && <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" disabled={pending} onClick={() => { setMode("paid"); setMsg(null); }}>Paid another way</button>}
        </div>
      )}
      {mode === "set" && (
        <div className="mt-2 rounded-xl border border-line bg-paper p-3">
          <p className="text-body font-bold">{dog}&apos;s {x.days} extra day{x.days === 1 ? "" : "s"}</p>
          <PayFields days={x.days} ways={ways} price={price} setPrice={setPrice} charge={charge} setCharge={setCharge} paidOn={paidOn} setPaidOn={setPaidOn} today={today} />
          {!x.pro_bono && <label className="mt-3 flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border border-line bg-white px-3.5 py-3 text-body">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={free} onChange={(e) => setFree(e.target.checked)} />
            <span><b>Pro bono</b>: {first} is keeping {dog} for free. These days come off {first}&apos;s payslip.</span>
          </label>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-ink" disabled={pending || !payReady(price, charge)} onClick={() => run(() => settleExtensionAction(x.id, payOf(price, charge, paidOn), free && !x.pro_bono))}>{pending ? "Saving…" : charge === "link" && ways.emailTo ? "Save and send link" : "Save"}</button>
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => setMode("")}>Leave it</button>
          </div>
        </div>
      )}
      {mode === "paid" && (
        <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-paper p-3">
          <label><span className="label">Day it was paid</span><input type="date" className="field-sm w-auto" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} /></label>
          <button type="button" className="btn-ink h-10 min-h-0" disabled={pending} onClick={() => run(() => markExtensionPaidAction(x.id, paidOn))}>{pending ? "Saving…" : `Mark ${usd(x.price)} paid`}</button>
          <button type="button" className="btn-ghost h-10 min-h-0" disabled={pending} onClick={() => setMode("")}>Leave it</button>
          <p className="basis-full text-caption text-ink-soft">The payment link is switched off, and the amount is added to Amount Paid in HubSpot.</p>
        </div>
      )}
      {msg && <p role={msg.ok ? undefined : "alert"} className={`mt-2 text-small font-semibold ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</p>}
    </div>
  );
}
