"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ExternalLink, LifeBuoy, RefreshCw } from "lucide-react";
import { closeCaseAction, openCaseAction, refreshCasesAction, updateCaseAction } from "@/app/case-actions";
import { CaseRow, PRIORITIES, REASONS, RESOLUTIONS, SOURCES, STAGES, aboutOf, nice, openDays, overdue, seanDays, ticketUrl } from "@/lib/caseRules";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }) : "");
const days = (n: number) => (n ? `${n} day${n === 1 ? "" : "s"}` : "today");
const chipCls = (on: boolean) => `min-h-[36px] rounded-full border px-3 text-small ${on ? "border-ink bg-ink text-white" : "border-line bg-white text-ink-soft"}`;

/** The pills that say where a case stands. Plain (no state), so lists can use it too. */
export function CaseChips({ c }: { c: CaseRow }) {
  const late = overdue(c);
  const pill = (text: string, cls: string) => <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-semibold ${cls}`}>{text}</span>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {c.for_sean && c.open && pill(`With Sean · ${days(seanDays(c))}`, "bg-heart text-white")}
      {!c.open && pill(`Closed${c.resolution ? ` · ${c.resolution}` : ""}`, "border border-line bg-white text-ink-soft")}
      {aboutOf(c) && pill(aboutOf(c), "bg-paper text-ink-soft")}
      {c.open && pill(nice(c.stage) || "No stage set", c.stage ? "bg-biscuit-wash text-warn" : "bg-heart-wash text-heart")}
      {c.open && (c.priority === "URGENT" || c.priority === "HIGH") && pill(nice(c.priority), c.priority === "URGENT" ? "bg-heart-wash text-heart" : "bg-biscuit-wash text-warn")}
      {late && pill(`Quiet ${days(late.quiet)}`, "bg-heart-wash text-heart")}
    </span>
  );
}

/** One open case: where it's at, a line on the log, to or from Sean, close. Every change is saved on the HubSpot ticket
 *  straight away, so HubSpot and the app always say the same thing. Admins. */
export function CaseBody({ c, bookingId, chips = true }: { c: CaseRow; bookingId?: string | null; chips?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(""), [closing, setClosing] = useState(false), [resolution, setResolution] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const bid = bookingId ?? c.booking_id;
  const run = (go: () => Promise<{ ok: boolean; message: string }>, clear = false) => start(async () => {
    const r = await go(); setMsg({ ok: r.ok, text: r.message });
    if (r.ok && clear) { setText(""); setClosing(false); setResolution(""); }
    router.refresh();
  });
  const set = (o: { stage?: string; priority?: string; reason?: string }) => run(() => updateCaseAction(c.ticket_id, o, bid));
  const pick = (label: string, value: string, list: string[], onPick: (v: string) => void, empty: string) => (
    <label className="min-w-0 flex-1 basis-40 text-caption font-semibold text-ink-soft">{label}
      <select value={value} disabled={pending} onChange={(e) => e.target.value && onPick(e.target.value)} className="field-sm mt-1">
        {!list.includes(value) && <option value={value}>{value ? nice(value) : empty}</option>}
        {list.map((v) => <option key={v} value={v}>{nice(v)}</option>)}
      </select>
    </label>
  );
  if (!c.open) return (
    <div className="text-body">
      <p className="text-ink-soft">Closed {day(c.closed_at)}{c.resolution ? `: ${c.resolution}` : ""}. To reopen it, open the ticket in HubSpot and set it back to Open: it shows here again.</p>
      <a href={ticketUrl(c.ticket_id)} target="_blank" rel="noopener" className="mt-1 inline-flex items-center gap-1 text-small font-semibold underline">Open in HubSpot<ExternalLink size={13} /></a>
    </div>
  );
  return (
    <div>
      <div className={`flex flex-wrap items-start gap-2 ${chips ? "justify-between" : "justify-end"}`}>
        {chips && <CaseChips c={c} />}
        <a href={ticketUrl(c.ticket_id)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-small font-semibold text-ink-soft underline">Open in HubSpot<ExternalLink size={13} /></a>
      </div>
      <p className="mt-1.5 text-small text-ink-soft">{[c.trainer ? `Trainer: ${c.trainer}` : "", `Opened ${day(c.created_at)}${c.opened_by ? ` by ${c.opened_by}` : ""}`, openDays(c) ? `open ${days(openDays(c))}` : ""].filter(Boolean).join(" · ")}</p>
      {c.next_step && <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-body"><b>Next step:</b> {c.next_step}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {pick("Where it's at", c.stage || "", STAGES, (v) => set({ stage: v }), "Not set")}
        {pick("How urgent", c.priority || "", PRIORITIES, (v) => set({ priority: v }), "Not set")}
        {pick("What it's about", c.reason || "", REASONS, (v) => set({ reason: v }), "Not set")}
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="field mt-3" placeholder={c.for_sean ? "What's new, or what Sean decided" : "What's new (e.g. Called again, no answer, left a voicemail. Next step: try Friday)"} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending || text.trim().length < 3} onClick={() => run(() => updateCaseAction(c.ticket_id, { note: text }, bid), true)} className="btn-ink h-10 min-h-0 px-4 text-small">{pending ? "Saving to HubSpot…" : "Add to the log"}</button>
        {c.for_sean
          ? <button type="button" disabled={pending || text.trim().length < 3} onClick={() => run(() => updateCaseAction(c.ticket_id, { note: text, sean: false }, bid), true)} className="btn-ghost h-10 min-h-0 px-4 text-small" title="Write what Sean decided first">Sean has decided</button>
          : <button type="button" disabled={pending} onClick={() => run(() => updateCaseAction(c.ticket_id, { note: text, sean: true }, bid), true)} className="btn-ghost h-10 min-h-0 px-4 text-small">Pass to Sean</button>}
        <button type="button" disabled={pending} onClick={() => setClosing((x) => !x)} aria-expanded={closing} className="btn-ghost h-10 min-h-0 px-4 text-small">Close the case</button>
      </div>
      {closing && (
        <div className="mt-2 rounded-xl border border-line bg-paper/60 p-3">
          <p className="mb-1 text-caption font-semibold text-ink-soft">How did it end? (optional)</p>
          <div className="flex flex-wrap gap-1.5">{RESOLUTIONS.map((r) => <button key={r} type="button" onClick={() => setResolution(resolution === r ? "" : r)} aria-pressed={resolution === r} className={chipCls(resolution === r)}>{r}</button>)}</div>
          <button type="button" disabled={pending} onClick={() => run(() => closeCaseAction(c.ticket_id, resolution, text, bid), true)} className="btn-ink mt-2 h-10 min-h-0 px-4 text-small">{pending ? "Closing in HubSpot…" : "Close it now"}</button>
          <span className="ml-2 text-caption text-ink-faint">Anything written above goes on the log as the last line.</span>
        </div>
      )}
      {msg && <p role="status" className={`mt-2 text-small font-semibold ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</p>}
      {c.content && (
        <details className="mt-3">
          <summary className="cursor-pointer text-small font-semibold text-ink-soft underline">The whole log</summary>
          <p className="mt-2 max-h-96 overflow-y-auto whitespace-pre-line rounded-xl border border-line bg-white p-3 text-small leading-relaxed">{c.content}</p>
        </details>
      )}
    </div>
  );
}

/** Opens a case from the dog's page: a HubSpot ticket with the dog, trainer, program and what's been paid filled in. */
export function NewCase({ bookingId, dog, flagged, startOpen = false }: { bookingId: string; dog: string; flagged: boolean; startOpen?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(startOpen);
  const [reason, setReason] = useState(""), [priority, setPriority] = useState("MEDIUM"), [source, setSource] = useState(""), [what, setWhat] = useState("");
  const [forSean, setForSean] = useState(false), [qa, setQa] = useState(!flagged);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => setOpen(true)} className="btn-ghost h-10 min-h-0 px-4 text-small">Open a case</button>
      <span className="text-small text-ink-soft">A complaint, a refund ask, a follow-up that isn&apos;t happening: anything that needs following until it&apos;s settled.</span>
      {msg && <p role="status" className={`w-full text-small font-semibold ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</p>}
    </div>
  );
  const send = () => start(async () => {
    const r = await openCaseAction(bookingId, { reason, priority, what, source, forSean, qa });
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok || r.ticketId) { setOpen(false); setWhat(""); router.refresh(); }
  });
  return (
    <div>
      <p className="mb-1 text-caption font-semibold text-ink-soft">What&apos;s it about?</p>
      <div className="flex flex-wrap gap-1.5">{REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} aria-pressed={reason === r} className={chipCls(reason === r)}>{nice(r)}</button>)}</div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div><p className="mb-1 text-caption font-semibold text-ink-soft">How urgent?</p><div className="flex flex-wrap gap-1.5">{PRIORITIES.map((p) => <button key={p} type="button" onClick={() => setPriority(p)} aria-pressed={priority === p} className={chipCls(priority === p)}>{nice(p)}</button>)}</div></div>
        <label className="text-caption font-semibold text-ink-soft">How did it come in?
          <select value={source} onChange={(e) => setSource(e.target.value)} className="field-sm mt-1 w-auto min-w-[9rem]"><option value="">Not sure</option>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
      </div>
      <textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={5} className="field mt-3" placeholder={`What happened, what you've done, and the next step. (${dog}'s trainer, program, dates and what's been paid are added for you.)`} />
      <label className="mt-2 flex min-h-[40px] items-center gap-2 text-small"><input type="checkbox" checked={forSean} onChange={(e) => setForSean(e.target.checked)} className="h-5 w-5 accent-[#281870]" />Needs Sean (a refund, discount or credit, a legal threat, the client asking for the owner)</label>
      {!flagged && <label className="flex min-h-[40px] items-center gap-2 text-small"><input type="checkbox" checked={qa} onChange={(e) => setQa(e.target.checked)} className="h-5 w-5 accent-[#281870]" />Stop automated emails to this client while it&apos;s open (QA flag)</label>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending || !reason || what.trim().length < 10} onClick={send} className="btn-ink">{pending ? "Opening in HubSpot…" : "Open the case"}</button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className="btn-ghost">Not now</button>
      </div>
      {msg && <p role="status" className={`mt-2 text-small font-semibold ${msg.ok ? "text-fern" : "text-heart"}`}>{msg.text}</p>}
    </div>
  );
}

/** The dog page's Case panel title, with the icon. */
export function CaseTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="flex items-center gap-2 text-lead font-bold"><LifeBuoy size={18} />{children}</h2>;
}

/** Cases page: read what changed in HubSpot, now. */
export function RefreshCases({ syncedAt, auto = false }: { syncedAt: string | null; auto?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const go = () => start(async () => { const r = await refreshCasesAction(); setMsg(r.message); router.refresh(); });
  // First open (nothing read yet), or the copy is over ten minutes old: read HubSpot without being asked
  useEffect(() => { if (auto) go(); /* once */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="flex flex-wrap items-center gap-2 text-caption text-ink-faint">
      <button type="button" disabled={pending} onClick={go} className="btn-ghost h-9 min-h-0 px-3 text-small"><RefreshCw size={14} className={pending ? "animate-spin" : ""} />{pending ? "Reading HubSpot…" : "Refresh from HubSpot"}</button>
      <span role="status">{msg || (syncedAt ? `Read from HubSpot ${new Date(syncedAt).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET` : "")}</span>
    </span>
  );
}

/** Opens (and scrolls to) the case named in the link: /a/cases#c-123. */
export function OpenHash() {
  useEffect(() => {
    const show = () => { const el = location.hash ? document.getElementById(location.hash.slice(1)) : null; if (el instanceof HTMLDetailsElement) { el.open = true; el.scrollIntoView({ block: "start" }); } };
    show(); window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, []);
  return null;
}
