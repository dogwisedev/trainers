import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "./dates";
import { etParts } from "./chatRules";
import { Extension, uncovered } from "./extensions";

// The extension lines in the database (migration 074): reading them, noting a payment, and picking up what was done
// straight in HubSpot. Nothing here writes to HubSpot or Stripe (that's lib/extensionData.ts).

/** The table isn't there yet: migration 074 hasn't been run. */
export const NEEDS_074 = /booking_extensions|schema cache/i;
type Raw = Omit<Extension, "price" | "paid_amount"> & { price: number | string | null; paid_amount: number | string | null };
const norm = (r: Raw): Extension => ({ ...r, price: r.price == null ? null : Number(r.price), paid_amount: Number(r.paid_amount) || 0 });

/** A booking's extensions, oldest first. `null` = migration 074 not run. */
export async function extensionsOf(sb: SupabaseClient, bookingId: string): Promise<Extension[] | null> {
  const { data, error } = await sb.from("booking_extensions").select("*").eq("booking_id", bookingId).order("to_date");
  if (error) return null;
  return ((data || []) as Raw[]).map(norm);
}
/** Every extension on a deal (all its dogs). Empty when there are none, or the table isn't there. */
export async function dealExtensions(sb: SupabaseClient, dealId: string): Promise<Extension[]> {
  const { data, error } = await sb.from("booking_extensions").select("*").eq("deal_id", dealId).order("to_date");
  return error ? [] : ((data || []) as Raw[]).map(norm);
}
export async function extensionById(sb: SupabaseClient, id: string): Promise<Extension | null> {
  const { data } = await sb.from("booking_extensions").select("*").eq("id", id).maybeSingle();
  return data ? norm(data as Raw) : null;
}

/** A payment came in on an extension's own Stripe link. */
export async function extensionPaid(sb: SupabaseClient, extId: string, amount: number): Promise<Extension | null> {
  const x = await extensionById(sb, extId);
  if (!x) return null;
  const paid = Math.round((x.paid_amount + amount) * 100) / 100;
  await sb.from("booking_extensions").update({ paid_amount: paid, paid_on: etParts(new Date()).date }).eq("id", extId);
  return { ...x, paid_amount: paid };
}

/** The date sync just moved a drop-off later in HubSpot for a dog already in training: an extension nobody has priced yet.
 *  It waits on To do until someone says what the client pays, or that it's pro bono. */
export async function noteHubspotExtension(sb: SupabaseClient, o: { bookingId: string; dealId: string | null; newEnd: string; added: number }) {
  if (o.added < 1) return;
  const { error } = await sb.from("booking_extensions").insert({ booking_id: o.bookingId, deal_id: o.dealId, from_date: addDays(o.newEnd, -o.added), to_date: o.newEnd, days: Math.min(60, o.added), source: "hubspot", created_by: "HubSpot" });
  if (error && !/duplicate|unique/i.test(error.message) && !NEEDS_074.test(error.message)) throw new Error(error.message);
}

export type HubspotExt = { cost: number; costSet: boolean; text: string };
/** What the team typed on the deal ("Program extension", "Extension cost") for dogs still to go home: extra days that no
 *  line covers yet get one, and a line still waiting for a price takes HubSpot's. Never touches a line a person has settled,
 *  and never bills anyone: these wait for a person to say how they're paid. */
export async function reconcileExtensions(sb: SupabaseClient, hs: Map<string, HubspotExt>, today = etParts(new Date()).date): Promise<{ made: number; priced: number }> {
  const out = { made: 0, priced: 0 };
  const ids = [...hs.entries()].filter(([, v]) => v.costSet || v.text).map(([k]) => k);
  if (!ids.length) return out;
  type B = { id: string; hubspot_deal_id: string; end_date: string; extra_days: number | null; unpaid_days?: number | null };
  const bookings: B[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await sb.from("bookings").select("*").in("hubspot_deal_id", ids.slice(i, i + 150)).neq("status", "cancelled").gte("end_date", today).gt("extra_days", 0);
    if (error) return out;
    bookings.push(...((data || []) as B[]));
  }
  if (!bookings.length) return out;
  const deals = [...new Set(bookings.map((b) => b.hubspot_deal_id))];
  const { data: raw, error } = await sb.from("booking_extensions").select("*").in("deal_id", deals);
  if (error) return out; // migration 074 not run yet
  const rows = ((raw || []) as Raw[]).map(norm);
  for (const deal of deals) {
    const h = hs.get(deal)!, mine = rows.filter((x) => x.deal_id === deal);
    let spare = Math.max(0, Math.round((h.cost - mine.reduce((s, x) => s + (x.price || 0), 0)) * 100) / 100);
    for (const b of bookings.filter((x) => x.hubspot_deal_id === deal).sort((a, c) => c.end_date.localeCompare(a.end_date))) {
      const own = mine.filter((x) => x.booking_id === b.id), gap = uncovered(b.extra_days, own);
      // A new line only when HubSpot says more than the lines already account for: a deal with no lines yet, or a typed
      // cost that's higher than their prices. (Extra days a dog was booked with from the start aren't an extension.)
      if (gap > 0 && (spare > 0 || !mine.length)) {
        const proBono = (b.unpaid_days || 0) >= (b.extra_days || 0), noCharge = proBono || (h.costSet && h.cost === 0);
        const { error: e } = await sb.from("booking_extensions").insert({
          booking_id: b.id, deal_id: deal, from_date: addDays(b.end_date, -gap), to_date: b.end_date, days: Math.min(60, gap), source: "hubspot", created_by: "HubSpot",
          price: noCharge ? 0 : spare > 0 ? spare : null, charge: noCharge ? "free" : null, pro_bono: proBono, ...(noCharge ? { settled_by: "HubSpot", settled_at: new Date().toISOString() } : {})
        });
        if (!e) { out.made++; if (!noCharge) spare = 0; }
        continue;
      }
      const waiting = own.find((x) => x.source === "hubspot" && x.charge == null && x.price == null);
      if (waiting && spare > 0) { const { error: e } = await sb.from("booking_extensions").update({ price: spare }).eq("id", waiting.id).is("charge", null); if (!e) { out.priced++; spare = 0; } }
    }
  }
  return out;
}
