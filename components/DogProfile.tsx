"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Agreement } from "@/components/Agreement";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ClientCard } from "@/components/ClientCard";
import { contactFrom, telHref } from "@/lib/contactLinks";
import { Check, Circle, CreditCard, FileText, Pencil, Upload } from "lucide-react";
import { Pill } from "@/components/ui";
import { addVaccineFileAction, reviewVaccinesAction, saveProfileAction, setClearedAction, setSlotAction } from "@/app/pretraining-actions";
import { uploadToDrive } from "@/lib/driveUpload";
import { driveView } from "@/lib/chatTypes";
import { Answers, FOOD_KEY, INTAKE_QS, MANAGER_QS, Q, SECTIONS, Section, VACCINES, asked, blank, isMust, mustMissingIn, optionalMissingIn } from "@/lib/pretrainingFields";
import type { Profile } from "@/lib/pretraining";

type Role = "admin" | "trainer" | "client";
type Def = Profile["defs"][string] | undefined;

/** Options for a question: HubSpot's own (label + value) when we have them, otherwise the labels from the form. */
function optionsOf(q: Q, d: Def): { label: string; value: string }[] {
  if (d?.type === "bool") return [{ label: "Yes", value: "true" }, { label: "No", value: "false" }];
  if (d?.options?.length) return d.options;
  if (q.input === "yesno") return [{ label: "Yes", value: "Yes" }, { label: "No", value: "No" }];
  return (q.options || []).map((o) => ({ label: o, value: o }));
}
const isMulti = (q: Q, d: Def) => d?.fieldType === "checkbox" || (!d && q.input === "multi");
const isChoice = (q: Q, d: Def) => !!d?.options?.length || d?.type === "bool" || ["yesno", "select", "multi"].includes(q.input);
const isDate = (q: Q, d: Def) => d?.type === "date" || (!d && q.input === "date");
const asDate = (v: string) => (/^\d{10,}$/.test(v) ? new Date(Number(v)).toISOString().slice(0, 10) : v.slice(0, 10));
function shown(q: Q, d: Def, v: string) {
  if (blank(v)) return "";
  if (isDate(q, d)) { const x = asDate(v); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? new Date(`${x}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : v; }
  if (!isChoice(q, d)) return v;
  const opts = optionsOf(q, d);
  return v.split(";").map((x) => opts.find((o) => o.value === x)?.label || x).join(", ");
}
// What a trainer checks at pickup, at the top of the Dog profile (the full answers fold away below).
const KEY_FACTS: { label: string; keys: string[]; flag?: (v: string) => boolean }[] = [
  { label: "Food", keys: [FOOD_KEY] },
  { label: "Medication", keys: ["is_your_dog_on_any_medication__", "if_so__please_list_the_medication_"] },
  { label: "Medical, allergies, surgery", keys: ["does_your_dog_have_any_allergies_or_medical_conditions_"], flag: (v) => !/^(no|none|n\/a|false)\b/i.test(v) },
  { label: "Ill in the last 7 days", keys: ["has_your_dog_displayed_any_medical_illness_within_the_last_7_days__i_e__coughing__nasal_discharge__"], flag: (v) => !/^(no|none|false)\b/i.test(v) },
  { label: "CPR consent", keys: ["in_the_event_of_a_life_threatening_situation__would_you_give_consent_for_our_trainer_to_perform_cpr"], flag: (v) => /^(no|false)\b/i.test(v) },
  { label: "Aggressive towards adults", keys: ["how_often_does_your_dog_show_aggressive_behaviours_towards_adults_"], flag: (v) => !/^never$/i.test(v) },
  { label: "Aggressive towards children", keys: ["how_often_does_your_dog_show_aggressive_behaviour_towards_children_"], flag: (v) => !/^never$/i.test(v) },
  { label: "Aggressive towards other dogs", keys: ["how_often_does_your_dog_show_aggressive_behaviours_towards_other_dogs_"], flag: (v) => !/^never$/i.test(v) },
  { label: "Aggressive towards other animals", keys: ["how_often_does_your_dog_show_aggressive_behaviour_towards_other_animals_"], flag: (v) => !/^never$/i.test(v) },
  { label: "Vet", keys: ["phone_number_of_veterinary_clinic", "full_address_of_veterinary_clinic"] },
  { label: "Emergency contact", keys: ["emergency_contact_name___number"] }
];
const QBY = new Map(SECTIONS.flatMap((sec) => sec.questions.map((q) => [q.key, q] as const)));

/** Phone numbers in a key fact become tap-to-call links. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(\+?\(?\d[\d\s().-]{8,}\d)/g);
  return <>{parts.map((p, i) => (i % 2 && telHref(p) ? <a key={i} href={telHref(p)!} className="font-semibold text-lav-deep underline">{p}</a> : <span key={i}>{p}</span>))}</>;
}

function KeyFacts({ answers, defs, name }: { answers: Answers; defs: Profile["defs"]; name: string }) {
  const rows = KEY_FACTS.map((f) => {
    const vals = f.keys.map((k) => { const q = QBY.get(k); const v = String((answers as Record<string, unknown>)[k] ?? ""); return q ? shown(q, defs[k], v) : v; }).map((v) => v.trim()).filter(Boolean);
    const value = vals.join(" · ");
    return { label: f.label, value, flag: !!value && !!f.flag?.(vals[0] || "") };
  });
  return (
    <section className="panel overflow-hidden" aria-labelledby="facts-title">
      <h2 id="facts-title" className="border-b border-line bg-paper/60 px-4 py-3 text-lead font-extrabold">Key facts for pickup</h2>
      <dl className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className={`grid grid-cols-[minmax(0,40%)_1fr] gap-3 px-4 py-2.5 text-body ${r.flag ? "bg-heart-wash" : ""}`}>
            <dt className={`font-semibold ${r.flag ? "text-heart" : "text-ink-soft"}`}>{r.label}</dt>
            <dd className={r.value ? (r.flag ? "font-semibold text-heart" : "") : "text-ink-faint"}>{r.value ? <Linkified text={r.value} /> : "Not answered yet"}</dd>
          </div>
        ))}
      </dl>
      <p className="px-4 py-2.5 text-caption text-ink-faint">From {name}&apos;s owner. Red means check it with the owner at pickup.</p>
    </section>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function DogProfile({ chatId, role, edit, open, profile, dogId, base, dogLink }: { chatId: string; role: Role; edit: boolean; open: boolean; profile: Profile; dogId: string; base: string; dogLink?: string }) {
  const dog = profile.dogs.find((d) => d.booking.id === dogId) || profile.dogs[0];
  const many = profile.dogs.length > 1;
  const items = dog.ready.items.filter((i) => role !== "client" || i.who === "client");
  const left = dog.cleared ? [] : items.filter((i) => !i.done);
  const answersFor = (s: Section) => (s.scope === "client" ? profile.client : dog.answers);
  // Links to a section (from the checklist) open the folded-away answers first
  useEffect(() => {
    const reveal = () => { const el = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null; const d = el?.closest("details"); if (d && !d.open) { d.open = true; el!.scrollIntoView({ block: "start" }); } };
    reveal(); window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return (
    <div className="space-y-4">
      {many && (
        <nav className="flex flex-wrap gap-2" aria-label="Dogs">
          {profile.dogs.map((d) => (
            <Link key={d.booking.id} prefetch={false} href={dogLink ? dogLink.replace("{id}", d.booking.id) : `${base}?dog=${d.booking.id}`} className={`rounded-full px-3.5 py-1.5 text-body font-semibold ${d.booking.id === dog.booking.id ? "bg-ink text-white" : "border border-line bg-white"}`}>
              {d.name} {!d.ready.ready && <span className="ml-1 rounded-full bg-heart px-1.5 text-micro text-white">{d.ready.missing.filter((i) => role !== "client" || i.who === "client").length}</span>}
            </Link>
          ))}
        </nav>
      )}

      {role !== "client" && <ClientCard c={contactFrom(profile.client, String((dog.booking as { client_name?: string }).client_name || ""))} dogs={profile.dogs.map((d) => d.name).filter(Boolean).join(" & ")} chatHref={`/${role === "admin" ? "a" : "t"}/chats/${chatId}`} />}
      {role === "trainer" && <KeyFacts answers={{ ...profile.client, ...dog.answers }} defs={profile.defs} name={dog.name} />}
      <section className={`panel p-4 ${left.length ? "" : "border-fern bg-mint-wash"}`} aria-labelledby="ready-title">
        <h2 id="ready-title" className="text-lead font-extrabold">{left.length ? `${left.length} thing${left.length > 1 ? "s" : ""} left before training` : `${dog.name} is ready for training`}</h2>
        {dog.cleared && role !== "client" && <p className="text-small font-semibold text-fern">Marked OK to start by {dog.cleared.by}{dog.cleared.at ? `, ${when(dog.cleared.at)}` : ""}. The client isn&apos;t asked for anything more.</p>}
        <p className="mb-3 text-small text-ink-soft">{dog.name} starts {new Date(`${dog.booking.start_date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}{role !== "client" && dog.booking.trainers?.name ? ` with ${dog.booking.trainers.name}` : ""}.</p>
        <ul className="space-y-1.5">
          {items.map((i) => (
            <li key={i.key} className="flex items-start gap-2 text-body">
              {i.done ? <Check size={18} className="mt-0.5 shrink-0 text-fern" aria-label="Done" /> : <Circle size={18} className={`mt-0.5 shrink-0 ${dog.cleared ? "text-ink-faint" : "text-heart"}`} aria-label={dog.cleared ? "Not needed" : "To do"} />}
              <span>{i.section && !i.done ? <a href={`#${i.section}`} className="font-semibold underline">{i.label}</a> : <span className={i.done ? "text-ink-soft" : "font-semibold"}>{i.label}</span>}{i.detail && <span className="text-ink-soft">: {i.detail}</span>}{role !== "client" && i.who === "admin" && <span className="text-caption text-ink-faint"> (team)</span>}</span>
            </li>
          ))}
        </ul>
        {!dog.cleared && dog.ready.optional > 0 && (
          <p className="mt-3 text-small text-ink-soft">
            {role === "client"
              ? `There ${dog.ready.optional > 1 ? `are also ${dog.ready.optional} optional questions` : "is also 1 optional question"}. They help your trainer get to know ${dog.name}.`
              : `Also ${dog.ready.optional} optional question${dog.ready.optional > 1 ? "s" : ""} unanswered. They don't hold up the start.`}
          </p>
        )}
        {profile.balanceLink && (role === "client"
          ? <a href={profile.balanceLink} target="_blank" rel="noopener" className="btn-ink mt-4 w-full"><CreditCard size={18} />Pay the remaining balance</a>
          : <p className="mt-3 text-small text-ink-soft">Balance link: <a href={profile.balanceLink} target="_blank" rel="noopener" className="underline">open</a> (clears when the link is removed in HubSpot)</p>)}
        {role === "trainer" && dog.changedSinceStart && <p className="mt-3 rounded-xl bg-biscuit-wash p-2.5 text-small font-semibold text-warn">The client changed some answers after pickup: look for &ldquo;updated&rdquo; below.</p>}
      </section>

      {role === "admin" && <KeyFacts answers={{ ...profile.client, ...dog.answers }} defs={profile.defs} name={dog.name} />}
      {role === "admin" && <AdminBits chatId={chatId} profile={profile} dog={dog} />}
      {role === "admin" && (dog.cleared || dog.ready.missing.length > 0) && <ClearButton chatId={chatId} bookingId={dog.booking.id} cleared={!!dog.cleared} />}

      <Vaccines chatId={chatId} role={role} edit={edit && open} dog={dog} dealYes={profile.deal.vaccines_in_order_} />

      {role === "trainer" ? (
        <details className="group" open={!!dog.changedSinceStart}>
          <summary className="panel flex cursor-pointer list-none items-center justify-between px-4 py-3.5 font-bold">All the owner&apos;s answers<span className="text-small font-semibold text-ink-soft group-open:hidden">Show</span><span className="hidden text-small font-semibold text-ink-soft group-open:inline">Hide</span></summary>
          <div className="mt-4 space-y-4">
            {SECTIONS.map((s) => (
              <SectionCard key={s.id} chatId={chatId} bookingId={dog.booking.id} section={s} answers={answersFor(s)} defs={profile.defs} edit={edit && open} changes={dog.changes} shared={many && s.scope === "client"} role={role} />
            ))}
          </div>
        </details>
      ) : <>{SECTIONS.filter((s) => s.id !== "agreement").map((s) => (
        <SectionCard key={s.id} chatId={chatId} bookingId={dog.booking.id} section={s} answers={answersFor(s)} defs={profile.defs} edit={edit && open} changes={dog.changes} shared={many && s.scope === "client"} role={role} />
      ))}
        {(() => { const ag = SECTIONS.find((s) => s.id === "agreement")!; return <Agreement signed={String(answersFor(ag).signature ?? "")} canEdit={edit && open} onSave={(v) => saveProfileAction(chatId, dog.booking.id, v)} />; })()}
      </>}
      {role === "client" && <p className="text-center text-small text-ink-faint">Questions? Ask in the chat, or email info@dogwiseacademy.com.</p>}
    </div>
  );
}

function ClearButton({ chatId, bookingId, cleared }: { chatId: string; bookingId: string; cleared: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const click = () => {
    if (!cleared && !window.confirm("Mark this dog OK to start? The client won't be asked for anything more, and no \"Not ready\" incident will open. HubSpot isn't changed.")) return;
    start(async () => { const r = await setClearedAction(chatId, bookingId, !cleared); setMsg(r.message); router.refresh(); });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={cleared ? "btn-ghost" : "btn-ink"} disabled={pending} onClick={click}>{cleared ? "Undo OK to start" : "OK to start: stop asking the client"}</button>
      {msg && <span role="status" className="text-small font-semibold">{msg}</span>}
    </div>
  );
}

function AdminBits({ chatId, profile, dog }: { chatId: string; profile: Profile; dog: Profile["dogs"][number] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const names = ["k9___dog_name", "dog_2_name", "dog_3_name", "dog_4_name"].map((k) => String(profile.deal[k] || ""));
  const contacts = String(profile.deal.__contacts || "").split(";").filter(Boolean);
  const all = { ...dog.answers, ...profile.client };
  const intakeLost = contacts.length <= 1 && MANAGER_QS().some((q) => !blank(dog.answers[q.key])) && INTAKE_QS().filter((q) => q.key !== "phone").every((q) => blank(all[q.key]));
  return (
    <section className="panel space-y-2 p-4 text-small text-ink-soft">
      <p>
        {profile.syncedAt ? `From HubSpot, checked ${new Date(profile.syncedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : "Not read from HubSpot yet."}
        {" "}<a className="underline" href={`https://app.hubspot.com/contacts/21869370/record/0-3/${profile.dealId}`} target="_blank" rel="noopener">Deal</a>
        {profile.contactId && <> · <a className="underline" href={`https://app.hubspot.com/contacts/21869370/record/0-1/${profile.contactId}`} target="_blank" rel="noopener">Contact</a></>}
      </p>
      {contacts.length > 1 && (
        <p className="font-semibold text-warn">This deal has {contacts.length} contacts in HubSpot ({contacts.map((id, i) => <span key={id}>{i ? ", " : ""}<a className="underline" href={`https://app.hubspot.com/contacts/21869370/record/0-1/${id}`} target="_blank" rel="noopener">{id}</a></span>)}). The app fills gaps from all of them, but please merge them in HubSpot.</p>
      )}
      {intakeLost && (
        <p className="font-semibold text-warn">The Client manager answers are here but none of the intake answers. The intake form was probably submitted without the client&apos;s email, so HubSpot made a second contact. Search HubSpot for {dog.booking.client_name} and merge that contact into this one: the answers then show here within 30 minutes.</p>
      )}
      {profile.syncError && <p className="font-semibold text-heart">{profile.syncError}{profile.pendingCount ? ` (${profile.pendingCount} answer${profile.pendingCount > 1 ? "s" : ""} waiting)` : ""}</p>}
      {profile.dogs.length > 1 && (
        <label className="flex flex-wrap items-center gap-2">
          <span>This booking is dog</span>
          <select className="field w-auto py-1.5" value={dog.slot} disabled={pending} onChange={(e) => start(async () => { const r = await setSlotAction(chatId, dog.booking.id, Number(e.target.value)); setMsg(r.ok ? "" : r.message); router.refresh(); })}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}{names[n - 1] ? `: ${names[n - 1]}` : ""}</option>)}
          </select>
          <span>on the deal{dog.slot === 1 ? " (answers saved on the HubSpot contact)" : " (answers kept in the app)"}{dog.slotSetBy ? `, set by ${dog.slotSetBy}` : ""}.</span>
          {msg && <span role="alert" className="text-heart">{msg}</span>}
        </label>
      )}
    </section>
  );
}

function Vaccines({ chatId, role, edit, dog, dealYes }: { chatId: string; role: Role; edit: boolean; dog: Profile["dogs"][number]; dealYes: string | null | undefined }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  // The app's check of the records (lib/vaccineCheck.ts): what it thinks is missing starts ticked, for the admin to confirm or change
  const ai = role === "admin" ? dog.vaccines.ai : undefined;
  const [miss, setMiss] = useState<string[]>(dog.vaccine.missing?.length ? dog.vaccine.missing : dog.vaccines.status === "review" && ai?.verdict === "missing" ? ai.missing : []);
  const [checking, setChecking] = useState(false);
  const canRead = dog.files.length > 0; // app uploads, and the HubSpot form's (read through HubSpot's Files API)
  const recheck = async () => {
    setChecking(true); setMsg("");
    try { const r = await fetch("/api/ai/vaccines", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingId: dog.booking.id }) }); const d = await r.json().catch(() => ({})); setMsg(d.message || "Couldn't check just now."); router.refresh(); }
    catch { setMsg("Couldn't check just now."); }
    setChecking(false);
  };
  const dayOf = (iso?: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
  const file = useRef<HTMLInputElement>(null);
  const upload = async (f: File) => {
    setMsg(""); setBusy("Uploading…");
    try {
      const r = await fetch("/api/pretraining/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId, bookingId: dog.booking.id, name: f.name, type: f.type, size: f.size }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Couldn't start the upload.");
      await uploadToDrive(f, d.uploadUrl, (sent) => setBusy(`Uploading… ${Math.round((sent / f.size) * 100)}%`), (note) => note && setBusy(note));
      setBusy("Finishing…");
      const a = await addVaccineFileAction(chatId, dog.booking.id, d.storedName, f.name);
      setMsg(a.message); router.refresh();
    } catch (e) { setMsg((e as Error).message); }
    setBusy("");
  };
  const review = (ok: boolean) => start(async () => { const r = await reviewVaccinesAction(chatId, dog.booking.id, ok, ok ? [] : miss); setMsg(r.message); router.refresh(); });
  return (
    <section id="vaccines" className="panel p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-lead font-extrabold">Vaccines</h2>
        <Pill tone={dog.vaccine.ok ? "mint" : "heart"}>{dog.vaccine.ok ? "Approved" : "Not approved yet"}</Pill>
      </div>
      <p className="text-body text-ink-soft">{dog.vaccine.label}{dog.vaccines.reviewedBy && role === "admin" ? ` (checked by ${dog.vaccines.reviewedBy}${dog.vaccines.reviewedAt ? `, ${when(dog.vaccines.reviewedAt)}` : ""})` : ""}{dog.vaccine.ok && /^(yes|true)$/i.test(String(dealYes || "")) && !dog.vaccines.status && role === "admin" ? " (ticked in HubSpot)" : ""}</p>
      {dog.files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {dog.files.map((f) => (
            <li key={f.id}><a href={f.source === "hubspot" ? f.id : driveView(f.id)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-body font-semibold underline"><FileText size={15} />{f.name}</a>{f.at && <span className="text-caption text-ink-faint"> {when(f.at)}{role !== "client" ? `, ${f.by}` : ""}</span>}</li>
          ))}
        </ul>
      )}
      {edit && (
        <div className="mt-3">
          <input ref={file} type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => file.current?.click()}><Upload size={16} />{busy || (dog.files.length ? "Upload another record" : "Upload the vaccine record")}</button>
          {role === "client" && !dog.vaccine.ok && <p className="mt-1.5 text-caption text-ink-faint">A photo or PDF from your vet showing DHLPP, Bordetella and Rabies.</p>}
        </div>
      )}
      {ai && (
        <div className={`mt-4 rounded-xl p-3 text-body ${ai.verdict === "ok" ? "bg-mint-wash text-fern" : "border border-biscuit bg-biscuit-wash text-warn"}`}>
          <p className="font-bold">{ai.verdict === "ok" ? "The app's check: all three in order for the whole stay" : ai.verdict === "missing" ? "The app's check: something is missing or runs out before the stay ends" : "The app's check: this one needs a person"}</p>
          {ai.lines.length > 0 && <ul className="mt-1.5 space-y-0.5 text-small">{ai.lines.map((l, i) => <li key={i}><b>{l.vaccine}</b>: {l.status === "ok" ? "in order" : l.status === "expired" ? "runs out" : l.status === "missing" ? "not found" : "not sure"}{l.given ? `, given ${dayOf(l.given)}` : ""}{l.validUntil && l.status !== "expired" ? `, valid until ${dayOf(l.validUntil)}` : ""}{l.note ? `. ${l.note}` : ""}</li>)}</ul>}
          {ai.note && <p className="mt-1.5 text-small">{ai.note}</p>}
          <p className="mt-1.5 text-caption">Read by AI from {ai.files} file{ai.files === 1 ? "" : "s"}, {when(ai.at)}. Open the record and look yourself before you confirm.</p>
        </div>
      )}
      {role === "admin" && canRead && <button type="button" className="btn-ghost mt-2 h-9 min-h-0 px-3 text-small" disabled={checking} onClick={recheck}>{checking ? "Reading the records…" : ai ? "Check again with AI" : "Check with AI"}</button>}
      {role === "admin" && (
        <div className="mt-4 rounded-xl bg-paper p-3">
          <p className="mb-2 text-small font-semibold">Check the records</p>
          <div className="mb-3 flex flex-wrap gap-3">
            {VACCINES.map((v) => (
              <label key={v} className="flex items-center gap-1.5 text-body"><input type="checkbox" checked={miss.includes(v)} onChange={(e) => setMiss((m) => (e.target.checked ? [...m, v] : m.filter((x) => x !== v)))} />{v} missing</label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ink" disabled={pending} onClick={() => review(true)}>All OK</button>
            <button type="button" className="btn-ghost" disabled={pending || !miss.length} onClick={() => review(false)}>Save as missing</button>
          </div>
          <p className="mt-2 text-caption text-ink-faint">Updates &ldquo;Vaccines in order?&rdquo; and &ldquo;Missing vaccines&rdquo; on the HubSpot deal. A trainer allowing no rabies: just press All OK.</p>
        </div>
      )}
      {msg && <p role="status" className="mt-2 text-small font-semibold">{msg}</p>}
    </section>
  );
}

function SectionCard({ chatId, bookingId, section, answers, defs, edit, changes, shared, role }: {
  chatId: string; bookingId: string; section: Section; answers: Answers; defs: Profile["defs"]; edit: boolean; changes: Profile["dogs"][number]["changes"]; shared: boolean; role: Role;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [vals, setVals] = useState<Answers>(answers);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const need = mustMissingIn(section.questions, answers).length, opt = optionalMissingIn(section.questions, answers).length, left = need + opt;
  const visible = useMemo(() => section.questions.filter((q) => asked(q, editing ? vals : answers)), [section, vals, answers, editing]);
  const set = (k: string, v: string) => setVals((cur) => ({ ...cur, [k]: v }));
  const save = () => start(async () => {
    const changed = Object.fromEntries(Object.entries(vals).filter(([k, v]) => (answers[k] || "") !== (v || "")));
    const r = Object.keys(changed).length ? await saveProfileAction(chatId, bookingId, changed) : { ok: true, message: "No changes." };
    setMsg(r.message);
    if (r.ok) { setEditing(false); router.refresh(); }
  });
  return (
    <section id={section.id} className="panel p-4" aria-labelledby={`${section.id}-title`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={`${section.id}-title`} className="text-lead font-extrabold">{section.title}{shared && <span className="ml-1.5 text-caption font-normal text-ink-faint">{role === "client" ? "(for all your dogs)" : "(same for every dog on the deal)"}</span>}</h2>
        <div className="flex items-center gap-2">
          {need > 0 && <Pill tone="heart">{need} needed</Pill>}
          {opt > 0 && <Pill tone="line">{opt} optional</Pill>}
          {edit && !editing && <button type="button" className="btn-ghost h-9 min-h-0 px-3 text-small" onClick={() => { setVals(answers); setEditing(true); setMsg(""); }}><Pencil size={14} />{left ? "Answer" : "Edit"}</button>}
        </div>
      </div>
      {editing ? (
        <div className="space-y-4">
          {visible.map((q) => <Field key={q.key} q={q} d={defs[q.key]} value={vals[q.key] || ""} onChange={(v) => set(q.key, v)} />)}
          <div className="flex gap-2">
            <button type="button" className="btn-ink flex-1" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</button>
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => { setEditing(false); setMsg(""); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <dl className="space-y-2.5">
          {visible.map((q) => {
            const v = shown(q, defs[q.key], answers[q.key] || ""), c = changes[q.key];
            return (
              <div key={q.key}>
                <dt className="text-small text-ink-soft">{q.label}{isMust(q) && !v && <span className="text-heart"> *</span>}</dt>
                <dd className={`whitespace-pre-wrap text-body ${v ? "" : "text-ink-faint"}`}>{v || "Not answered"}{c && role !== "client" && <span className="ml-1.5 text-micro font-semibold text-warn">updated by {c.by}, {when(c.at)}</span>}</dd>
              </div>
            );
          })}
        </dl>
      )}
      {msg && <p role="status" className="mt-2 text-small font-semibold">{msg}</p>}
    </section>
  );
}

export function Field({ q, d, value, onChange, idPrefix = "f", plain = false }: { q: Q; d: Def; value: string; onChange: (v: string) => void; idPrefix?: string; plain?: boolean }) {
  const id = `${idPrefix}-${q.key}`;
  // plain: no red stars; optional questions say "(optional)" instead (the client's form)
  // not plain: a red star marks a must have (needed before training starts)
  const mark = plain ? (q.required ? null : <span className="font-normal text-ink-faint"> (optional)</span>) : (isMust(q) ? <span className="text-heart"> *</span> : null);
  if (q.key === "signature" && d?.type === "bool") q = { ...q, label: "I agree to the Terms & Conditions", input: "yesno" }; // HubSpot may store it as a tick box
  const label = <label htmlFor={id} className="label">{q.label}{mark}{q.hint && (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+\/\S*$/.test(q.hint)
    // A web address (the Terms & Conditions): a real link, opened in a new tab, so they can read it before they agree
    ? <a href={/^https?:/.test(q.hint) ? q.hint : `https://www.${q.hint.replace(/^www\./, "")}`} target="_blank" rel="noopener" className="block text-caption font-semibold text-lav-deep underline">{q.key === "signature" ? "Read the Terms & Conditions" : q.hint}</a>
    : <span className="block text-caption font-normal text-ink-faint">{q.hint}</span>)}</label>;
  if (isMulti(q, d)) {
    const chosen = value ? value.split(";").filter(Boolean) : [], max = q.key.startsWith("what_are_the_most_important") ? 4 : 99;
    return (
      <fieldset>
        <legend className="label">{q.label}{mark}</legend>
        <div className="flex flex-wrap gap-2">
          {optionsOf(q, d).map((o) => {
            const on = chosen.includes(o.value), full = !on && chosen.length >= max;
            return <label key={o.value} className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-body ${on ? "border-ink bg-mint" : "border-line bg-white"} ${full ? "opacity-40" : ""}`}><input type="checkbox" className="sr-only" checked={on} disabled={full} onChange={() => onChange((on ? chosen.filter((x) => x !== o.value) : [...chosen, o.value]).join(";"))} />{o.label}</label>;
          })}
        </div>
        {max < 99 && <p className="mt-1 text-caption text-ink-faint">Pick up to {max}.</p>}
      </fieldset>
    );
  }
  if (isChoice(q, d)) {
    const opts = optionsOf(q, d);
    if (opts.length <= 4 && opts.every((o) => o.label.length < 40)) {
      return (
        <fieldset>
          <legend className="label">{q.label}{mark}</legend>
          <div className="flex flex-wrap gap-2">
            {opts.map((o) => <label key={o.value} className={`rounded-full border px-3.5 py-1.5 text-body ${value === o.value ? "border-ink bg-mint font-semibold" : "border-line bg-white"}`}><input type="radio" className="sr-only" name={id} checked={value === o.value} onChange={() => onChange(o.value)} />{o.label}</label>)}
          </div>
        </fieldset>
      );
    }
    return <div>{label}<select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>;
  }
  if (isDate(q, d)) return <div>{label}<input id={id} type="date" className="field" value={asDate(value)} onChange={(e) => onChange(e.target.value)} /></div>;
  if (q.input === "textarea" || d?.fieldType === "textarea") return <div>{label}<textarea id={id} className="field min-h-[90px]" value={value} onChange={(e) => onChange(e.target.value)} /></div>;
  return <div>{label}<input id={id} type={d?.type === "number" ? "number" : "text"} className="field" value={value} onChange={(e) => onChange(e.target.value)} /></div>;
}
