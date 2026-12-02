import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./supabase";
import { addDealNote, hubspotConfigured, optionValue, propDefs, readDeals, updateDeal } from "./hubspot";
import { createExtensionLink, deactivateLink, stripeConfigured } from "./stripe";
import { mailConfigured, sendMail } from "./mail";
import { BRAND_LOGO_PNG_BASE64 } from "./brandLogo";
import { syncMoney } from "./money";
import { etParts } from "./chatRules";
import { Extension, Pay, addToPaid, dealAfter, daysLabel, extensionText, money } from "./extensions";
import { dealExtensions, extensionById } from "./extensionRows";

// Settling an extension's money (migration 074): one place that does what the team did by hand on the deal.
//   HubSpot   Program extension (words), Extension cost (+ the price), Amount Paid (+ a payment), the status, the balance
//             link, and a note saying who did what
//   Stripe    a link for just the extension, when the client still has to pay
//   Email     that link, to the client
// The dates are not changed here (the Extend pop-up and the date sync do that). Each outside step that fails is reported
// in plain words and the rest still happens: the line on the dog's page shows what's left to do.

export type { Pay } from "./extensions";
export type BookingBits = { id: string; dog_name: string | null; client_name: string; client_email?: string | null; hubspot_deal_id: string | null; trainers: { name: string } | null };
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const dayLong = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const dayShort = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const realDeal = (id: string | null | undefined): id is string => !!id && /^\d+$/.test(id);

/** The email a client gets with the link for their dog's extra days. */
export function extensionEmail(o: { client: string; dog: string; trainer: string; to: string; days: number; price: number; link: string }) {
  const first = (o.client || "").trim().split(/\s+/)[0] || "there", dog = o.dog || "your dog", who = (o.trainer || "").trim().split(/\s+/)[0];
  const more = `${o.days} more day${o.days === 1 ? "" : "s"}`, span = o.days % 7 === 0 ? (o.days === 7 ? "week" : `${o.days / 7} weeks`) : o.days === 1 ? "day" : `${o.days} days`;
  const subject = `${o.dog || "Your dog"}'s extra ${span} with Dogwise`;
  const lines = [
    `Hi ${first},`,
    `${dog} is staying${who ? ` with ${who}` : ""} a little longer: until ${dayLong(o.to)} (${more}).`,
    `The extra days come to ${usd(o.price)}. You can pay securely here:`
  ];
  const text = `${lines.join("\n\n")}\n${o.link}\n\nAny questions, just reply to this email.\n\nThe Dogwise team`;
  const p = (s: string) => `<p style="font-size:15px;color:#333;line-height:1.55;margin:0 0 14px">${esc(s)}</p>`;
  const html = `<div style="background:#f4f5f8;padding:24px 12px;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E7E3F3;border-radius:16px;padding:24px"><img src="cid:dogwise-logo" width="130" alt="Dogwise Academy" style="display:block;margin-bottom:14px">${lines.map(p).join("")}<a href="${o.link}" style="background:#281870;color:#fff;padding:12px 22px;border-radius:9px;text-decoration:none;font-weight:bold;display:inline-block;margin:2px 0 18px">Pay ${esc(usd(o.price))}</a>${p("Any questions, just reply to this email.")}<p style="font-size:15px;color:#333;margin:0">The Dogwise team</p></div></div>`;
  return { subject, text, html };
}

/** Emails the extension's link to the client. Returns who it went to, or why it didn't go. */
export async function sendExtensionLink(sb: SupabaseClient, x: Extension, b: BookingBits): Promise<{ to: string | null; why?: string }> {
  const to = String(b.client_email || "").trim();
  if (!x.link_url || x.price == null) return { to: null, why: "there's no payment link yet" };
  if (!/^\S+@\S+\.\S+$/.test(to)) return { to: null, why: "there's no client email on the booking" };
  if (!mailConfigured()) return { to: null, why: "email isn't set up" };
  const m = extensionEmail({ client: b.client_name, dog: b.dog_name || "", trainer: b.trainers?.name || "", to: x.to_date, days: x.days, price: x.price, link: x.link_url });
  await sendMail({ to, subject: m.subject, text: m.text, html: m.html, attachments: [{ filename: "dogwise.png", content: Buffer.from(BRAND_LOGO_PNG_BASE64, "base64"), contentType: "image/png", cid: "dogwise-logo" }] });
  await sb.from("booking_extensions").update({ link_sent_at: new Date().toISOString(), link_sent_to: to }).eq("id", x.id);
  return { to };
}

/** Makes the extension's Stripe link if it has none yet. */
export async function ensureLink(sb: SupabaseClient, x: Extension, b: BookingBits): Promise<Extension> {
  if (x.link_url || x.price == null || !realDeal(b.hubspot_deal_id)) return x;
  const link = await createExtensionLink({ dealId: b.hubspot_deal_id, extId: x.id, amount: x.price, label: `${b.dog_name || "training"} (${b.client_name}), ${daysLabel(x.days)} to ${dayShort(x.to_date)}` });
  await sb.from("booking_extensions").update({ link_url: link.url, link_id: link.id }).eq("id", x.id);
  return { ...x, link_url: link.url, link_id: link.id };
}

/** Brings HubSpot's status and balance link in line with the deal's extensions, given what's now paid. */
async function tidyDeal(sb: SupabaseClient, deal: string, known: { amount: number; amountPaid: number; status: string | null; link: string | null }, props: Record<string, string>) {
  const after = dealAfter(known, await dealExtensions(sb, deal));
  if (after.status) { const v = optionValue((await propDefs("deals")).get("payment_status"), after.status); if (v) props.payment_status = v; }
  if (after.link) props.remaining_balance_link = after.link;
}

/** After an extension's link is made later (Stripe was down the first time): HubSpot's status and balance link catch up. */
export async function tidyDealNow(sb: SupabaseClient, deal: string | null) {
  if (!realDeal(deal) || !hubspotConfigured()) return;
  const p = (await readDeals([deal], ["amount", "amount_paid", "payment_status", "remaining_balance_link"])).get(deal);
  if (!p) return;
  const props: Record<string, string> = {};
  await tidyDeal(sb, deal, { amount: money(p.amount), amountPaid: money(p.amount_paid), status: p.payment_status || null, link: (p.remaining_balance_link || "").trim() || null }, props);
  if (Object.keys(props).length) await updateDeal(deal, props);
  await syncMoney({ dealIds: [deal], sb: serviceClient() }).catch(() => null);
}

/** Sets how an extension is paid, and does everything that follows from it. `costDelta`: how much HubSpot's Extension cost
 *  changes by (the whole price for a new extension; only the difference for one whose cost was typed in HubSpot already).
 *  `words`: add this extension to HubSpot's "Program extension" (false = leave the words alone, they're there already). */
export async function applyCharge(sb: SupabaseClient, o: { ext: Extension; booking: BookingBits; pay: Pay; by: string; costDelta: number; words: boolean; sendLink?: boolean }): Promise<{ ext: Extension; done: string[]; problems: string[] }> {
  const done: string[] = [], problems: string[] = [], { booking: b, pay, by } = o, today = etParts(new Date()).date;
  const price = pay.charge === "free" ? 0 : Math.round(pay.price * 100) / 100, paidOn = pay.charge === "paid" ? (pay.paidOn && /^\d{4}-\d{2}-\d{2}$/.test(pay.paidOn) && pay.paidOn <= today ? pay.paidOn : today) : null;
  const patch = { price, charge: pay.charge, paid_amount: pay.charge === "paid" ? price : 0, paid_on: paidOn, settled_by: by, settled_at: new Date().toISOString() };
  const { error } = await sb.from("booking_extensions").update(patch).eq("id", o.ext.id);
  if (error) throw new Error(error.message);
  let x: Extension = { ...o.ext, ...patch };
  const deal = b.hubspot_deal_id, dog = b.dog_name || "The dog";
  if (!realDeal(deal) || !hubspotConfigured()) return { ext: x, done, problems: pay.charge === "link" ? ["No HubSpot deal on this booking, so no payment link could be made."] : [] };

  // Stripe first: if HubSpot says "balance due", there must be a link to pay it with
  if (pay.charge === "link") {
    if (!stripeConfigured()) problems.push("Stripe isn't set up, so no payment link was made.");
    else try { x = await ensureLink(sb, x, b); done.push(`a ${usd(price)} payment link was made`); } catch (e) { problems.push(`The payment link couldn't be made (${(e as Error).message}). Press "Make the link" on the extension to try again.`); }
  }
  try {
    const p = (await readDeals([deal], ["amount", "amount_paid", "payment_status", "remaining_balance_link", "extension_cost", "program_extension"])).get(deal);
    if (!p) throw new Error("the deal wasn't found");
    const props: Record<string, string> = {};
    const cost = Math.max(0, Math.round((money(p.extension_cost) + o.costDelta) * 100) / 100);
    if (o.costDelta !== 0 || (price > 0 && String(p.extension_cost ?? "").trim() === "")) props.extension_cost = String(cost);
    if (o.words || !String(p.program_extension || "").trim()) props.program_extension = extensionText(o.words ? p.program_extension : "", x.days, { proBono: x.pro_bono, free: pay.charge === "free" });
    let paid = money(p.amount_paid);
    if (pay.charge === "paid") {
      const add = addToPaid({ amount: money(p.amount), extensionCost: cost, amountPaid: paid, price });
      if (add > 0) { paid = Math.round((paid + add) * 100) / 100; props.amount_paid = String(paid); }
    }
    if (pay.charge !== "free") await tidyDeal(sb, deal, { amount: money(p.amount), amountPaid: paid, status: p.payment_status || null, link: (p.remaining_balance_link || "").trim() || null }, props);
    if (Object.keys(props).length) await updateDeal(deal, props);
    done.push(`HubSpot has ${[props.program_extension ? `"${props.program_extension}"` : "", props.extension_cost ? `Extension cost ${usd(cost)}` : "", props.amount_paid ? `Amount Paid ${usd(paid)}` : "", props.payment_status ? `status ${props.payment_status}` : ""].filter(Boolean).join(", ") || "nothing new to write"}`);
  } catch (e) { problems.push(`HubSpot's money fields couldn't be updated (${(e as Error).message}). Check Program extension, Extension cost and Amount Paid on the deal.`); }
  try {
    const how = pay.charge === "free" ? "no charge to the client" : pay.charge === "paid" ? `${usd(price)}, paid ${dayShort(paidOn!)}` : `${usd(price)}, payment link ${x.link_url ? "made" : "NOT made yet"}${x.link_url ? `: ${x.link_url}` : ""}`;
    await addDealNote(deal, `Extension (from the Dogwise app, by ${by}): ${dog}, ${daysLabel(x.days)}, ${dayShort(x.from_date)} to ${dayShort(x.to_date)}. ${how}.${x.pro_bono ? " Pro bono for the trainer: these days aren't on the payslip." : ""}`);
  } catch (e) { problems.push(`The note wasn't added to the deal (${(e as Error).message}).`); }
  if (pay.charge === "link" && x.link_url && o.sendLink !== false) {
    try { const r = await sendExtensionLink(sb, x, b); if (r.to) { done.push(`the link was emailed to ${r.to}`); x = { ...x, link_sent_to: r.to, link_sent_at: new Date().toISOString() }; } else problems.push(`The link wasn't emailed: ${r.why}. Copy it from the extension and send it yourself.`); }
    catch (e) { problems.push(`The link wasn't emailed (${(e as Error).message}). Copy it from the extension and send it yourself.`); }
  }
  await syncMoney({ dealIds: [deal], sb: serviceClient() }).catch(() => null);
  return { ext: x, done, problems };
}

/** An extension that was waiting on its link is paid some other way: the link is switched off and the payment counted. */
export async function markPaid(sb: SupabaseClient, extId: string, b: BookingBits, by: string, paidOn?: string | null): Promise<{ done: string[]; problems: string[] }> {
  const x = await extensionById(sb, extId);
  if (!x || x.price == null) throw new Error("That extension has no price yet.");
  if (x.link_id) await deactivateLink(x.link_id).catch(() => null);
  const r = await applyCharge(sb, { ext: { ...x, link_url: null, link_id: null }, booking: b, pay: { price: x.price, charge: "paid", paidOn }, by, costDelta: 0, words: false });
  await sb.from("booking_extensions").update({ link_url: null, link_id: null }).eq("id", extId);
  return r;
}
