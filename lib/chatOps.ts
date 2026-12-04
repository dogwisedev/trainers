import { rollBadgeDays } from "./badgeData";
import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { chatOwner } from "./chatOrder";
import { serviceClient } from "./supabase";
import { alertAdmins } from "./adminAlert";
import { mailConfigured, sendMail } from "./mail";
import { BRAND_LOGO_PNG_BASE64 } from "./brandLogo";
import { signMedia } from "./mediaSig";
import { driveConfigured, ensureChatFolder, uploadFile } from "./drive";
import { reportPdf } from "./reportPdf";
import { buildTranscript } from "./chatTranscript";
import { ChatMsg, ChatRow, driveView } from "./chatTypes";
import { answeredUpTo, CHAT_KINDS, INCIDENT_LABEL, IncidentKind, RULES, clientDigestDue, clientWaiting, pileUp, readyToClose, trainerSilent } from "./chatRules";
import { clearFormIncidents } from "./incidents";
import { catchUpBookings } from "./bookingCatchup";
import { sendDailyDigest } from "./digest";
import { QUIET_KINDS } from "./quietChats";
import { releaseScheduled } from "./scheduled";
import { followupChecks } from "./followups";
import { moveChecks } from "./pickup";
import { askChecks } from "./laneData";
import { autoInviteClients } from "./autoInvite";
import { postSystemMessage } from "./chat";
import { etParts } from "./chatRules";
export const CLOSE_NOTICE = "This chat will close on";
import { registerNotifyUrl, sweepNotifications } from "./chatNotify";
import { watchDirectEdits } from "./directEdits";
import { runTrainingSends } from "./training";
import { auditSystem } from "./audit";
import { welcomeLink } from "./trainerSignin";
import { nudgesOn, runNudges } from "./nudges";
import { classifyNew, openFlags, pendingFor } from "./clientNeeds";
import { runBriefPost } from "./briefPost";
import { runQaChecks } from "./qaBox";
import { runQaDaily } from "./qaDaily";

const URGENT_CHAT: IncidentKind[] = ["client_waiting", "client_pileup", "client_urgent"];

const site = () => (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
const logo = { filename: "dogwise.png", content: Buffer.from(BRAND_LOGO_PNG_BASE64, "base64"), contentType: "image/png", cid: "dogwise-logo" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const ms = (v: string | null) => (v ? new Date(v).getTime() : 0);
export const muteToken = (chatId: string) => signMedia(chatId, "mute-chat");

type Span = { start_date: string; end_date: string; status: string };
/** Each dog once, however many bookings it has on the deal (a trainer change, an earlier training): "Storm", "storm " = one. */
export const uniqueDogs = (names: (string | null | undefined)[]) => {
  const seen = new Map<string, string>();
  for (const n of names) { const t = String(n || "").replace(/\s+/g, " ").trim(); if (t && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t); }
  return [...seen.values()];
};
type Incident = { id: string; chat_id: string; kind: IncidentKind; status: string; opened_at: string; last_alert_at: string | null };

/** Runs every few minutes (Vercel cron): opens and clears incidents, alerts admins, sends the (rare) client digest emails. */
export async function runChatChecks(now = new Date()) {
  // Scheduled messages whose time has come go out first, so this same run can see them as posts
  const released = await releaseScheduled(now).catch((e) => ({ posted: 0, errors: [(e as Error).message] }));
  // Follow-ups: the one-time "book your follow-up" message after a handover, and To do when one is stuck
  await followupChecks(now).catch(() => null);
  // Pickups and drop-offs: the 5 PM check, and the office told the morning after if nobody confirmed
  await moveChecks(now).catch(() => null);
  // Assign or Ask: offers past their deadline (no reply = no, re-match), and a trainer silent on two offers → Pedro
  await askChecks(now).catch(() => null);
  // Streaks and badges: today's and yesterday's row for every dog in care (lib/badgeData.ts)
  await rollBadgeDays(now).catch(() => null);
  const autoClose = (process.env.CHAT_AUTO_CLOSE || "").trim().toLowerCase() !== "off";
  const sb = serviceClient();
  const { data: chatRows } = await sb.from("chats").select("*").eq("status", "open");
  const chats = (chatRows || []) as ChatRow[];
  const out = { chats: chats.length, opened: 0, cleared: 0, realerted: 0, digests: 0, invited: 0, notified: 0, noticed: 0, autoClosed: 0, training: 0, reminded: 0, nudges: { reminded: 0, toOffice: 0, closed: 0 }, labelled: 0, scheduled: released.posted, errors: [...released.errors.map((x) => `scheduled: ${x}`)] as string[] };
  try { out.cleared += await clearFormIncidents(sb); } catch (e) { out.errors.push(`forms: ${(e as Error).message}`); }
  try { const c = await catchUpBookings(sb); out.errors.push(...c.errors.map((x) => `booking email: ${x}`)); } catch (e) { out.errors.push(`booking email: ${(e as Error).message}`); }
  try { if (await sendDailyDigest(sb)) out.digests++; } catch (e) { out.errors.push(`daily summary: ${(e as Error).message}`); }
  // Chat notifications the database and the sender's app both missed (should be rare: each one is logged)
  try {
    await registerNotifyUrl(sb);
    const missed = await sweepNotifications(sb);
    out.notified = missed;
    if (missed) await auditSystem("Sent missed chat notifications", `${missed} message${missed > 1 ? "s" : ""} hadn't been notified within 90 seconds, so the 10-minute check sent ${missed > 1 ? "them" : "it"}.`, { ok: true });
  } catch (e) { out.errors.push(`notifications: ${(e as Error).message}`); }
  try { const t = await runTrainingSends(sb); out.training = t.sent; out.errors.push(...t.errors.map((x) => `training: ${x}`)); } catch (e) { out.errors.push(`training: ${(e as Error).message}`); }
  try { await watchDirectEdits(sb); } catch (e) { out.errors.push(`direct edits: ${(e as Error).message}`); }
  try { const inv = await autoInviteClients(sb); out.invited = inv.invited; out.errors.push(...inv.errors.map((x) => `invite: ${x}`)); } catch (e) { out.errors.push(`invite: ${(e as Error).message}`); }

  // Bookings per chat (a chat's key is the HubSpot deal id, or the booking id)
  const keys = chats.map((c) => c.deal_key);
  const spans = new Map<string, Span[]>();
  if (keys.length) {
    const [a, b] = await Promise.all([
      sb.from("bookings").select("id, hubspot_deal_id, start_date, end_date, status, trainer_id, dog_name, created_at, trainers(name)").in("hubspot_deal_id", keys),
      sb.from("bookings").select("id, hubspot_deal_id, start_date, end_date, status, trainer_id, dog_name, created_at, trainers(name)").in("id", keys.filter((k) => /^[0-9a-f-]{36}$/i.test(k)))
    ]);
    for (const bk of [...(a.data || []), ...(b.data || [])] as (Span & { id: string; hubspot_deal_id: string | null })[]) {
      const k = bk.hubspot_deal_id && keys.includes(bk.hubspot_deal_id) ? bk.hubspot_deal_id : bk.id;
      spans.set(k, [...(spans.get(k) || []), bk]);
    }
  }

  // Only the chat incidents: form, booking and HubSpot incidents are opened and cleared elsewhere (lib/incidents.ts, lib/hubspotSync.ts)
  const { data: incRows } = await sb.from("chat_incidents").select("id, chat_id, kind, status, opened_at, last_alert_at").neq("status", "resolved").in("kind", CHAT_KINDS);
  const live = (incRows || []) as Incident[];
  // Who has to act on each new client message (lib/clientNeeds.ts): only real questions count as waiting for the trainer;
  // office questions and urgent messages go on To do for the office
  const labelled = await classifyNew(sb, now);
  const flags = await openFlags(sb, chats, now).catch(() => new Map());
  const fresh: { chat: ChatRow; kind: IncidentKind; detail: string }[] = [];

  for (const c of chats) {
    try {
      const bs = spans.get(c.deal_key) || [];
      // The chat's name is always its dogs' names, as they are on the bookings now (e.g. "your dog" → "Zeus" once HubSpot has the name)
      const dogNames = uniqueDogs((bs as (Span & { dog_name?: string | null; created_at?: string })[])
        .filter((x) => x.status !== "cancelled").sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""))
        .map((x) => x.dog_name)).join(" & ");
      if (dogNames && dogNames !== c.title) { await sb.from("chats").update({ title: dogNames }).eq("id", c.id); c.title = dogNames; }
      // The chat belongs to whoever has the dog today (after a trainer change mid-training, it moves on the change day);
      // before pickup, to the trainer of the next live booking (lib/chatOrder.ts: chatOwner)
      const todayEt = etParts(now).date;
      const all = bs as (Span & { trainer_id?: string; trainers?: { name: string } | null })[];
      const owner = chatOwner(all, c.trainer_id, todayEt);
      if (owner) {
        const name = all.find((x) => x.trainer_id === owner)?.trainers?.name || null, now_ = all.some((x) => x.status !== "cancelled" && x.trainer_id === owner && x.start_date <= todayEt && x.end_date > todayEt);
        await sb.from("chats").update({ trainer_id: owner, trainer_name: name }).eq("id", c.id);
        await auditSystem("Moved a chat to the dog's new trainer", `${c.title || "Dog"} (${c.client_name || "client"}): from ${c.trainer_name || "the previous trainer"} to ${name || "the new trainer"}, who ${now_ ? "has the dog from today" : "is booked for the dog next"}.`, { link: `/a/chats/${c.id}` });
        c.trainer_id = owner; c.trainer_name = name;
      }
      // A person's reply: the trainer, or someone in the office (migration 049). The app's automatic posts don't answer a client.
      // "No reply needed" from To do counts as an answer too (migration 052)
      const lastReply = answeredUpTo(c);
      const want = new Map<IncidentKind, string>();
      // A missed update now goes to the trainer first (lib/nudges.ts: 6 PM reminders), and to To do only after 2 missed days.
      // With the reminders switched off (NUDGES=off), the old rule: on To do every evening a dog has no post.
      if (!nudgesOn() && trainerSilent(now, bs, c.last_trainer_at)) want.set("trainer_silent", `No update from ${c.trainer_name || "the trainer"} today`);
      // Waiting = the client's unanswered messages that need the trainer (not "thanks", not an office question)
      const pending = c.last_client_at && ms(c.last_client_at) > ms(lastReply) ? await pendingFor(sb, c.id, lastReply) : [];
      const waiting = clientWaiting(now, pending.length ? pending[pending.length - 1].created_at : null, lastReply);
      if (waiting !== null) want.set("client_waiting", `${c.client_name || "The client"} has been waiting ${waiting} waking hours for a reply`);
      if (pending.length) {
        const n = pileUp(now, pending.map((x) => x.created_at));
        if (n !== null) want.set("client_pileup", `${n} unanswered messages from ${c.client_name || "the client"} in the last ${RULES.pileUpWithinHours} hours`);
      }
      const flag = flags.get(c.id) as { office: { body: string; why: string | null }[]; urgent: { body: string; why: string | null }[] } | undefined;
      const quote = (f: { body: string; why: string | null }) => `“${f.body.replace(/\s+/g, " ").trim().slice(0, 140)}”${f.why ? ` (${f.why})` : ""}`;
      if (flag?.office.length) want.set("client_office", `${c.client_name || "The client"} asked the office: ${flag.office.map(quote).join(" · ")}`);
      if (flag?.urgent.length) want.set("client_urgent", `${c.client_name || "The client"}: ${flag.urgent.map(quote).join(" · ")}`);
      if (autoClose) {
        // Quiet chats close by themselves: a notice in the chat 7 days before, then closed (transcript saved, client emailed).
        // "Quiet" counts people's messages only, so the notice itself doesn't restart the clock.
        const since = [c.last_client_at, c.last_trainer_at, c.last_admin_at].reduce<string>((a, x) => (x && ms(x) > ms(a) ? x : a), c.created_at);
        const quiet = readyToClose(now, since, c.created_at, bs, RULES.silentDaysToClose - RULES.closeNoticeDays);
        if (quiet !== null) {
          const { data: notice } = await sb.from("chat_messages").select("created_at").eq("chat_id", c.id).eq("sender_role", "system")
            .like("body", `${CLOSE_NOTICE}%`).gt("created_at", since).order("created_at", { ascending: false }).limit(1);
          const noticeAt = (notice as { created_at: string }[] | null)?.[0]?.created_at;
          if (!noticeAt) {
            const closeOn = new Date(Math.max(ms(since) + RULES.silentDaysToClose * 86400e3, now.getTime() + RULES.closeNoticeDays * 86400e3));
            const label = closeOn.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
            await postSystemMessage(c.id, { kind: "system", body: `${CLOSE_NOTICE} ${label} unless someone writes here. A copy of the whole chat, with every photo and video, will be emailed to ${(c.client_name || "the client").split(" ")[0]}, and a new chat can be started any time.` });
            await auditSystem("Posted a closing notice in a quiet chat", `${c.title || "Dog"} (${c.client_name || "client"}): no messages for ${quiet} days and no dog in care. Closes ${label} unless someone writes.`, { link: `/a/chats/${c.id}` });
            out.noticed++;
          } else if (quiet >= RULES.silentDaysToClose && now.getTime() - ms(noticeAt) >= RULES.closeNoticeDays * 86400e3) {
            const r = await closeChat(c.id);
            await auditSystem("Closed a quiet chat", `${c.title || "Dog"} (${c.client_name || "client"}): no messages for ${quiet} days and no dog in care, ${RULES.closeNoticeDays} days after the notice. ${r.message}`, { link: `/a/chats/${c.id}`, ok: r.ok, error: r.ok ? null : r.message });
            if (r.ok) { out.autoClosed++; continue; }
          }
        }
      } else {
        const quiet = readyToClose(now, c.last_message_at, c.created_at, bs);
        if (quiet !== null) want.set("ready_to_close", `No messages for ${quiet} days and no dog in care`);
      }

      if (c.quiet_at) for (const k of QUIET_KINDS) want.delete(k); // quiet chat: finishing on Signal
      for (const [kind, detail] of want) if (!live.some((i) => i.chat_id === c.id && i.kind === kind)) fresh.push({ chat: c, kind, detail });

      // Clear what has been dealt with. (Not by the clock: a missed update stays flagged until the trainer posts or an admin resolves it.)
      for (const i of live.filter((x) => x.chat_id === c.id)) {
        const opened = ms(i.opened_at);
        const done = i.kind === "trainer_silent" ? ms(c.last_trainer_at) > opened
          : i.kind === "client_waiting" || i.kind === "client_pileup" ? ms(lastReply) > opened || !pending.length
          : i.kind === "client_office" ? !flag?.office.length
          : i.kind === "client_urgent" ? !flag?.urgent.length
          : i.kind === "reopened" ? Math.max(ms(c.last_trainer_at), ms(c.last_admin_at)) > opened
          : i.kind === "ready_to_close" ? autoClose || ms(c.last_message_at) > opened : false;
        if (!done && c.quiet_at && QUIET_KINDS.includes(i.kind)) { await sb.from("chat_incidents").update({ status: "resolved", resolved_at: now.toISOString(), resolved_by: "automatic", resolved_note: "Quiet chat", auto_resolved: true }).eq("id", i.id); out.cleared++; continue; }
        if (done) { await sb.from("chat_incidents").update({ status: "resolved", resolved_at: now.toISOString(), resolved_by: "automatic", auto_resolved: true }).eq("id", i.id); out.cleared++; }
      }
    } catch (e) { out.errors.push(`${c.id}: ${(e as Error).message}`); }
  }
  // Incidents on chats that have since been closed
  const openIds = new Set(chats.map((c) => c.id));
  for (const i of live.filter((x) => !openIds.has(x.chat_id))) await sb.from("chat_incidents").update({ status: "resolved", resolved_at: now.toISOString(), resolved_by: "automatic", auto_resolved: true }).eq("id", i.id);

  const created: { chat: ChatRow; kind: IncidentKind; detail: string }[] = [];
  for (const f of fresh) {
    const urgent = URGENT_CHAT.includes(f.kind);
    const { error } = await sb.from("chat_incidents").insert({ chat_id: f.chat.id, kind: f.kind, detail: f.detail, opened_at: now.toISOString(), last_alert_at: urgent ? now.toISOString() : null });
    if (!error) { if (urgent) created.push(f); out.opened++; }
  }
  // Only a waiting client is emailed straight away (and again if still waiting). Everything else is in To do and the daily summary.
  const stale = live.filter((i) => i.status === "open" && URGENT_CHAT.includes(i.kind) && openIds.has(i.chat_id) && now.getTime() - ms(i.last_alert_at || i.opened_at) > RULES.realertHours * 3600000);
  if (created.length || stale.length) {
    try {
      const staleLines = stale.map((i) => { const c = chats.find((x) => x.id === i.chat_id)!; return { text: `Still open: ${INCIDENT_LABEL[i.kind]} (${c.title || "dog"}, ${c.client_name || "client"})`, link: `${site()}/a/chats/${c.id}` }; });
      const lines = [...created.map((f) => ({ text: `${INCIDENT_LABEL[f.kind]}: ${f.chat.title || "dog"}, ${f.chat.client_name || "client"}. ${f.detail}.`, link: `${site()}/a/chats/${f.chat.id}` })), ...staleLines];
      await alertAdmins(`${lines.length} chat incident${lines.length > 1 ? "s" : ""} need attention`, `${lines.length} chat thing${lines.length > 1 ? "s" : ""} for the Dogwise team to look at.`, lines, { label: "Open To do", link: `${site()}/a` });
      for (const i of stale) { await sb.from("chat_incidents").update({ last_alert_at: now.toISOString() }).eq("id", i.id); out.realerted++; }
    } catch (e) { out.errors.push(`alert: ${(e as Error).message}`); }
  }

  out.labelled = labelled.labelled; out.errors.push(...labelled.errors.map((x) => `labels: ${x}`));
  // The office brief in Buzz (lib/briefPost.ts): 6 AM and 4 PM Eastern, and hourly new-only; off until switched on
  const brief = await runBriefPost(now).catch((e) => ({ posted: "", error: (e as Error).message }));
  await runQaChecks(undefined, now).catch(() => null); // the QA box's 20-minute and next-day checks
  await runQaDaily(now).catch(() => null);              // the QA daily email, weekdays from 6:30 AM Eastern (when switched on)
  if (brief.error) out.errors.push(`brief: ${brief.error}`);

  // The reminder ladder (lib/nudges.ts): the trainer is reminded first; the office gets it after 2 ignored reminders
  try { const n = await runNudges(now, sb); out.nudges = { reminded: n.reminded, toOffice: n.toOffice, closed: n.closed }; out.errors.push(...n.errors.map((x) => `reminders: ${x}`)); }
  catch (e) { out.errors.push(`reminders: ${(e as Error).message}`); }

  // Client "you have updates" emails: rare by design (see RULES)
  if (process.env.CHAT_CLIENT_EMAILS !== "off" && mailConfigured()) {
    const cands = chats.filter((c) => c.client_user_id && c.client_email && c.invited_at && c.client_emails !== false && !c.quiet_at);
    const { data: reads } = cands.length ? await sb.from("chat_reads").select("chat_id, user_id, last_read_at").in("chat_id", cands.map((c) => c.id)) : { data: [] };
    for (const c of cands) {
      const latest = ms(c.last_trainer_at) > ms(c.last_admin_at) ? c.last_trainer_at : c.last_admin_at;
      const read = (reads || []).find((r: { chat_id: string; user_id: string }) => r.chat_id === c.id && r.user_id === c.client_user_id) as { last_read_at: string } | undefined;
      if (!clientDigestDue(now, { latestFromOthers: latest, clientReadAt: read?.last_read_at || null, notifiedAt: c.notified_client_at ?? null })) continue;
      try {
        const link = `${site()}/c/${c.id}`, stop = `${site()}/api/chat/mute?c=${c.id}&t=${muteToken(c.id)}`, first = (c.client_name || "").split(" ")[0] || "there";
        const waitingFor = await whatsWaiting(sb, c, read?.last_read_at || null);
        const go = welcomeLink(c.client_email!, `/c/${c.id}`, 14), neverIn = !read; // a fresh 14-day one-click link (the same kind as the invite's); never opened = the button uses it
        await sendMail({
          to: c.client_email!, subject: `New updates for ${c.title || "your dog"}`,
          text: `Hi ${first}, ${waitingFor} in your Dogwise chat: ${link}\n\nNot signed in yet? Click here and you're straight in: ${go}\n\nTo stop these emails: ${stop}`,
          html: `<div style="background:#f4f5f8;padding:24px 12px;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E7E3F3;border-radius:16px;padding:24px"><img src="cid:dogwise-logo" width="130" alt="Dogwise Academy" style="display:block;margin-bottom:14px"><p style="font-size:16px;font-weight:bold;color:#281870;margin:0 0 8px">New updates for ${esc(c.title || "your dog")}</p><p style="font-size:15px;color:#333;line-height:1.5;margin:0 0 18px">Hi ${esc(first)}, ${esc(waitingFor)}.</p><a href="${neverIn ? go : link}" style="background:#281870;color:#fff;padding:11px 20px;border-radius:9px;text-decoration:none;font-weight:bold;display:inline-block">Open the chat</a><p style="font-size:14px;color:#333;margin:14px 0 0">Not signed in yet? <a href="${go}" style="color:#281870;font-weight:bold">Click here</a> and you're straight in, no password needed.</p><p style="font-size:12px;color:#8796AD;margin:20px 0 0">We email you at most once a day. <a href="${stop}" style="color:#8796AD">Stop these emails</a></p></div></div>`,
          attachments: [logo]
        });
        await sb.from("chats").update({ notified_client_at: now.toISOString() }).eq("id", c.id);
        await auditSystem("Emailed a client about new chat updates", `${c.title || "Dog"} (${c.client_name || "client"}): "${waitingFor}", emailed to ${c.client_email}.`, { link: `/a/chats/${c.id}` });
        out.digests++;
      } catch (e) { out.errors.push(`digest ${c.id}: ${(e as Error).message}`); }
    }
  }
  // "Your chat is ready": once, 2+ days after the invite, to a client who has never opened their chat (daytime only)
  if (process.env.CHAT_CLIENT_EMAILS !== "off" && mailConfigured() && etParts(now).hour >= RULES.clientDigestFromHour && etParts(now).hour < RULES.clientDigestToHour) {
    const due = chats.filter((c) => c.status === "open" && c.client_user_id && c.client_email && c.invited_at && c.client_emails !== false && !c.quiet_at
      && !(c as { join_reminded_at?: string | null }).join_reminded_at && now.getTime() - ms(c.invited_at) >= 48 * 3600000);
    if (due.length) {
      const { data: opened } = await sb.from("chat_reads").select("chat_id, user_id").in("chat_id", due.map((c) => c.id));
      for (const c of due.filter((c) => !(opened || []).some((r: { chat_id: string; user_id: string }) => r.chat_id === c.id && r.user_id === c.client_user_id)).slice(0, 25)) {
        try {
          const { error: claim } = await sb.from("chats").update({ join_reminded_at: now.toISOString() }).eq("id", c.id).is("join_reminded_at", null);
          if (claim) { if (/join_reminded_at|schema cache/i.test(claim.message)) break; continue; } // before migration 042: no reminders
          const go = welcomeLink(c.client_email!, `/c/${c.id}`, 14), first = (c.client_name || "").split(" ")[0] || "there", dog = c.title || "your dog";
          await sendMail({
            to: c.client_email!, subject: `${dog}'s chat is ready for you`,
            text: `Hi ${first}, ${dog}'s trainer posts updates, photos and videos in your Dogwise chat. Click here and you're straight in, no password needed: ${go}`,
            html: `<div style="background:#f4f5f8;padding:24px 12px;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E7E3F3;border-radius:16px;padding:24px"><img src="cid:dogwise-logo" width="130" alt="Dogwise Academy" style="display:block;margin-bottom:14px"><p style="font-size:16px;font-weight:bold;color:#281870;margin:0 0 8px">${esc(dog)}'s chat is ready for you</p><p style="font-size:15px;color:#333;line-height:1.5;margin:0 0 18px">Hi ${esc(first)}, this is where ${esc(dog)}'s trainer posts updates, photos and videos, and where you can ask anything. Tap the button and you're straight in: no password needed.</p><a href="${go}" style="background:#281870;color:#fff;padding:13px 22px;border-radius:9px;text-decoration:none;font-weight:bold;font-size:16px;display:inline-block">Open ${esc(dog)}'s chat</a><p style="font-size:12px;color:#8796AD;margin:20px 0 0">This link works for 14 days.</p></div></div>`,
            attachments: [logo]
          });
          await auditSystem("Reminded a client to open their chat", `${dog} (${c.client_name || "client"}): emailed ${c.client_email}, 2 days after the invite, chat never opened.`, { link: `/a/chats/${c.id}` });
          out.reminded = (out.reminded || 0) + 1;
        } catch (e) { out.errors.push(`join reminder ${c.id}: ${(e as Error).message}`); }
      }
    }
  }
  return out;
}

// ── Closing ─────────────────────────────────────────────────────────────
/** Saves the transcript to Drive, emails the client, then clears the messages out of the app. */
/** "Maya posted 2 photos, a video and 3 messages" (what the client hasn't seen yet, from the trainer and the team). */
async function whatsWaiting(sb: SupabaseClient, c: ChatRow, readAt: string | null): Promise<string> {
  const { data } = await sb.from("chat_messages").select("kind, media, sender_role").eq("chat_id", c.id).in("sender_role", ["trainer", "admin"])
    .gt("created_at", readAt || "1970-01-01").order("created_at", { ascending: false }).limit(300);
  const rows = (data || []) as { kind: string; media: { kind?: string }[] | null; sender_role: string }[];
  let photos = 0, videos = 0, files = 0, texts = 0;
  for (const r of rows) {
    if (r.kind === "text") texts++;
    for (const m of r.media || []) { if (m.kind === "video") videos++; else if (m.kind === "file") files++; else photos++; }
  }
  const n = (k: number, one: string, many: string) => (k === 1 ? `a${/^[aeiou]/.test(one) ? "n" : ""} ${one}` : `${k} ${many}`);
  const parts = [photos && n(photos, "photo", "photos"), videos && n(videos, "video", "videos"), files && n(files, "document", "documents"), texts && n(texts, "message", "messages")].filter(Boolean) as string[];
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  const who = rows.every((r) => r.sender_role === "admin") ? "The Dogwise team" : (c.trainer_name || "Your trainer").split(" ")[0];
  return list ? `${who} posted ${list}` : `there are new updates from ${c.trainer_name || "your trainer"}`;
}

/** Has training finished for every dog in this chat? (Closing by hand is allowed from the day after the last drop-off.) */
export async function trainingOver(chatId: string, sb: SupabaseClient = serviceClient()): Promise<{ over: boolean; lastDropOff: string | null }> {
  const { data: chat } = await sb.from("chats").select("deal_key").eq("id", chatId).maybeSingle();
  if (!chat) return { over: false, lastDropOff: null };
  const key = String(chat.deal_key);
  const q = /^\d+$/.test(key) ? sb.from("bookings").select("end_date, status").eq("hubspot_deal_id", key)
    : /^[0-9a-f-]{36}$/i.test(key) ? sb.from("bookings").select("end_date, status").eq("id", key) : null;
  const { data } = q ? await q : { data: [] };
  const live = ((data || []) as { end_date: string; status: string }[]).filter((b) => b.status !== "cancelled");
  const lastDropOff = live.reduce<string | null>((m, b) => (!m || b.end_date > m ? b.end_date : m), null);
  return { over: !lastDropOff || lastDropOff < etParts(new Date()).date, lastDropOff };
}

export async function closeChat(chatId: string): Promise<{ ok: boolean; message: string }> {
  const sb = serviceClient();
  const { data: chat } = await sb.from("chats").select("*").eq("id", chatId).maybeSingle();
  if (!chat) return { ok: false, message: "Chat not found." };
  if (chat.status === "closed") return { ok: true, message: "Already closed." };
  const msgs: ChatMsg[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await sb.from("chat_messages").select("*").eq("chat_id", chatId).order("created_at").range(from, from + 999);
    msgs.push(...((data || []) as ChatMsg[]));
    if (!data || data.length < 1000) break;
  }
  const view = buildTranscript(chat, msgs);
  const pdf = await reportPdf(view);
  const title = chat.title || "your dog";
  let transcriptUrl: string | null = null, archived = false, folderUrl = chat.drive_folder_url as string | null;
  if (driveConfigured()) {
    try {
      let folderId = chat.drive_folder_id as string | null;
      if (!folderId) { const f = await ensureChatFolder(chat); folderId = f.id; folderUrl = f.url; await sb.from("chats").update({ drive_folder_id: f.id, drive_folder_url: f.url }).eq("id", chatId); }
      const id = await uploadFile(folderId, `Chat transcript - ${title} - ${new Date().toISOString().slice(0, 10)}.pdf`, "application/pdf", pdf);
      transcriptUrl = driveView(id); archived = true;
    } catch (e) { return { ok: false, message: `Nothing was closed: couldn't save the transcript to Drive (${(e as Error).message}).` }; }
  }
  let emailNote = "";
  if (chat.client_email && chat.invited_at) {
    try { await sendClosingEmail(chat, transcriptUrl, folderUrl, archived ? null : pdf); emailNote = ` Emailed to ${chat.client_email}.`; }
    catch (e) { emailNote = ` The email to the client failed (${(e as Error).message}); use "Send summary again".`; }
  }
  await sb.from("chats").update({ status: "closed", closed_at: new Date().toISOString(), transcript_url: transcriptUrl, ...(archived ? { archived_at: new Date().toISOString() } : {}) }).eq("id", chatId);
  if (archived) {
    const { count } = await sb.from("chat_messages").select("id", { count: "exact", head: true }).eq("chat_id", chatId);
    await sb.from("chat_messages").delete().eq("chat_id", chatId); // safe: the transcript is in Drive
    await auditSystem("Archived a closed chat to Drive", `${chat.title || "Dog"} (${chat.client_name || "client"}): ${count ?? "all"} messages saved to the transcript in Drive and removed from the app.`, { link: transcriptUrl });
  }
  // Only the chat's own incidents: a booking or money incident linked to this chat stays open until someone deals with it
  await sb.from("chat_incidents").update({ status: "resolved", resolved_at: new Date().toISOString(), resolved_by: "chat closed", auto_resolved: true }).eq("chat_id", chatId).neq("status", "resolved").in("kind", [...CHAT_KINDS, "intake_media_missing", "handover_photo_missing"]);
  return { ok: true, message: `Chat closed${archived ? " and archived to Drive" : ""}.${emailNote}` };
}

export async function sendClosingEmail(chat: ChatRow, transcriptUrl: string | null, folderUrl: string | null, attach: Uint8Array | null) {
  if (!mailConfigured()) throw new Error("Email isn't set up");
  const first = (chat.client_name || "").split(" ")[0] || "there";
  const btn = (label: string, url: string) => `<a href="${url}" style="background:#281870;color:#fff;padding:11px 20px;border-radius:9px;text-decoration:none;font-weight:bold;display:inline-block;margin:0 8px 8px 0">${esc(label)}</a>`;
  await sendMail({
    to: chat.client_email!, subject: `Your Dogwise chat for ${chat.title || "your dog"}`,
    text: `Hi ${first}, we've closed your chat for ${chat.title || "your dog"}. Everything is saved for you.\n${transcriptUrl ? `Transcript: ${transcriptUrl}\n` : ""}${folderUrl ? `All photos and videos: ${folderUrl}\n` : ""}\nNeed us again? Sign in at ${site()}/login and start a new chat any time.`,
    html: `<div style="background:#f4f5f8;padding:24px 12px;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E7E3F3;border-radius:16px;padding:24px"><img src="cid:dogwise-logo" width="130" alt="Dogwise Academy" style="display:block;margin-bottom:14px"><p style="font-size:18px;font-weight:bold;color:#281870;margin:0 0 8px">Your chat for ${esc(chat.title || "your dog")} is closed</p><p style="font-size:15px;color:#333;line-height:1.5;margin:0 0 16px">Hi ${esc(first)}, everything from the chat is saved for you.</p>${transcriptUrl ? btn("Read the chat", transcriptUrl) : ""}${folderUrl ? btn("All photos and videos", folderUrl) : ""}<p style="font-size:14px;color:#555;line-height:1.5;margin:14px 0 0">Need us again? <a href="${site()}/login" style="color:#6E4FE0;font-weight:bold">Sign in</a> with this email address and start a new chat any time.</p></div></div>`,
    attachments: [logo, ...(attach ? [{ filename: "Chat transcript.pdf", content: attach, contentType: "application/pdf" }] : [])]
  });
}

// ── Reopening ───────────────────────────────────────────────────────────
/** A fresh chat for the same deal: same client and media folder, no old messages. The trainer joins only if still active. */
export async function reopenChat(oldId: string, by: "client" | "admin"): Promise<{ ok: boolean; message: string; chatId?: string }> {
  const sb = serviceClient();
  const { data: old } = await sb.from("chats").select("*").eq("id", oldId).maybeSingle();
  if (!old) return { ok: false, message: "Chat not found." };
  const { data: existing } = await sb.from("chats").select("id").eq("deal_key", old.deal_key).eq("status", "open").maybeSingle();
  if (existing) return { ok: true, message: "There's already an open chat.", chatId: existing.id };
  let trainerId: string | null = null, trainerName: string | null = null;
  if (old.trainer_id) {
    const { data: t } = await sb.from("trainers").select("name, active").eq("id", old.trainer_id).maybeSingle();
    if (t?.active) { trainerId = old.trainer_id; trainerName = t.name; }
  }
  const { data: nc, error } = await sb.from("chats").insert({
    deal_key: old.deal_key, trainer_id: trainerId, trainer_name: trainerName, client_user_id: old.client_user_id, client_name: old.client_name, client_email: old.client_email,
    title: old.title, drive_folder_id: old.drive_folder_id, drive_folder_url: old.drive_folder_url, previous_chat_id: old.id, invited_at: old.invited_at, client_emails: old.client_emails
  }).select("*").single();
  if (error || !nc) return { ok: false, message: error?.message || "Couldn't start a new chat." };
  await sb.from("chat_messages").insert({ chat_id: nc.id, sender_role: "system", sender_name: "Dogwise", kind: "system", body: trainerId ? "New chat started. Welcome back!" : "New chat started. Your previous trainer isn't available, so the Dogwise team will reply." });
  if (by === "client") {
    await sb.from("chat_incidents").insert({ chat_id: nc.id, kind: "reopened", detail: `${old.client_name || "The client"} started a new chat${trainerId ? "" : ". Their trainer isn't available any more"}`, last_alert_at: new Date().toISOString() });
    await alertAdmins(`${old.client_name || "A client"} started a new chat`, `${old.client_name || "A client"} came back and started a new chat about ${old.title || "their dog"}.${trainerId ? "" : " Their previous trainer is no longer available, so only the Dogwise team is in it."}`, [{ text: `${old.title || "Dog"}, ${old.client_name || "client"}`, link: `${site()}/a/chats/${nc.id}` }]).catch(() => {});
  }
  return { ok: true, message: "New chat started.", chatId: nc.id };
}
