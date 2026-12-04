"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock as LockIcon, RefreshCw, Trash2, UserPlus } from "lucide-react";
import { addPersonAction, lockLoginAction, refreshStaffAction, removePersonAction, savePagesAction, unlockLoginAction } from "@/app/control-actions";
import { LOCK_CHOICES, type LockChoice, type StaffState } from "@/lib/access";
import type { OtherLock, StaffEntry } from "@/lib/accessData";

type Page = { key: string; label: string; what: string };
const TAG: Record<StaffState, { text: string; cls: string }> = {
  owner: { text: "Owner", cls: "bg-ink text-white" }, on: { text: "HubSpot user", cls: "bg-ok-wash text-ok" }, off: { text: "No pages", cls: "bg-paper text-ink-soft" },
  no_login: { text: "No login yet", cls: "bg-paper text-ink-soft" }, flagged: { text: "Not a HubSpot user", cls: "bg-heart text-white" },
  left: { text: "Left HubSpot: access off", cls: "bg-heart text-white" }, locked: { text: "Locked", cls: "bg-heart text-white" },
  added: { text: "Added by hand", cls: "bg-paper text-ink" }
};
const ago = (iso: string | null) => { if (!iso) return "Never signed in"; const d = Math.floor((Date.now() - Date.parse(iso)) / 86400e3); return `Last signed in ${d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`}`; };
const until = (iso: string | null) => (iso ? `until ${new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" })}` : "until someone unlocks it");

/** Control (owners only): each person's pages as tick boxes, a lock on any login, and the logins that are locked now. */
export function ControlPanel({ staff, others, pages, feed }: { staff: StaffEntry[]; others: OtherLock[]; pages: Page[]; feed: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const say = (r: { ok: boolean; message: string }) => { setMsg({ ok: r.ok, text: r.message }); if (r.ok) router.refresh(); };
  const attention = staff.filter((s) => s.state === "flagged").length;
  return (
    <div className="space-y-4">
      {feed && <p role="alert" className="rounded-2xl border border-heart/30 bg-heart-wash px-4 py-3 text-body font-semibold text-heart">{feed}</p>}
      {attention > 0 && <p className="rounded-2xl border border-heart/30 bg-heart-wash px-4 py-3 text-body"><b>{attention} login{attention === 1 ? "" : "s"} HubSpot doesn&apos;t know</b> still {attention === 1 ? "has" : "have"} access (first in the list). Nothing was taken away: untick their pages or lock them if they shouldn&apos;t be here.</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-2xl px-4 py-3 text-body font-semibold ${msg.ok ? "bg-ok-wash text-ok" : "bg-heart-wash text-heart"}`}>{msg.text}</p>}
      <section className="panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lead font-extrabold">People</h2>
          <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" disabled={pending} onClick={() => start(async () => say(await refreshStaffAction()))}><RefreshCw size={15} />{pending ? "Reading HubSpot…" : "Read HubSpot now"}</button>
        </div>
        <ul className="space-y-3">{staff.map((s) => <Person key={s.email} s={s} pages={pages} say={say} />)}</ul>
      </section>
      <AddPerson pages={pages} say={say} />
      <LockAny say={say} />
      {others.length > 0 && (
        <section className="panel p-4">
          <h2 className="mb-3 text-lead font-extrabold">Other locked logins</h2>
          <ul className="space-y-2">{others.map((o) => (
            <li key={o.userId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-paper px-3.5 py-3">
              <span className="text-body"><b>{o.email || "Unknown login"}</b>{o.role ? ` (${o.role})` : ""}: locked {until(o.lock.until)}{o.lock.reason ? `. ${o.lock.reason}` : ""}{o.lock.locked_by ? `, by ${o.lock.locked_by}` : ""}</span>
              <Unlock userId={o.userId} say={say} />
            </li>))}</ul>
        </section>
      )}
    </div>
  );
}

function Unlock({ userId, say }: { userId: string; say: (r: { ok: boolean; message: string }) => void }) {
  const [pending, start] = useTransition();
  return <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" disabled={pending} onClick={() => start(async () => say(await unlockLoginAction(userId)))}>{pending ? "Unlocking…" : "Unlock"}</button>;
}

function LockForm({ email, name, say, done }: { email: string; name: string; say: (r: { ok: boolean; message: string }) => void; done: () => void }) {
  const [choice, setChoice] = useState<LockChoice>("day"), [date, setDate] = useState(""), [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="mt-3 rounded-xl border border-line bg-white p-3">
      <p className="text-body font-bold">Lock {name}&apos;s login</p>
      <p className="text-small text-ink-soft">They&apos;re turned away at once, open sessions end, and their phone stops getting notifications. Their pages and history are kept.</p>
      <div className="mt-2 flex flex-wrap gap-2">{LOCK_CHOICES.map((c) => <button key={c.key} type="button" onClick={() => setChoice(c.key)} className={`rounded-full border px-3 py-1.5 text-small font-bold ${choice === c.key ? "border-ink bg-ink text-white" : "border-line bg-white text-ink"}`}>{c.label}</button>)}</div>
      {choice === "date" && <label className="mt-2 block"><span className="label">Opens again on</span><input type="date" className="field-sm w-auto" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
      <label className="mt-2 block"><span className="label">Why (only you and Sean see this)</span><input type="text" className="field" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-ink" disabled={pending || (choice === "date" && !date)} onClick={() => start(async () => { const r = await lockLoginAction(email, choice, date, reason); say(r); if (r.ok) done(); })}><LockIcon size={16} />{pending ? "Locking…" : "Lock now"}</button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={done}>Leave it</button>
      </div>
    </div>
  );
}

function Person({ s, pages, say }: { s: StaffEntry; pages: Page[]; say: (r: { ok: boolean; message: string }) => void }) {
  const [ticked, setTicked] = useState<string[]>(s.saved), [locking, setLocking] = useState(false);
  const [pending, start] = useTransition();
  const [removing, setRemoving] = useState(false);
  const tag = s.tag ? { ...TAG[s.state], text: s.tag } : TAG[s.state], owner = s.state === "owner", changed = [...ticked].sort().join() !== [...s.saved].sort().join();
  const office = ticked.some((k) => k !== "my_sales");
  const toggle = (k: string) => setTicked((t) => (t.includes(k) ? t.filter((x) => x !== k) : [...t, k]));
  const locked = s.state === "locked" || !!s.lock;
  return (
    <li className={`rounded-2xl border px-3.5 py-3 ${s.state === "flagged" || s.state === "left" || s.state === "locked" ? "border-heart/30 bg-heart-wash" : "border-line bg-paper"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-body font-bold">{s.name} <span className={`ml-1 inline-block rounded-full px-2.5 py-0.5 align-middle text-caption font-bold ${tag.cls}`}>{tag.text}</span></p>
          <p className="break-all text-small text-ink-soft">{s.email}{s.userId ? ` · ${ago(s.lastSignIn)}` : ""}</p>
          {locked && <p className="mt-1 text-small font-semibold text-heart">{s.lock ? `Locked ${until(s.lock.until)}${s.lock.reason ? `: ${s.lock.reason}` : ""}${s.lock.locked_by ? ` (by ${s.lock.locked_by})` : ""}` : `Banned in Supabase ${until(s.bannedUntil)}. Lift it there, or lock and unlock here.`}</p>}
          {s.state === "left" && <p className="mt-1 text-small text-ink-soft">No longer a HubSpot user, so their pages are off{s.lock ? " and the login is locked" : ""}. It comes back by itself if they&apos;re added to HubSpot again.</p>}
          {s.state === "flagged" && <p className="mt-1 text-small text-ink-soft">HubSpot has never had this email as a user (a shared login, or someone outside HubSpot). It keeps the pages below until you change them. Press Keep if they belong here.</p>}
        </div>
        {!owner && <div className="flex flex-wrap gap-2">
          {s.state === "flagged" && <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" disabled={pending} onClick={() => start(async () => say(await addPersonAction(s.email, s.name, null)))}><Check size={15} />Keep</button>}
          {s.userId && (s.lock ? <Unlock userId={s.userId} say={say} /> : !locking && <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" onClick={() => { setLocking(true); setRemoving(false); }}><LockIcon size={15} />Lock</button>)}
          {!removing && (s.userId || !s.inHubspot) && <button type="button" className="btn-danger h-9 min-h-0 px-3 text-small" onClick={() => { setRemoving(true); setLocking(false); }}><Trash2 size={15} />Remove</button>}
        </div>}
      </div>
      {owner ? <p className="mt-2 text-small text-ink-soft">Every page, and Control. Set in the code, so it can&apos;t be changed or locked from here.</p> : (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Pages for ${s.name}`}>
            {pages.map((p) => { const on = ticked.includes(p.key), dim = p.key === "my_sales" && office; return (
              <label key={p.key} title={p.what} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-small font-semibold ${on && !dim ? "border-lav bg-white text-ink ring-2 ring-lav/20" : "border-line bg-white text-ink-soft"} ${dim ? "opacity-50" : ""}`}>
                <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => toggle(p.key)} />{p.label}
              </label>); })}
          </div>
          {office && ticked.includes("my_sales") && <p className="mt-1.5 text-caption text-ink-soft">My sales is for people with no office pages. With office pages they use Sales instead.</p>}
          {s.state === "left" && s.saved.length > 0 && <p className="mt-1.5 text-caption text-ink-soft">These are kept for if they come back. They can&apos;t open anything now.</p>}
          {changed && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ink h-10 min-h-0" disabled={pending} onClick={() => start(async () => say(await savePagesAction(s.email, ticked)))}>{pending ? "Saving…" : !s.userId && ticked.length ? "Save and make their login" : "Save pages"}</button>
              <button type="button" className="btn-ghost h-10 min-h-0" disabled={pending} onClick={() => setTicked(s.saved)}>Undo</button>
              {!s.userId && ticked.length > 0 && <span className="text-caption text-ink-soft">They&apos;ll get a sign-in email at {s.email}.</span>}
            </div>
          )}
          {locking && <LockForm email={s.email} name={s.name} say={say} done={() => setLocking(false)} />}
          {removing && (
            <div className="mt-3 rounded-xl border border-heart/30 bg-white p-3">
              <p className="text-body font-bold">Remove {s.name}?</p>
              <p className="text-small text-ink-soft">{s.userId ? "Their login is deleted and their pages go. This can't be undone, but you can add them again and they'd get a new login." : "They come off this list."} What they did stays in the log.{s.inHubspot ? " They're still a HubSpot user, so they stay on the list with no pages." : ""}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn-danger" disabled={pending} onClick={() => start(async () => { const r = await removePersonAction(s.email); say(r); if (r.ok) setRemoving(false); })}><Trash2 size={16} />{pending ? "Removing…" : "Remove"}</button>
                <button type="button" className="btn-ghost" disabled={pending} onClick={() => setRemoving(false)}>Leave it</button>
              </div>
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** Add someone who isn't a HubSpot user: name, email, their pages. A page makes their login and emails them a sign-in code. */
function AddPerson({ pages, say }: { pages: Page[]; say: (r: { ok: boolean; message: string }) => void }) {
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [ticked, setTicked] = useState<string[]>([]);
  const [pending, start] = useTransition();
  const office = ticked.some((k) => k !== "my_sales"), ready = /^\S+@\S+\.\S+$/.test(email.trim()) && name.trim().length > 1;
  const toggle = (k: string) => setTicked((t) => (t.includes(k) ? t.filter((x) => x !== k) : [...t, k]));
  return (
    <section className="panel p-4">
      <h2 className="text-lead font-extrabold">Add a person</h2>
      <p className="text-body text-ink-soft">For someone who isn&apos;t a HubSpot user. HubSpot users appear above by themselves.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className="min-w-0 flex-1 basis-48"><span className="label">Name</span><input type="text" className="field" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="First and last name" /></label>
        <label className="min-w-0 flex-1 basis-64"><span className="label">Email they&apos;ll sign in with</span><input type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@dogwiseacademy.com" /></label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Pages for the new person">
        {pages.map((p) => { const on = ticked.includes(p.key), dim = p.key === "my_sales" && office; return (
          <label key={p.key} title={p.what} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-small font-semibold ${on && !dim ? "border-lav bg-white text-ink ring-2 ring-lav/20" : "border-line bg-white text-ink-soft"} ${dim ? "opacity-50" : ""}`}>
            <input type="checkbox" className="h-4 w-4" checked={on} onChange={() => toggle(p.key)} />{p.label}
          </label>); })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ink" disabled={pending || !ready} onClick={() => start(async () => { const r = await addPersonAction(email, name, ticked); say(r); if (r.ok) { setName(""); setEmail(""); setTicked([]); } })}><UserPlus size={16} />{pending ? "Adding…" : ticked.length ? "Add and make their login" : "Add"}</button>
        {ticked.length > 0 && ready && <span className="text-caption text-ink-soft">They&apos;ll get a sign-in email at {email.trim()}.</span>}
      </div>
    </section>
  );
}

/** Lock a login that isn't staff: a trainer or a client, by the email they sign in with. */
function LockAny({ say }: { say: (r: { ok: boolean; message: string }) => void }) {
  const [email, setEmail] = useState(""), [open, setOpen] = useState(false);
  return (
    <section className="panel p-4">
      <h2 className="text-lead font-extrabold">Lock a trainer&apos;s or client&apos;s login</h2>
      <p className="text-body text-ink-soft">By the email they sign in with. Their dogs, chats, forms and pay history all stay.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 basis-64"><span className="label">Sign-in email</span><input type="email" className="field" value={email} onChange={(e) => { setEmail(e.target.value); setOpen(false); }} placeholder="name@example.com" /></label>
        {!open && <button type="button" className="btn-ghost" disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onClick={() => setOpen(true)}><LockIcon size={16} />Lock…</button>}
      </div>
      {open && <LockForm email={email.trim()} name={email.trim()} say={say} done={() => setOpen(false)} />}
    </section>
  );
}
