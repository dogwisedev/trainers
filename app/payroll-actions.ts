"use server";
import { audited } from "@/lib/audit";
import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { isDemo, serverClient, serviceClient } from "@/lib/supabase";
import { buildDrafts, getPayslip, recalc, toSlipData } from "@/lib/payrollData";
import { RATE_FIELDS, KeyLine, lineKey, lineSig } from "@/lib/payroll";
import { payslipHtml, payslipText } from "@/lib/payslipDoc";
import { payslipPdf } from "@/lib/payslipPdf";
import { sendMail } from "@/lib/mail";
import { BRAND_LOGO_PNG_BASE64 } from "@/lib/brandLogo";
import { usDate, periodLabel } from "@/lib/payroll";
import type { Result } from "./actions";
import { checkTripRoutes } from "@/lib/tripRoutes";
import { can } from "@/lib/access";

const DEMO: Result = { ok: false, message: "Demo mode: connect Supabase to save payroll." };
// Control (lib/access.ts): everything to do with pay needs the Payslips page
const NO_PAGE = "You don't have the Payslips page. Ask Alma or Sean.";
async function admin() {
  const v = await getViewer();
  if (!v || v.role !== "admin") throw new Error("Admins only.");
  if (!can(v, "payslips")) throw new Error(NO_PAGE);
  return v;
}

export async function buildDraftsAction(submitDate: string): Promise<Result> {
  if (isDemo()) return DEMO;
  await admin();
  try {
    const r = await buildDrafts(serverClient(), submitDate);
    revalidatePath("/a/payroll");
    return { ok: true, message: `${r.built ? `${r.built} payslip${r.built === 1 ? "" : "s"} updated from bookings` : "Everything already up to date"}${r.skipped ? `, ${r.skipped} approved left as they are` : ""}${r.missingRates ? `. ${r.missingRates} line${r.missingRates === 1 ? "" : "s"} need a pay rate.` : "."}` };
  } catch (e) { return { ok: false, message: (e as Error).message }; }
}

export type EditLine = { kind: string; booking_id?: string | null; weeks_completed?: number | null; days?: number | null; week_from?: number | null; pct?: number | null;
  client?: string | null; dog?: string | null; program?: string | null; description?: string | null; amount: number; auto?: boolean };

async function saveDraft(id: string, edit: { lines: EditLine[]; adjustments: number; notes: string }, allowApproved = false) {
  const sb = serverClient();
  const { data: slip } = await sb.from("payslips").select("status").eq("id", id).single();
  if (slip?.status === "approved" && !allowApproved) throw new Error("This payslip is approved. Use Edit to correct it.");
  // What changed by hand, line by line (compared with the automatic lines as they were)
  const [{ data: before }, { data: cur }] = await Promise.all([
    sb.from("payslip_lines").select("kind, booking_id, program, days, amount, client, dog, auto").eq("payslip_id", id),
    sb.from("payslips").select("skip_keys").eq("id", id).maybeSingle()
  ]);
  const prevAuto = ((before || []) as (KeyLine & { auto: boolean })[]).filter((l) => l.auto);
  const skip = new Set<string>((cur?.skip_keys as string[] | undefined) || []);
  for (const p of prevAuto) {
    const now = edit.lines.find((l) => l.auto && lineKey(l) === lineKey(p));
    if (!now) skip.add(lineKey(p));                                       // deleted: don't bring it back
    else if (lineSig(now) !== lineSig(p)) now.auto = false;               // changed: keep it as they made it
  }
  // The new lines go in first and the old ones are removed only once they are saved: a failed save can never leave the payslip empty
  const { data: oldRows, error: oldErr } = await sb.from("payslip_lines").select("id").eq("payslip_id", id);
  if (oldErr) throw new Error(oldErr.message);
  const oldIds = ((oldRows || []) as { id: string }[]).map((r) => r.id);
  const rows = edit.lines.map((l, i) => ({
    payslip_id: id, kind: l.kind, booking_id: l.booking_id || null, weeks_completed: l.weeks_completed ?? null, days: l.days ?? null, week_from: l.week_from ?? null,
    pct: l.pct ?? null, client: l.client || null, dog: l.dog || null, program: l.program || null, description: l.description || null,
    amount: Math.round(Number(l.amount || 0) * 100) / 100, auto: !!l.auto, sort: i
  }));
  if (rows.length) { const { error } = await sb.from("payslip_lines").insert(rows); if (error) throw new Error(error.message); }
  if (oldIds.length) { const { error } = await sb.from("payslip_lines").delete().in("id", oldIds); if (error) throw new Error(`The new lines were saved but the old ones couldn't be removed (${error.message}). Open the payslip and check for doubled lines.`); }
  // Hand edits are remembered line by line; new bookings still appear on the next refresh
  await sb.from("payslips").update({ adjustments: Math.round(Number(edit.adjustments || 0) * 100) / 100, notes: edit.notes?.trim() || null, skip_keys: [...skip], hand_edited: false }).eq("id", id);
  await recalc(sb, id);
}

export async function savePayslipAction(id: string, edit: { lines: EditLine[]; adjustments: number; notes: string }): Promise<Result> {
  return audited("savePayslipAction", { id, edit }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  try { await saveDraft(id, edit); revalidatePath(`/a/payroll/${id}`); return { ok: true, message: "Draft saved." }; }
  catch (e) { return { ok: false, message: (e as Error).message }; }
});
}

async function email(id: string, opts: { correctedFrom?: string | null } = {}): Promise<Result> {
  const p = await getPayslip(id);
  if (!p) return { ok: false, message: "Payslip not found." };
  const to = p.trainer?.email || p.trainer?.dogwise_email;
  const sb = serverClient();
  if (!to) { await sb.from("payslips").update({ send_error: "No email on the trainer's profile" }).eq("id", id); return { ok: false, message: "Approved, but the trainer has no email on their profile." }; }
  const d = toSlipData(p.slip, p.run, p.lines, p.trainer);
  try {
    const pdf = await payslipPdf(d);
    const site = process.env.NEXT_PUBLIC_SITE_URL || "";
    const html = `<div style="background:#f4f5f8;padding:24px 12px">
      ${opts.correctedFrom !== undefined ? `<p style="max-width:640px;margin:0 auto 12px;font-family:Arial,sans-serif;font-size:15px;color:#C2415D;font-weight:bold">Corrected payslip: this replaces the one we sent${opts.correctedFrom ? ` on ${new Date(opts.correctedFrom).toLocaleDateString("en-US")}` : ""}.</p>` : ""}
      <p style="max-width:640px;margin:0 auto 16px;font-family:Arial,sans-serif;font-size:15px;color:#333">Hi ${d.trainer_name.replace(/".*?"\s*/, "").split(" ")[0]}, here's your payslip for ${periodLabel(d.period_start, d.period_end)}. It will be paid on ${usDate(d.paid_date)}. The PDF is attached${site ? `, and it's in the app under <a href="${site}/t/pay">Pay</a>` : ""}.</p>
      ${payslipHtml(d, "cid:dogwise-logo")}
      <p style="max-width:640px;margin:16px auto 0;font-family:Arial,sans-serif;font-size:12px;color:#888">Questions? Reply to this email.</p></div>`;
    await sendMail({
      to, subject: `${opts.correctedFrom !== undefined ? "Corrected: " : ""}Your Dogwise payslip, paid ${usDate(d.paid_date)}`, html,
      text: (opts.correctedFrom !== undefined ? "CORRECTED PAYSLIP: this replaces the one we sent earlier.\n\n" : "") + payslipText(d),
      attachments: [
        { filename: `Payslip ${d.trainer_name.replace(/["\/]/g, "")} ${d.paid_date}.pdf`, content: pdf, contentType: "application/pdf" },
        { filename: "dogwise.png", content: Buffer.from(BRAND_LOGO_PNG_BASE64, "base64"), contentType: "image/png", cid: "dogwise-logo" }
      ]
    });
    await sb.from("payslips").update({ sent_at: new Date().toISOString(), sent_to: to, send_error: null }).eq("id", id);
    return { ok: true, message: opts.correctedFrom !== undefined ? `Corrected payslip sent to ${to}.` : `Approved and sent to ${to}.` };
  } catch (e) {
    await sb.from("payslips").update({ send_error: (e as Error).message }).eq("id", id);
    return { ok: false, message: `Approved, but the email failed: ${(e as Error).message}` };
  }
}

export async function approveAndSendAction(id: string, edit: { lines: EditLine[]; adjustments: number; notes: string }): Promise<Result> {
  return audited("approveAndSendAction", { id, edit }, async () => {
  if (isDemo()) return DEMO;
  const v = await admin();
  try {
    await saveDraft(id, edit);
    const sb = serverClient();
    const { data: slip } = await sb.from("payslips").select("trainer_id").eq("id", id).single();
    const { data: t } = await sb.from("trainers").select("name, address").eq("id", slip!.trainer_id).single();
    await sb.from("payslips").update({ status: "approved", approved_by: v.userId, approved_by_name: v.name, approved_at: new Date().toISOString(), trainer_name: t?.name, trainer_address: t?.address }).eq("id", id);
  } catch (e) { return { ok: false, message: (e as Error).message }; }
  const r = await email(id);
  revalidatePath("/a/payroll"); revalidatePath(`/a/payroll/${id}`);
  return r;
});
}

/** Approve the saved draft as it is (from the list) and email it. */
export async function approveAction(id: string): Promise<Result> {
  return audited("approveAction", { id }, async () => {
  if (isDemo()) return DEMO;
  const v = await admin();
  const sb = serverClient();
  const { data: slip } = await sb.from("payslips").select("trainer_id, status, payslip_lines(kind, description)").eq("id", id).single();
  if (!slip) return { ok: false, message: "Payslip not found." };
  if (slip.status === "approved") return { ok: true, message: "Already approved." };
  if ((slip.payslip_lines || []).some((l: { kind: string; description: string | null }) => l.kind === "training" && /^No pay rate/.test(l.description || ""))) return { ok: false, message: "A line has no pay rate. Open it and fix the amount first." };
  const { data: t } = await sb.from("trainers").select("name, address").eq("id", slip.trainer_id).single();
  const { error } = await sb.from("payslips").update({ status: "approved", approved_by: v.userId, approved_by_name: v.name, approved_at: new Date().toISOString(), trainer_name: t?.name, trainer_address: t?.address }).eq("id", id);
  if (error) return { ok: false, message: error.message };
  const r = await email(id);
  revalidatePath("/a/trainers");
  return r;
});
}

export async function approveManyAction(ids: string[]): Promise<{ ok: boolean; message: string; results: Record<string, Result> }> {
  if (isDemo()) return { ...DEMO, results: {} };
  await admin();
  const results: Record<string, Result> = {};
  for (const id of ids.slice(0, 80)) results[id] = await approveAction(id);
  const good = Object.values(results).filter((r) => r.ok).length;
  return { ok: good === ids.length, message: `${good} of ${ids.length} approved and sent.`, results };
}

/** Fix an approved payslip and email the corrected version. It stays approved, so the trainer always sees a payslip. */
export async function correctAndResendAction(id: string, edit: { lines: EditLine[]; adjustments: number; notes: string }): Promise<Result> {
  return audited("correctAndResendAction", { id, edit }, async () => {
  if (isDemo()) return DEMO;
  const v = await admin();
  const sb = serverClient();
  const { data: before } = await sb.from("payslips").select("status, sent_at").eq("id", id).single();
  if (!before) return { ok: false, message: "Payslip not found." };
  try {
    await saveDraft(id, edit, true);
    await sb.from("payslips").update({ status: "approved", approved_by: v.userId, approved_by_name: v.name, approved_at: new Date().toISOString() }).eq("id", id);
  } catch (e) { return { ok: false, message: (e as Error).message }; }
  const r = await email(id, { correctedFrom: before.sent_at });
  revalidatePath("/a/trainers"); revalidatePath(`/a/payroll/${id}`);
  return r;
});
}

export async function resendAction(id: string): Promise<Result> {
  return audited("resendAction", { id }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const r = await email(id);
  revalidatePath(`/a/payroll/${id}`);
  return r.ok ? { ok: true, message: r.message.replace("Approved and sent", "Sent again") } : r;
});
}

export async function reopenAction(id: string): Promise<Result> {
  return audited("reopenAction", { id }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const { error } = await serverClient().from("payslips").update({ status: "draft" }).eq("id", id);
  revalidatePath(`/a/payroll/${id}`); revalidatePath("/a/payroll");
  return error ? { ok: false, message: error.message } : { ok: true, message: "Reopened. The trainer can't see it until you approve it again." };
});
}

export async function saveRatesAction(_: Result | null, f: FormData): Promise<Result> {
  return audited("saveRatesAction", { f }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const trainer_id = String(f.get("trainer_id") || "");
  const row: Record<string, unknown> = { trainer_id, updated_at: new Date().toISOString() };
  for (const [k] of RATE_FIELDS) { const v = String(f.get(k) ?? "").replace(/[$,\s]/g, ""); row[k] = v === "" ? null : Number(v); }
  const d = String(f.get("report_deduction") ?? "").replace(/[$,\s]/g, "");
  row.report_deduction = d === "" ? 100 : Number(d);
  // Mileage: $ per mile, paid on the miles of each trip above the free miles
  const mr = String(f.get("mileage_rate") ?? "").replace(/[$,\s]/g, ""), mf = String(f.get("mileage_free_miles") ?? "").replace(/[,\s]/g, "");
  if (mr !== "" && !(Number(mr) >= 0 && Number(mr) < 10)) return { ok: false, message: "Pay per mile looks wrong: enter it in dollars, e.g. 0.30." };
  row.mileage_rate = mr === "" ? null : Number(mr);
  row.mileage_free_miles = mf === "" ? 0 : Math.max(0, Number(mf) || 0);
  const fr = String(f.get("followup_rate") ?? "").replace(/[$,\s]/g, "");
  if (fr !== "" && !(Number(fr) >= 0)) return { ok: false, message: "Follow-up session pay looks wrong." };
  row.followup_rate = fr === "" ? 60 : Number(fr);
  const { error } = await serverClient().from("trainer_rates").upsert(row, { onConflict: "trainer_id" });
  revalidatePath(`/a/trainers/${trainer_id}`);
  return error ? { ok: false, message: error.message } : { ok: true, message: "Pay rates saved. Rebuild drafts to apply them." };
});
}

/** Approve WITHOUT emailing the trainer (e.g. a past pay run that was already sent another way). Saves the editor's changes first if given. */
export async function approveQuietAction(id: string, edit?: { lines: EditLine[]; adjustments: number; notes: string }): Promise<Result> {
  return audited("approveQuietAction", { id }, async () => {
  if (isDemo()) return DEMO;
  const v = await admin();
  const sb = serverClient();
  if (edit) { try { await saveDraft(id, edit); } catch (e) { return { ok: false, message: (e as Error).message }; } }
  const { data: slip } = await sb.from("payslips").select("trainer_id, status").eq("id", id).single();
  if (!slip) return { ok: false, message: "Payslip not found." };
  if (slip.status === "approved") return { ok: true, message: "Already approved." };
  const { data: t } = await sb.from("trainers").select("name, address").eq("id", slip.trainer_id).single();
  const { error } = await sb.from("payslips").update({ status: "approved", approved_by: v.userId, approved_by_name: v.name, approved_at: new Date().toISOString(), trainer_name: t?.name, trainer_address: t?.address, hand_edited: true, send_error: null }).eq("id", id);
  revalidatePath("/a/trainers");
  return error ? { ok: false, message: error.message } : { ok: true, message: "Approved and archived. Not emailed to the trainer." };
});
}
export async function approveManyQuietAction(ids: string[]): Promise<Result> {
  let n = 0; const bad: string[] = [];
  for (const id of ids.slice(0, 100)) { const r = await approveQuietAction(id); if (r.ok) n++; else bad.push(r.message); }
  return bad.length ? { ok: n > 0, message: `Approved ${n}. Not approved: ${bad.join("; ")}` } : { ok: true, message: `Approved ${n} without emailing.` };
}

/** Admin: the dates printed on a pay run's payslips. The paid date is the run's paid date everywhere (emails, the trainer's
 *  Pay page); the submitted date only changes what the payslip says, never which run it is. */
export async function setRunDatesAction(run: string, submitted: string, paid: string): Promise<Result> {
  return audited("setRunDatesAction", { run, submitted, paid }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(run) || !iso.test(submitted) || !iso.test(paid)) return { ok: false, message: "Pick both dates." };
  const far = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) > 62 * 86400000;
  if (far(submitted, run) || far(paid, run)) return { ok: false, message: "Those dates are more than two months from this pay run. Check the year." };
  const sb = serviceClient();
  const { data: row } = await sb.from("pay_runs").select("id").eq("submit_date", run).maybeSingle();
  if (!row) return { ok: false, message: "This pay run has no payslips yet: open it once so they're made, then set the dates." };
  const { error: e1 } = await sb.from("pay_runs").update({ paid_date: paid }).eq("id", row.id);
  if (e1) return { ok: false, message: e1.message };
  const { error: e2 } = await sb.from("pay_runs").update({ shown_submit_date: submitted === run ? null : submitted }).eq("id", row.id);
  revalidatePath("/a/trainers"); revalidatePath("/a/payroll");
  if (e2) return { ok: /shown_submit_date|schema cache/i.test(e2.message) && submitted === run, message: /shown_submit_date|schema cache/i.test(e2.message) ? "The paid date is saved. For the submitted date, run migration 072 in Supabase first." : e2.message };
  return { ok: true, message: "Saved. Payslips for this pay run show these dates from now on. Ones already emailed aren't sent again: use Email again on a payslip if a trainer needs the new copy." };
});
}

/** Admin: the pay run was entered and submitted in Gusto. */
export async function markGustoPaidAction(submitDate: string): Promise<Result> {
  return audited("markGustoPaidAction", { run: submitDate }, async () => {
  if (isDemo()) return DEMO;
  const v = await admin();
  const { error } = await serviceClient().from("pay_runs").update({ gusto_paid_at: new Date().toISOString(), gusto_paid_by: v.name }).eq("submit_date", submitDate);
  revalidatePath("/a/trainers");
  return error ? { ok: false, message: error.message } : { ok: true, message: "Marked as paid in Gusto." };
});
}

/** Admin: remember each trainer's Gusto worker code (from the Gusto template), so next time it fills in by itself. */
export async function saveGustoCodesAction(codes: { trainerId: string; code: string }[]): Promise<Result> {
  return audited("saveGustoCodesAction", { count: codes.length }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const sb = serviceClient();
  for (const c of codes.slice(0, 300)) if (/^[A-Za-z0-9]{3,20}$/.test(c.code)) await sb.from("trainers").update({ gusto_code: c.code }).eq("id", c.trainerId);
  return { ok: true, message: "Saved." };
});
}

/** Admin: save Gusto's people (from the contractor pay template). Names and worker codes only: SSN/EIN digits are never sent here. */
export async function saveGustoPayeesAction(rows: { code: string; first: string; last: string; business: string }[]): Promise<Result> {
  return audited("saveGustoPayeesAction", { count: rows.length }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  const clean = rows.filter((r) => /^[A-Za-z0-9]{3,20}$/.test(r.code)).slice(0, 1000)
    .map((r) => ({ code: r.code, first_name: r.first.slice(0, 80) || null, last_name: r.last.slice(0, 80) || null, business_name: r.business.slice(0, 120) || null, updated_at: new Date().toISOString() }));
  if (!clean.length) return { ok: false, message: "No people found in that file." };
  const { error } = await serviceClient().from("gusto_payees").upsert(clean);
  revalidatePath("/a/payroll/gusto");
  return error ? { ok: false, message: error.message } : { ok: true, message: `Saved ${clean.length} Gusto people.` };
});
}
/** Admin: link one trainer to a Gusto person (or unlink with ""). Saved straight away. */
export async function setGustoCodeAction(trainerId: string, code: string): Promise<Result> {
  return audited("setGustoCodeAction", { trainerId, code }, async () => {
  if (isDemo()) return DEMO;
  await admin();
  if (code && !/^[A-Za-z0-9]{3,20}$/.test(code)) return { ok: false, message: "That's not a Gusto worker code." };
  const { error } = await serviceClient().from("trainers").update({ gusto_code: code || null }).eq("id", trainerId);
  return error ? { ok: false, message: error.message } : { ok: true, message: "Saved." };
});
}

/** "Check now" on a payslip's mileage check: works out the routes for that trainer's trips in the pay period (re-checks all of them). */
export async function checkRoutesAction(payslipId: string): Promise<Result> {
  return audited("checkRoutesAction", { payslipId }, async () => {
  if (isDemo()) return DEMO;
  try {
    await admin();
    const sb = serviceClient();
    const { data: slip } = await sb.from("payslips").select("trainer_id, pay_runs(period_start, period_end)").eq("id", payslipId).maybeSingle();
    const run = (slip as unknown as { trainer_id: string; pay_runs: { period_start: string; period_end: string } | null } | null);
    if (!run?.pay_runs) return { ok: false, message: "Payslip not found." };
    const r = await checkTripRoutes({ trainerId: run.trainer_id, from: run.pay_runs.period_start, to: run.pay_runs.period_end, budgetMs: 45000, limit: 20, force: true }, sb);
    revalidatePath(`/a/payroll/${payslipId}`);
    if (r.errors.length) return { ok: false, message: r.errors[0] };
    return { ok: true, message: `${r.checked} checked${r.waiting ? `, ${r.waiting} more next time (press again)` : ""}.` };
  } catch (e) { return { ok: false, message: (e as Error).message }; }
});
}

/** An automatic line deleted from a draft earlier stays off (skip_keys); this lets it back on at the next refresh. */
export async function restoreLineAction(payslipId: string, lineKey: string): Promise<Result> {
  try {
    const v = await getViewer();
    if (!v || v.role !== "admin") return { ok: false, message: "Admins only." };
    if (!can(v, "payslips")) return { ok: false, message: NO_PAGE };
    if (isDemo()) return { ok: false, message: "Demo mode." };
    const sb = serverClient();
    const { data } = await sb.from("payslips").select("id, status, skip_keys").eq("id", payslipId).maybeSingle();
    if (!data) return { ok: false, message: "Payslip not found." };
    if (data.status !== "draft") return { ok: false, message: "This payslip is approved: add the line on a correction instead." };
    const { error } = await sb.from("payslips").update({ skip_keys: ((data.skip_keys as string[] | null) || []).filter((k) => k !== lineKey) }).eq("id", payslipId);
    revalidatePath(`/a/payroll/${payslipId}`);
    return error ? { ok: false, message: error.message } : { ok: true, message: "It comes back when the payslip refreshes." };
  } catch (e) { return { ok: false, message: (e as Error).message }; }
}
