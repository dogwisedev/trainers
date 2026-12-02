// Extensions of a stay, with their money (migration 074). Pure rules: no database, no HubSpot, so they're easy to test.
//
// In HubSpot (the team's own fields, used long before the app):
//   Program extension   words, e.g. "1 week ext"
//   Extension cost      what the client pays for all extensions on the deal
//   Net Deal Amount     HubSpot's own sum: Amount + Extension cost
//   Amount              stays the program's price
// The app keeps Amount Paid in step: a paid extension is added to it, so Amount Paid can reach Net Deal Amount.

export type Charge = "link" | "paid" | "free";
export type Extension = {
  id: string; booking_id: string; deal_id: string | null; from_date: string; to_date: string; days: number;
  price: number | null; charge: Charge | null; pro_bono: boolean; paid_amount: number; paid_on: string | null;
  link_url: string | null; link_id: string | null; link_sent_at: string | null; link_sent_to: string | null;
  source: "app" | "hubspot"; created_by: string | null; created_at: string; settled_by: string | null; settled_at: string | null;
};
/** What the client pays for an extension, and how. */
export type Pay = { price: number; charge: Charge; paidOn?: string | null };
export type ExtStatus = "needs_price" | "check" | "due" | "paid" | "free";

const cents = (n: number) => Math.round(n * 100) / 100;
export const money = (v: unknown) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) ? n : 0; };

/** Where an extension stands for the client's money. */
export function extStatus(x: Pick<Extension, "price" | "charge" | "paid_amount">): ExtStatus {
  if (x.charge === "free") return "free";
  if (x.charge === "paid") return "paid";
  if (x.charge === "link") return x.price != null && x.paid_amount >= x.price - 0.009 ? "paid" : "due";
  return x.price == null ? "needs_price" : "check"; // found in HubSpot: nobody has said how it's paid yet
}
/** Still waiting on a person: no price, or nobody has said whether it's paid. */
export const needsPerson = (x: Pick<Extension, "price" | "charge" | "paid_amount">) => { const s = extStatus(x); return s === "needs_price" || s === "check"; };

/** "1 week", "2 weeks", "4 days", "1 week + 2 days". */
export function daysLabel(days: number): string {
  const w = Math.floor(days / 7), d = days % 7;
  const weeks = w ? `${w} week${w > 1 ? "s" : ""}` : "", rest = d ? `${d} day${d > 1 ? "s" : ""}` : "";
  return [weeks, rest].filter(Boolean).join(" + ") || "0 days";
}
/** The words for HubSpot's "Program extension": what's there already is kept, the new part is added after it. */
export function extensionText(existing: string | null | undefined, days: number, o: { proBono?: boolean; free?: boolean } = {}): string {
  const part = `${daysLabel(days)} ext${o.proBono ? " (pro bono)" : o.free ? " (no charge)" : ""}`;
  const old = String(existing || "").trim();
  return (old ? `${old} + ${part}` : part).slice(0, 250);
}

/** What counts toward the deal's money: extensions the client is charged for (by link, or paid another way). */
export const charged = (rows: Pick<Extension, "price" | "charge">[]) => cents(rows.filter((x) => x.charge === "link" || x.charge === "paid").reduce((s, x) => s + (x.price || 0), 0));
export const receivedFor = (rows: Pick<Extension, "paid_amount" | "charge">[]) => cents(rows.filter((x) => x.charge === "link" || x.charge === "paid").reduce((s, x) => s + (x.paid_amount || 0), 0));

/** Marking an extension "already paid": how much to add to HubSpot's Amount Paid. Never past Net Deal Amount (Amount +
 *  Extension cost), so a deal where someone already added the payment by hand isn't counted twice. */
export function addToPaid(o: { amount: number; extensionCost: number; amountPaid: number; price: number }): number {
  return cents(Math.min(o.price, Math.max(0, o.amount + o.extensionCost - o.amountPaid)));
}

export type DealMoney = { amount: number; amountPaid: number; status: string | null; link: string | null };
const closedStatus = (s: unknown) => /^(refund|program cancelled)$/i.test(String(s || "").trim());
const isPaid = (s: unknown) => /^paid$/i.test(String(s || "").trim());
/** After anything changes (an extension made, a payment in): what HubSpot's status and balance link should be.
 *  Returns only what needs changing. Refund / Program Cancelled are a person's call and are never touched. */
export function dealAfter(deal: DealMoney, rows: Extension[]): { status?: "Paid" | "Remaining Balance Due"; link?: string } {
  if (closedStatus(deal.status)) return {};
  const due = rows.filter((x) => extStatus(x) === "due" && x.link_url);
  const total = deal.amount + charged(rows), owed = cents(total - deal.amountPaid);
  if (!due.length) return owed <= 0.009 && !isPaid(deal.status) && deal.amountPaid > 0 ? { status: "Paid" } : {};
  const out: { status?: "Paid" | "Remaining Balance Due"; link?: string } = {};
  if (!/^remaining balance due$/i.test(String(deal.status || "").trim()) && !/^delayed$/i.test(String(deal.status || "").trim())) out.status = "Remaining Balance Due";
  // The balance link in HubSpot (which the client's app turns into "Pay the remaining balance") points at the extension when
  // the program itself is paid, or when the link there is one of this deal's own extension links that's done with
  const programOwed = cents(deal.amount - (deal.amountPaid - receivedFor(rows)));
  const mine = rows.some((x) => x.link_url && x.link_url === deal.link);
  if ((programOwed <= 0.009 || !deal.link || isPaid(deal.status) || mine) && deal.link !== due[0].link_url) out.link = due[0].link_url!;
  return out;
}

/** The dog page's sums. `programPaid` is Amount Paid without what came in for extensions. */
export function totals(m: { amount: number | null; amount_paid: number | null } | null, rows: Extension[]) {
  const ext = charged(rows), extPaid = receivedFor(rows), amount = Number(m?.amount) || 0, paid = Number(m?.amount_paid) || 0;
  const programPaid = cents(Math.max(0, Math.min(paid, paid - extPaid)));
  return { ext, extPaid, extOwed: cents(Math.max(0, ext - extPaid)), programPaid, total: cents(amount + ext), paid, owed: cents(Math.max(0, amount + ext - paid)) };
}

/** Extra days on a booking that no extension line covers yet. */
export const uncovered = (extraDays: number | null | undefined, rows: Pick<Extension, "days">[]) => Math.max(0, (Number(extraDays) || 0) - rows.reduce((s, x) => s + x.days, 0));
