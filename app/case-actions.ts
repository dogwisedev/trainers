"use server";
import { revalidatePath } from "next/cache";
import { audited } from "@/lib/audit";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase";
import { closeCase, openCase, syncCases, updateCase } from "@/lib/cases";
import { PRIORITIES, REASONS, RESOLUTIONS, SOURCES, STAGES } from "@/lib/caseRules";

// Cases (migration 078): each action writes to the HubSpot ticket first, then the app's copy is re-read from HubSpot.
type R = { ok: boolean; message: string; ticketId?: string };
const name = (v: { name: string; email?: string }) => (v.name === "Dogwise team" || v.name === "Dogwise Admin" ? (v.email || v.name).split("@")[0] : v.name);
async function admin(): Promise<{ by: string } | R> {
  if (isDemo()) return { ok: false, message: "Demo mode." };
  const v = await getViewer();
  return v && v.role === "admin" ? { by: name(v) } : { ok: false, message: "Admins only." };
}
const fresh = (bookingId?: string | null) => { revalidatePath("/a/cases"); revalidatePath("/a"); revalidatePath("/a/tower"); if (bookingId) revalidatePath(`/a/dogs/${bookingId}`); };

export async function openCaseAction(bookingId: string, o: { reason: string; priority: string; what: string; source: string; forSean: boolean; qa: boolean }): Promise<R> {
  return audited("openCase", { bookingId, reason: o.reason, priority: o.priority, forSean: o.forSean, qa: o.qa }, async () => {
    const a = await admin(); if (!("by" in a)) return a;
    if (!REASONS.includes(o.reason)) return { ok: false, message: "Pick what it's about." };
    const r = await openCase({ bookingId, reason: o.reason, priority: PRIORITIES.includes(o.priority) ? o.priority : "MEDIUM", what: o.what, source: SOURCES.some(([k]) => k === o.source) ? o.source : undefined, forSean: !!o.forSean, qa: !!o.qa, by: a.by });
    fresh(bookingId);
    return r;
  });
}

export async function updateCaseAction(ticketId: string, o: { stage?: string; priority?: string; reason?: string; note?: string; sean?: boolean }, bookingId?: string | null): Promise<R> {
  return audited("updateCase", { ticketId, ...o, note: o.note ? o.note.slice(0, 200) : undefined }, async () => {
    const a = await admin(); if (!("by" in a)) return a;
    if (o.stage && !STAGES.includes(o.stage)) return { ok: false, message: "That stage isn't on HubSpot's list." };
    if (o.priority && !PRIORITIES.includes(o.priority)) return { ok: false, message: "That priority isn't on HubSpot's list." };
    if (o.reason && !REASONS.includes(o.reason)) return { ok: false, message: "That reason isn't on HubSpot's list." };
    const r = await updateCase(ticketId, { ...o, by: a.by });
    fresh(bookingId);
    return r;
  });
}

export async function closeCaseAction(ticketId: string, resolution: string, note: string, bookingId?: string | null): Promise<R> {
  return audited("closeCase", { ticketId, resolution, note: note.slice(0, 200) }, async () => {
    const a = await admin(); if (!("by" in a)) return a;
    const r = await closeCase(ticketId, { resolution: RESOLUTIONS.includes(resolution) ? resolution : undefined, note, by: a.by });
    fresh(bookingId);
    return r;
  });
}

/** "Refresh from HubSpot" on the Cases page: read what changed there, now. */
export async function refreshCasesAction(): Promise<R> {
  const a = await admin(); if (!("by" in a)) return a;
  const r = await syncCases();
  fresh();
  return r.errors.length ? { ok: false, message: r.errors[0] } : { ok: true, message: r.written || r.closed ? `Up to date: ${r.written + r.closed} case${r.written + r.closed === 1 ? "" : "s"} changed in HubSpot.` : "Up to date: nothing had changed in HubSpot." };
}
