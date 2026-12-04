# DogwiseTrainers

Kennel calendar and trainer hub for Dogwise Academy. Phone-first, installable to the home screen.

- **Trainers** sign in and see only their own calendar: dogs with them, what's coming, free kennels per week. They block time off (whole calendar or some kennels), edit their contact and vet details, and message the Dogwise team.
- **Admins** see every trainer: the week-by-week kennel map, profiles with all the sheet details, bookings, time off, messages, and can add, deactivate and invite trainers.
- **Source of truth**: replaces the Trainer Availability grid. `/api/availability` feeds Bark Buster and the sales assistant.

## Try it now (demo mode)
With no Supabase keys the app runs on today's import of the Bookings + Availability sheet (42 trainers, 173 bookings, 42 time-off blocks). On the sign-in page pick "Admin" or any trainer. Nothing saves in demo mode.

```
npm install
npm run dev     # http://localhost:3000
```

## Go live (about 20 minutes)
1. **Supabase**: create a project at supabase.com. In SQL editor run `supabase/schema.sql`, then `supabase/seed.sql`.
2. **Auth settings** (Authentication → URL configuration): Site URL = your Vercel URL; add `https://<your-url>/auth/callback` to redirect URLs. For real emails, add SMTP (Resend works) under Authentication → SMTP; Supabase's built-in email is rate-limited.
3. **Your admin login**: Authentication → Users → Add user (your email + password). Then in SQL editor:
   ```sql
   insert into profiles (id, role, display_name)
   select id, 'admin', 'Dogwise team' from auth.users where email = 'you@dogwiseacademy.com';
   ```
4. **Vercel**: import the repo, set the variables from `.env.example`, deploy.
5. **Invite trainers**: open a trainer → "Send login". They get an email, land on their profile and set a password. Do this after you've checked their profile. In the installed app they can also sign in with "Email me a code".

## Rules the database enforces (row level security)
- A trainer can only read their own profile, bookings, time off and messages.
- Trainers can edit their contact, vet and bio fields. Capacity, range, programs, status and admin notes are locked to admins. If a trainer changes their address, a "check ZIP" flag appears for admins.
- Only admins create or cancel bookings. Trainers can't post messages as admin.
These were tested against Postgres with the seed data.

## Data notes from the import
- Active = the 42 trainers you confirmed. Capacity = "# of Dogs" from Detailed Trainer Information.
- Bookings = "Client/Dog" cells from Aug 2026 onward, with their merged week spans. The sheet colours are kept in `sheet_color` until we know what each means.
- Time off = red/unavailable cells, merged into ranges. Where only some slot rows were red, it's stored as "some kennels blocked".
- Flags to check: Tressie (SC vs NY), Tracie (33315 vs 33021), Joseph Serrano (93635 vs 93265).
- `lib/demo-seed.json` is made-up demo data (no real people). Never put real trainer or client details in the repo.

## HubSpot dates (source of truth)
Booking dates follow the HubSpot deal (`/api/hubspot/sync`, every 30 minutes, and right after a booking is made).
- Vercel variables: `HUBSPOT_TOKEN` (deals read), `HUBSPOT_SYNC` = `dry` (default, writes nothing) → `quiet` (writes, no emails) → `live`.
  Optional: `HUBSPOT_START_PROP`, `HUBSPOT_END_PROP` (found automatically as Program Start Date / Training End Date), `OFFICE_EMAIL` (default info@dogwiseacademy.com).
- Preview: signed in as an admin, open `/api/hubspot/sync` in the browser (always a dry run from there).
- Several dogs on one deal: HubSpot's start is the first dog's pickup and every dog moves by the same days; HubSpot's end goes to the dog(s) that end last.
- Only bookings that ended in the last 14 days or later are moved. Approved payslips are never touched.
- Incidents: overbooked, program length changed, deal no longer Closed Won (these two also email info@), deal missing / no start date.

## Before training (Dog profile)
The client's answers to the two HubSpot forms, per dog, plus the checklist: forms, vaccines, food, medication, balance.
- Chats have a **Dog profile** button (admin, trainer, client). Admin and client can edit; trainers read only. Clients also get a "Before training" card on their chat.
- Admin list: `/a/ready`. A "Not ready" incident opens 7 days before a dog starts if anything is missing, and clears itself.
- Answers are HubSpot **contact** properties (dog 1 = `k9___dog_name`). Dogs 2 to 4 (`dog_2_name`…) are kept in the app, so they never overwrite dog 1.
- Vaccines: admin checks the records, which writes `vaccines_in_order_` and `missing_vaccines` on the deal. Clients upload records to the chat's Drive folder.
- The app ticks `forms` on the deal once every answer is in, and fills `pre_training_missing` if you create that deal property (single-line text).
- HubSpot token scopes: `crm.objects.deals.read/write`, `crm.objects.contacts.read/write`, `crm.schemas.deals.read`, `crm.schemas.contacts.read`.

### Must haves
Only the **must haves** hold up a dog's start: To do, "Not ready", the client's reminders and `pre_training_missing`. The list is `MUST_KEYS` in `lib/pretrainingFields.ts`: the client's details, address and household, vet and emergency contact, CPR consent, Terms & Conditions, medical conditions, illness in the last 7 days, food, medication, training goals, bite history and aggression towards other dogs. The other questions are still asked on the client's form and show as "optional"; they don't hold anything up.

### Dog names
A dog name on the deal that looks like two dogs ("Francesca & Jack") or like a person ("William Smith" for a Smith) shows on To do with **Fix in HubSpot** and **Keep dog name**. Fixing it in HubSpot clears it within 30 minutes; a kept name is never flagged again.

## Forms before the app (Oct 23, 2026)
`FORMS_CUTOVER` in `lib/reports.ts`. Intake forms and weekly checks due before it were done the old way: the app doesn't ask for them (not late, no penalty). Handover reports due before it are still needed for the client's certificate: they show as "Needed for the certificate" (never late), grouped on To do. Press "Not needed" on any that already went out the old way.

## Sales screen (admin, and sales managers)
`/a/sales`, and `/s` for a sales login on `SALES_MANAGER_EMAILS` (who then sees the whole team as admin does, and nothing else in admin). Above the month's sales by person: the two Chrome extensions (Bark Buster for admin and managers, Sales Assistant for every sales login) with a "How to load unpacked" fold-out; then the comparisons (`lib/salesInsights.ts`, one 25-month pull of Closed Won deals from HubSpot plus a few counts, cached per month for an hour, dropped by Refresh from HubSpot): this month against the same month last year to the same day and in full, against last month to the same day, what last year says about next month, a 13-month strip with last year's months behind, each salesperson (month, last month, same month last year, average deal, days to close, discount, calls and calls per sale), leads and conversion vs last year, days to close, discounting, what sells by program vs last year, lost reasons, payment plans not approved, failed last card attempts (Stripe) and refunds. Both pages show a loading card while the month loads.

## Pulse (dashboard preview)
`/a/pulse`, for admins on `PULSE_EMAILS` (default alma@dogwiseacademy.com); others get a 404. One **snapshot** is built (`buildSnapshot`): the last 90 days plus the 90 before, from the app's tables (every read paged past Supabase's 1,000-row cap), HubSpot (deals created, won, lost, same dates last year, this and next month last year, per-salesperson counts of leads, calls and emails per preset) and Stripe (charges, so "whose last card attempt failed"), squeezed into a compact shape and cached for an hour (`snapshotCached`, tag `pulse`; Refresh rebuilds it). Every range (presets or custom, within 90 days) and view is then worked out from it instantly. Views, switched like the Chats page: **Office** (clients and the link to trainers: Pedro's weekly list, pickups and drop-offs in the range, To do counts), **Trainers** (every active trainer; a score out of 100 = daily updates 40, replies 25, forms 20, alerts 15, parts without data dropped, small samples pulled toward the group; "Low data" and "Unusual for this trainer" flags against the 90-day baseline; a plain-English summary; kennels used, days off) and **Sales** (leads and sold against the same dates last year, conversion vs last year, cost per lead and per sale counted only on deals with Bark credits, "what to beat" this month vs last year, next month last year, a US tile map where the top number is leads, the square fills with sales and a red edge means that state's kennels are 80%+ full, a sales-per-day/week chart against last year filtered by the tapped state, sources with conversion and cost per sale, salespeople with calls and emails). Today's pickups and drop-offs also sit at the top of To do (`lib/moves.ts`).

## Cancel training (dog page)
Asks why (`lib/cancelReasons.ts`, saved on the booking: migration 040) and says plainly who's told: the trainer gets a cancellation with a calendar removal, the office gets a "Training cancelled" alert with the reason, and the kennel frees up. Only for trainings that were really cancelled. The reason isn't in the trainer's email.

## Chat list order
Groups stay as they are; inside each group the newest message is first. "By dates" (`?o=dates`) puts the soonest drop-off / start first instead. The trainer's list is still by dates.

## Closed Won, Standby, Postpone, and progress written to HubSpot
**Closed Won, not booked** (deals won since Oct 11) stays on To do until it's booked, put on **Standby** (a note, then a reminder day or none; writes Client Status = Standby), or **Cancelled** (HubSpot's Cancellation Reason; writes Client Status = Cancelled), or stops being Closed Won. There's no plain Done. A training cancelled in the app whose deal is still Closed Won (and not Cancelled / Standby / Refunded) comes back as "Cancelled in the app, still Closed Won in HubSpot". **Dogs → Standby** lists every Closed Won deal with Client Status = Standby in HubSpot (any date) with the app's note and reminder (table `standby`, migration 043); a reminder comes back as a To do on its day. **Postpone** on the dog page frees the booking (the trainer is told), puts the deal on Standby and sets "Drop off postponed" (by client's / trainer's request). Cancelling a training in the app now writes Client Status = Cancelled, the Cancellation Reason (the app's reasons are HubSpot's list) and Cancellation Info. Every 30 minutes `lib/programSync.ts` writes each live program's progress to its deal: Pick Up Confirmation, Trainer Intake Form, Weekly Report #1–6 received (Yes / Sent w/ delay / No / N/A), Handover received + date, Drop Off Confirmation, Start Follow Up Management, Ongoing, Needs Attention Status, Client Status (forward only), Point of Contact (when the trainer's POC matches a HubSpot name). Only changed values are written, a recorded Yes is never downgraded, forms due before the cutover are left alone, and deals marked Cancelled / Refunded / After Graduation Support aren't touched.

## Dogs: rows in words, Views, Filters
Each dog is one card (`components/DogRows.tsx`, wording from `lib/dogStatus.ts`): a dot that means one thing (red = something's wrong, amber = needs a look, green = on track, grey = nothing to do), the headline ("Starts Sun, Nov 8, in 5 days" / "Day 6 of 21 · home Nov 22" / "Pickup not confirmed" / "Home Nov 1 · Follow-ups: 1 done of 3"), what needs doing ("Week 2 report missing · $2,000 owed"), and the forms so far with ✓ / ✗ (forms from before the app are left out; only the next one ahead is shown). Before-training gaps only show on Upcoming; "Paid" isn't shown, only what's owed. Colours are real green / amber / red (`ok`, `amber`, `bad` in the theme, light and dark).

The toolbar is Search · Views · Filters. **Filters** work like HubSpot's: "Add filter", pick a field (trainer, point of contact, start date, end date, vaccines, before-training forms, balance, pickup, weekly reports, handover report, follow-ups, client's state, program), set it; every condition is a row and all must match. Dates can be relative (today, this weekend = Thursday to Wednesday, this week, next week, next 7 / 14 days, this month, last 7 days), on a date, or between two. **Views** (`dog_views`, migration 047) are named tabs + filters shared by the office: it starts with the office's HubSpot reports, anyone can save what's on screen or remove a view, and relative dates keep saved views right. The Program list is HubSpot's Type of Program Sold. Export CSV gives exactly what's on screen.
## A different trainer for the follow-ups
Migration 046. On the dog page (Follow-up sessions), "Who does the follow-ups?": another trainer joins the dog's chat (the program trainer stays in it; `chats.extra_trainer_ids`, and `chat_access` lets them in), sees the dog in their Past dogs, books and logs the follow-ups, gets the chat's notifications, and is paid for each session. The program's own pay doesn't change. Changing the program trainer itself (whole booking, or from a date mid-training) is still Change trainer, up to drop-off.

## Assign or Ask (OPS 08)
Migration 048, `lib/lanes.ts` (the rules, pure and tested), `lib/laneData.ts` (real data, the booking gate, asks). For a Closed Won deal (its start date, weeks, program, dogs, ZIP and sold date), each nearby trainer is in one lane: **Assign** (Book now, tell the trainer), **Check first** (a bonus dog on any night of the program, pickup in 3 days or less, or the trainer on Watch: "They said yes" books it; "Ask them for me" puts a To do with a deadline in front of the trainer's POC), **Ask Pedro** (on probation, or the client outside their range: a To do and an email to `PEDRO_EMAIL` with the dog, program, dates, distance and why; once Pedro approves, Book now unlocks for that trainer on that deal), greyed (doesn't take the program; trainer profile → Booking rules → Programs they take), or hidden (Hold). A small ★ Preferred marks the more responsive trainer only on a genuine tie (same lane, both free, within 15 mi / 15%). The same lanes show in the booking picker and the Sales Assistant (`GET /api/lanes?deal=`, `POST /api/asks`), and both booking paths refuse what needs a check (409 `ask_pedro` / `check_first` for the extension); each booking records its lane. An offer past its deadline becomes "No reply: re-match" (no reply = no); a trainer silent on two offers in 60 days goes to Pedro; "No one else fits" on an offer sends it to Pedro. Trainer profile → Booking rules: Status (Active / Watch / Hold) and Programs they take (none ticked = all).

## HubSpot deal fields filled from the app (no copying by hand)
From the client's answers (every 30 minutes, with the Forms ticks): **Main goal notes** ("Jumping;Door manners;…"), **Food** (the brand), **Medication** ("No", or what they wrote); two or more dogs as "Rex: … | Bella: …". From the app (the progress sync, for bookings up to 60 days ahead): **Items** (the trainer's intake form), **Group Created** = Yes once the dog's chat exists, **Is Client in the group?** = Yes once the client has opened their chat, No until then ("Doesn't have the app" is left alone), **Signal Group link** = the dog's chat in the app, **Enrol in After Sale Follow up** = Start once the handover is in (a Stop is left alone). The app's values win. Already automatic: Forms, Vaccines in order?, Missing vaccines, Remaining Balance link. The two **Forms** boxes now tick when everything needed to start is in (questions that don't hold up the start, like "Barks at people?", still show as optional on the dog page), and **Vaccines in order? = Yes** set in HubSpot counts in the app even when uploaded records are waiting for a check.

## Pickup and drop-off are confirmed, not assumed from dates
Migration 045 (`bookings.picked_up_at / dropped_off_at`, `lib/moveRules.ts`, `lib/pickup.ts`). A pickup counts once the trainer taps **Picked up** on their Today card, the intake form comes in, or the office presses **Mark picked up** (dog page or To do); a drop-off the same with **Dropped home** / the handover report / **Mark home**. Anything that started or ended before Nov 1 counts as done (the past). Until then the dog stays in **Upcoming** (or **In care**) on Dogs, with a red "Pickup not confirmed" once its day has passed, and HubSpot stays **Not started** (or Ongoing): Client Status, Pick Up / Drop Off Confirmation and the health field follow the confirmations, never the dates. The trainer gets one push at 5 PM in their time (from their state) on the day; "Not yet" asks for the new day and why and tells the office; the morning after, an unconfirmed one is a To do with Mark / Postpone / Cancel on it (a HubSpot "no start date" problem offers Postpone / Cancel too). The progress sync undoes the app's own early changes: when HubSpot's history shows the app made the last change (since Nov 2) and the dog isn't actually picked up, it puts back the value from before; a person's change is never touched. Dates on HubSpot date fields are compared as days, so they're written once. Pay, mileage and form deadlines still follow the booked dates.

## Dogs: the program at a glance, POC filter, Export CSV
Every row on Dogs shows a strip (`lib/programStrip.ts`): **I** intake · **W1–W6** weekly reports · **H** handover · **F1–F3** follow-ups, green in / amber late or asked / red missing / blue booked / outline not due / grey before the app, and **Paid** or **$X owed** from the deal. The trainer's POC and a cancellation's reason show under it. **POC** chips filter by the trainers' Point of Contact. **Export CSV** downloads whatever chip, trainer, POC and search is showing, with the deal, client, trainer, POC, program, dates, before-training status, amount / paid / owed / payment status, salesperson, every form and follow-up in words, cancel reason and the HubSpot link: the views the office used HubSpot reports for.

## Follow-up sessions (3 per program)
Migrations 043 + 044, `lib/followups.ts`, `app/followup-actions.ts`. Once the handover report is in, the client's chat gets a one-time message and a **Book your follow-up** card (session n of 3): they pick up to 3 days with a part of the day, and it's posted in the chat as their message, so the trainer is notified as usual and sees a "asked for a follow-up" banner in the chat. The trainer's **Follow-up sessions** page (from their past dogs) confirms one of the client's days with a time, or sets a session up directly, changes or cancels it: the date goes into HubSpot (Follow Up Session #n, and the pay side at once), the client gets the time in the chat and a reminder the day before (a scheduled message). **Log a follow-up session** asks whether it happened and how long, and fills FUP #n Completed / Duration / Comments (and Client Status "Completed with Follow up"). A missed or cancelled session can be booked again. The office gets a To do if a request waits 24 hours or a past session isn't logged within 2 days, and sees each session's status on the dog page.

## Closest trainers (booking page and the Sales Assistant)
Once a deal loads on Book a dog, the 5 closest trainers to the client's ZIP (the pickup address's ZIP if different, else the client's, else the deal name's) show above the Trainer box, in the Sales Assistant's order (covers the client and has room first), each with **Route** (driving miles one way, from FreeRoute) and **Straight** (as the crow flies), their range and next opening, and Pick. `/api/availability` adds `routeMiles` whenever 10 or fewer trainers are asked for (`&routes=0` skips it), each pair cached 30 days; anything slower than 9 s is left out. The FreeRoute keys live only in Vercel: `FREEROUTE_API_KEY`, and optionally `FREEROUTE_API_KEY_2` as a second one. Key 1 is used until FreeRoute refuses it (429 out of requests, 401/403 wrong or revoked), then key 2 until midnight Eastern; with both refused, nothing more is sent that day and distances fall back to straight-line (mileage checks to the ×1.25 estimate, tried again later). The extension gets the miles from the app.

## Client emails: getting people in
The invite (once, when the chat opens) has a 30-day one-click button and a simple password. The daily "New updates" email (at most once a day, 9 AM–8 PM ET, only with something unread for 90+ minutes) says "Not signed in yet? Click here": a fresh 14-day one-click link, which is also the main button for clients who have never opened the chat. Two days after the invite, a client who still hasn't opened the chat gets one "[dog]'s chat is ready for you" email with the same kind of link (migration 042, `chats.join_reminded_at`, so it's sent once). Both respect "stop these emails" and Quiet chats.

## Deleting a chat message
Under each message: **Delete** (trainers on their own messages, the office on any). It removes the message for everyone (open chats drop it live) and moves its photos, videos and files to the Drive trash, so the folder link stops showing them too. Logged as "Deleted a chat message". Before a trainer or the office sends a document (anything that isn't a photo or video), the app asks whether it's meant for the client.

## Scheduled messages (trainers and the office)
Migration 041. The clock next to Send opens a sheet: write the message, add photos or videos, pick when (quick picks or any date and time, up to 30 days ahead). It's kept in `scheduled_messages` and posted into the chat by the 10-minute chat job (`lib/scheduled.ts`) at that time, as the person who scheduled it, so the client sees nothing before (no message, preview or notification). Pending ones show in a "Scheduled" strip above the composer with Cancel (yours, or any as admin). If the chat closes first, it's cancelled with a note.

## Quiet chats (finishing on Signal)
Migration 039. On a chat page (or a To do row for "hasn't posted" / "client waiting"), **Quiet chat** stops that chat's "hasn't posted today", "client waiting" and "unanswered messages" alerts (and clears open ones), its client "new updates" emails and its automatic invite. Messages still notify as normal if anyone posts. Only the emails in `QUIET_CHAT_EMAILS` (default alma@dogwiseacademy.com) see the button, and the server checks it; everyone else sees "Quiet: finishing on Signal". **Alerts back on** undoes it.

## Dark mode
**Your account → Appearance** (admin and sales), or the trainer's Profile page: Light (default) or Dark. Saved on that device (localStorage `dw-theme`) and set before the page paints, so it doesn't flash light first.
- Every colour is a CSS variable in `app/globals.css` (light under `:root`, dark under `[data-theme="dark"]`); `tailwind.config.ts` explains the rules. Every text/background pair in the app passes 4.5:1 in both themes.
- Must stay white in both themes (white documents with their own dark text): use `bg-[#fff] text-[#281870]`, as the payslip and report previews do.
- The logo has a light version for dark mode (`public/brand-logo-dark.png`, via `components/BrandLogo.tsx`). Free kennels show as outlined boxes in dark mode, booked ones filled.

## Mileage pay and the mileage check (payslips)
Mileage: a trip over the trainer's threshold (Pay rates → "Paid when a trip is over") is paid for **all** its miles at their rate; a trip not over it pays nothing. Before Nov 17, 2026 only the miles over the threshold were paid, which was wrong: payslips approved before then were worked out the old way.

Each payslip has a **Mileage check**: every pickup, drop-off and follow-up trip in the period, the miles the trainer declared, the driving route from the trainer to the client (doubled for the round trip), and a **Check on Google Maps** link for the same trip.
- Flags: more than 5% **or** 15 miles over the route, or any trip that earns mileage pay (over the trainer's threshold: all its miles are then paid). Pay is still worked out from the declared miles; fix the line by hand if it's wrong. The payslip cards show how many trips to check.
- Routes come from FreeRoute (`FREEROUTE_API_KEY` in Vercel; free tier 1,000 requests a day, we use a few). Its address search can pick a same-name town in another state, so an address only counts when the result is in the same ZIP (or state); otherwise the ZIP's centre is used. If FreeRoute errors or doesn't answer, it's a straight-line estimate + 25% for roads, marked "estimate", tried again 6 hours later. No key = estimates only. FreeRoute doesn't report tolls; Google does, on the link.
- One check per booking and trainer, kept in `trip_routes` (migration 038), redone only when an address changes. The 20-minute forms job checks a few at a time; **Check now** on the payslip does that trainer's trips straight away.

## October 2026 update (run once)
1. Supabase → SQL editor: run `supabase/migrations/032_audit_outcomes_and_integrity.sql`, then `033_server_notifications_and_direct_edit_log.sql` (in that order; don't re-run 032 after 033).
2. Vercel variables (optional, defaults shown):
   - `CHAT_AUTO_INVITE` (on). Clients get their chat link 7 days before training, or straight away if the booking is later than that. `off` stops it.
   - `UNBOOKED_FROM` = `2026-10-11`. Closed Won deals from this date with no booking show on To do.
3. Each admin: Your account → Your name, so the activity log shows who did what.

What changed:
- Sign in: "Email me a code" sends a 6-digit code, typed into the app (works in the installed iPhone app). Sign out asks first.
- Chats: messages can't double-send or get lost on weak signal (ids made on the phone, unsent messages kept and resent). PDFs allowed. Uploads use small pieces, wait for signal and resume. Photos, videos and PDFs open in the app. Failed uploads are in the activity log.
- Book a dog: the HubSpot deal is required and fills the form. Same checks as the extension (no dog booked twice, free kennel or "Book anyway").
- To do: "Closed Won, not booked" (from Oct 11) with Book now / Not a booking; a warning if a background job stops running.
- Activity log: logged after each action with whether it worked, each admin's name and email (chat messages too), System entries (HubSpot date moves, invites, archives, payroll drafts, client emails), Problems filter, error screens.
- Trainers: 4 tabs (Today, Chats, Forms, Me), ⋯ menu in each chat. Loading and error screens everywhere. One type scale, AA contrast.
- Security: chat message times stamped by the database, team messages can only be marked read, chat messages can't be deleted from a browser.
- Chat notifications are sent by the server, once per message: the database calls `/api/chat/notify` the moment a message is saved (pg_net), the sender's app asks too, and the 10-minute check sends anything both missed (logged as "Sent missed chat notifications"). The app registers its own address on its first chat check after deploying; nothing to set by hand.
- Changes made outside the app: any change to bookings, trainers, time off, profiles, pay, reports, chats or incidents made with someone's login but not through the app (browser console, scripts) is logged by the database as "Changed data directly, not through the app", with who and what changed, and emailed to `LOG_VIEWERS` (alma@) within 10 minutes. Nothing is blocked.

## The app's own address (app.dogwiseacademy.com)
1. Vercel → project → Settings → Domains: add `app.dogwiseacademy.com`, then add the DNS record Vercel shows at your DNS host.
2. Vercel → Environment Variables (Production): `NEXT_PUBLIC_SITE_URL` = `https://app.dogwiseacademy.com`, `APP_HOST` = `app.dogwiseacademy.com`. Redeploy.
3. Supabase → Authentication → URL Configuration: Site URL `https://app.dogwiseacademy.com`, and add `https://app.dogwiseacademy.com/**` to Redirect URLs (keep the vercel.app ones).
Page visits to the vercel.app address then move to the new one. `/api` keeps working on both, so Stripe, the HubSpot extension, crons and the availability feed need no change.
Everyone signs in once more on the new address (password or "Email me a code") and re-adds the app to their home screen; turning notifications on there stops them on the old install.

## Quiet chats close by themselves
After 53 days with no messages from anyone (and no dog in care now or coming up), a notice goes in the chat: "This chat will close on <date> unless someone writes here." Seven days later, if still quiet, the chat closes: the transcript is saved to Drive and emailed to the client, as when an admin closes it. Each step is in the activity log. Anyone writing in the chat restarts the clock. `CHAT_AUTO_CLOSE=off` in Vercel goes back to closing by hand ("Ready to close" on To do).

## Claude connector
The app is a custom connector in Claude, so whoever adds it can ask Claude about bookings, chats and forms.
- Address: `https://<app address>/api/mcp`. In the connector's settings choose "No sign-in" and add the request header `Authorization` with the value `Bearer <CLAUDE_MCP_KEY>`. (Request headers are still a beta in Claude: if the dialog has no "Request headers" section, the account doesn't have it yet.)
- Tools (read only): `todo` (the admin To do list), `reminders` (the reminder ladder: what's still being chased, how each trainer responded, the office's check-ins), `dogs_in_care`, `forms`, `before_training`, `find_dog`, `chat_messages`, `availability`, and for communication: `chats` (every open chat and team thread, with who is waiting on whom and for how long), `recent_messages` (what was said since a given time, across all chats and team threads), `trainer_comms` (each trainer's daily updates and reply times over the last days) and `pulse` (Pulse's office, trainers and sales figures for the last 7, 14, 30 or 90 days, from the same snapshot as the page, with what Pulse says needs a decision). They live in `lib/claudeConnector.ts`, `lib/claudeComms.ts` and `lib/claudePulse.ts`; the MCP part is `app/api/mcp/route.ts`.
- They read with the service key, like the To do list and the daily email, so the key gives admin-level read access. Keep it in Vercel (Production) and in Claude only.
- They write nothing except one activity log line per call: "Looked up app data through Claude", by "Claude connector", with what was asked (a chat read by id names the dog and client). (`todo` shares the To do page's code, whose only write is its one-time "watching background jobs since" date, already set in production.)
- `pulse` reads Pulse the way the page does, but the page is only for the emails in `PULSE_EMAILS`, while anyone using the connector can call `pulse`. Set `PULSE_CONNECTOR=off` in Vercel to take it off the connector. A call is quick while Pulse's snapshot is fresh (it is kept for an hour); one that has to take the snapshot again waits on HubSpot, so `pulse` gets 50 seconds instead of 25.
- Off until `CLAUDE_MCP_KEY` is set (32 characters or more). Make one with `openssl rand -hex 32`. To change it: set the new key in Vercel and redeploy, then remove the connector in Claude and add it again with the new header (Claude can't edit a saved header).

## Reminders to trainers (the reminder ladder)
The app reminds the trainer itself; the office only gets what the trainer didn't act on after 2 reminders (`lib/nudges.ts`, run by the 10-minute chat check; migration 049).
- **Daily update**: 6 PM Eastern, a reminder listing the dogs with no post yet that day; the next day at 6 PM, a second one; at 8 PM that day (2 days missed) it's on To do: call the trainer. The 8 PM Eastern cut-off is unchanged.
- **Client waiting**: reminders at 3 and 6 waking hours (8 AM to 9 PM Eastern); on To do at 12 waking hours, as before. Only a person's reply counts: the app's automatic posts (training videos) no longer clear a waiting client.
- **Late form**: reminders at 10 AM the 2 mornings after the deadline; on To do the morning after that ("Form late after 2 reminders").
- Reminder 1 is a phone notification (a text, or an email, when the trainer's phone doesn't get the app's notifications). Reminder 2 adds a text. One message per trainer covers all their dogs. Nothing goes to a trainer outside 8 AM to 9 PM their time (time zone from the state on their profile).
- Everything clears itself when the post, reply or form comes in, so these To do items have no Done button. They show what the app already sent, and **Call** / **Message**: a suggested message the office can change, sent in the trainer's Dogwise team thread (or as a text). Each check-in is logged with whether the suggestion was sent as it was.
- Trainers see the same things on Today, under **To do today**: who's waiting on them (with their words), the dogs that still need today's update, and forms. Each row opens the chat or form and drops off once it's done.
- Pulse grades chasing (15 of the 100): the reminders the app had to send, plus 3 for each time the office stepped in, per 7 dog-days.
- Vercel: `NUDGES=off` stops the ladder (and brings back the old evening "hasn't posted" flags). Texts need `QUO_API_KEY` and `QUO_FROM` (a local Quo number, +1XXXXXXXXXX; `QUO_API_URL` only if Quo's API address changes). Test it signed in as an admin: `/api/quo/test?to=+1XXXXXXXXXX`. Without Quo, reminders that would be texts go by email.
- Sean's Claude (Communication Tower): the instructions it should follow are in `docs/comms-agent.md`.
- Texts come from the trainer's POC's own Quo number: each admin sets it on **Your account → Your Quo number**, with the POC name they answer to (as written on trainer profiles), so those trainers' replies land in that admin's Quo inbox (migration 051). Everyone else's come from `QUO_FROM`. `/api/quo/test` lists each POC, the number their trainers are texted from, and trainers with no usable mobile number.
- To do follows the same flow: late forms aren't a task (they're in a folded note under the list; the app reminds the trainers), and the old nightly "hasn't posted today" items are gone (cleared automatically).

## Training materials stop when a program is off
- Cancel or Postpone in the app: the booking is cancelled, so nothing more is sent (as before).
- Cancelled, refunded or on standby in HubSpot only (Client Status Cancelled, Refunded or Standby, or the deal no longer Closed Won) while the booking is still live in the app: the HubSpot sync pauses the dog's materials (`bookings.hs_hold`, migration 050) and, for a program not over yet, puts it on To do to cancel or postpone in the app. It carries on by itself if HubSpot goes back to normal. The dog page shows why it's paused.

## Ask Pedro, without getting stuck
- A booking blocked for Pedro's OK (probation, out of range) shows two buttons right under the message: **Pedro said yes: book** (when he's already OK'd it by call or Slack: recorded as his approval with your name, and any open ask closes) and **Ask Pedro** (a To do, a push to admins, and an email to `PEDRO_EMAIL`). The closest-trainers list has the same two.
- Pedro's OK covers the trainer check too (short notice, bonus dog, Watch), so nobody has to tick twice. Pedro booking it himself (`PEDRO_EMAIL`, or a name starting "Pedro") is never blocked.
- A booking blocked for a trainer check gets **They said yes: book** and **Ask them for me** the same way.

## Reading client messages (who has to act)
Each client message is labelled by the 10-minute chat check (`lib/clientNeeds.ts`, migration 052): **reply** (the trainer), **office** (payment, dates, refunds, or written to someone else), **none** ("Yes, that's perfect", thanks, an emoji) or **urgent** (a bite, an injury, illness, an escape, an upset client). Claude does it when `ANTHROPIC_API_KEY` is set in Vercel (`ANTHROPIC_MODEL` to change the model); simple rules otherwise.
- Only **reply** (and urgent, and not-yet-labelled) messages count as a client waiting for the trainer: reminders, the trainer's To do today, the To do item, and grading. A reminder that turned out not to be needed doesn't count against the trainer.
- **Office** questions go on To do for the office ("Darlene asked the office about Bear") until someone in the office answers in the chat, or taps **Handled** (answered by phone or email). **Urgent** ones go on To do straight away, with an alert.
- On a waiting client, **No reply needed** counts as the answer to everything they had sent; the item stays closed until they write again. It also corrects the labels with your name, so `reminders` (the Claude connector) shows how often people changed the app's answer.
- `CLIENT_NEEDS=off` in Vercel goes back to "the client spoke last = waiting".

## Buzz, side by side with Slack
The app posts to Buzz as well as everything it already does. Slack is unchanged (the Slack payment message still comes from barktoHubSpot). Nothing goes to Buzz until its variables are set, and a Buzz problem never stops or slows anything else.
- **Payments channel:** every Stripe payment, paid or failed: the client, each dog (tap the name for its page) with program, trainer and dates, the sale, the sales person, the HubSpot deal. Failed payments say why in plain words, with the balance link to resend. A dog not booked yet gets a **Book it** link (Closed Won deals only). The app's own balance links post once HubSpot is updated, so **Still owed** / **Paid in full** is exact; other payments don't show what's owed, because amount_paid is filled in by hand and may not include them yet.
- **Sales channel:** each new Closed Won deal, within seconds (HubSpot's own Slack post, "New Deal Won", carries on unchanged): every dog, program and weeks, client, place and start date, paid / owed / whether a balance link is ready, the nearest trainers with a free kennel for every week of the program (from the app's availability, as the Sales extension sees it) with **Book it**, or who it's booked with, and a scoreboard (the seller's nth win this month, the team's wins and total).
- **Leads channel:** each new Bark lead, within seconds (Slack's "Bark Application" carries on): the lead score and verdict, the top pros, cons and flags (bite history), credits paid, how many pros bought it before us, auto-bought, the dog and what they want, how ready they are to hire, trainers with room near them in the next 4 weeks, and the owner.
- Sales and leads come from the **Dogwise Buzz** HubSpot app (`/hubspot-app`): HubSpot calls `/api/hubspot/webhook` when a deal's stage changes or Bark to HubSpot writes a lead score. Each deal is posted once (claimed in `app_state` as `sale_announced:<id>` / `lead_announced:<id>`), only if it was won / created after the channel went live (less an hour) and in the last 3 days, so a cleanup of old deals never floods Buzz. The 30-minute HubSpot sync posts anything the webhook missed (at most 10 of each a run), including Bark deals whose scoring failed.
- **Office channel:** every admin alert, the same ones that reach admins' phones (not ready before training, chat incidents, a trainer's incident report, a client starting a new chat, the 8 AM To do list), each with its Open link.
- No green ticks in Buzz: a message posted by a webhook gives back no id, so a reaction can't be matched to the alert. Buzz pings, the app is where things get done.

Setup (about 10 minutes):
1. In Buzz, for each channel (payments, office): create a workflow in that channel → trigger **Webhook** → one **Send message** step with the text exactly `{{trigger.message}}` → save. Copy the URL and the secret (the secret is shown once). Create the workflows from an account that stays in the channel: if its creator leaves, the webhook stops.
2. Vercel → Environment Variables: `BUZZ_PAYMENTS_URL`, `BUZZ_PAYMENTS_SECRET`, `BUZZ_OFFICE_URL`, `BUZZ_OFFICE_SECRET`, `BUZZ_SALES_URL`, `BUZZ_SALES_SECRET`, `BUZZ_LEADS_URL`, `BUZZ_LEADS_SECRET`. Redeploy.
3. Stripe → Developers → Webhooks → the app's endpoint (`/api/stripe/webhook`) → add the events `charge.succeeded` and `charge.failed` (keep `checkout.session.completed`). The app always answers Stripe with 200 for these, so they never cause retries.
4. The **Dogwise Buzz** HubSpot app, for sales and leads (once, after the app is deployed with this code). On your computer, in the repo:
   `npm install -g @hubspot/cli`, then `hs account auth` (it opens HubSpot to make a personal access key; paste it back), then `cd hubspot-app` and `hs project upload`. If it says the build isn't live yet, `hs project deploy`.
   Then `hs project open` → the **Dogwise Buzz** app → install it in your account if it asks → its **Auth** page: copy the **Client secret** into Vercel as `HUBSPOT_WEBHOOK_SECRET`, and redeploy. Its webhooks page should show two subscriptions (deal `dealstage`, deal `lead_score`) going to `https://trainers-seven.vercel.app/api/hubspot/webhook`.
   The app can only read deals. Anything the webhook posts is in the Vercel logs as `hubspot webhook`; a wrong secret answers HubSpot 401.
Turn a channel off by removing its two variables.

**Notion channel** (side by side with Sean's Slack automation): every Notion database **Dogwise Buzz** is connected to (connect a teamspace's top page and everything under it counts). A post for each new item, and for changes to fields worth a ping: in Back Office Workstream, Status, Owner, Next step, Latest update, Due or Priority; in any other database, its status, select, people, date, checkbox or title fields. Text fields and typing in a page stay quiet; a new standalone page posts once. Notion bundles quick edits into one post. To quiet a database, list its name in Vercel `NOTION_QUIET` (comma-separated) and redeploy. Comes from the **Dogwise Buzz** Notion integration (`lib/notionAlert.ts`). Setup, once:
1. In Buzz, a channel for it with the same webhook workflow → Vercel `BUZZ_NOTION_URL`, `BUZZ_NOTION_SECRET`.
2. Notion → Settings → Connections → **Develop or manage integrations** → **New integration**: name **Dogwise Buzz**, this workspace, Internal. Capabilities: **Read content** and **Read user information without email** only. Save, copy the **Internal Integration Secret** → Vercel `NOTION_TOKEN`. Redeploy.
3. In Notion, on the top page of each teamspace (and any private page) to cover → **⋯ → Connections** → add **Dogwise Buzz**. Everything under a page is included; it sees nothing else.
4. In the integration → **Webhooks** → create a subscription: URL `https://trainers-seven.vercel.app/api/notion/webhook`, events **page.created** and **page.properties_updated**. Notion sends a verification token to the app: open `/api/buzz/test`, copy it from the NOTION section, paste it into Notion's **Verify** box, and into Vercel as `NOTION_WEBHOOK_TOKEN`. Redeploy.
5. `/api/buzz/test?send=notion` replays the last 3 edited database items, marked TEST. Live posts are in the Vercel logs as `notion webhook`.

**Slack mirror** (for the move): people's messages in 11 Slack channels are copied into the matching Buzz channel within seconds ("**Ari** · 9:14 AM", thread replies as "↳ … reply to Sean: “…”", files as a link back to Slack), and last month comes across as one post per day ("📜 From Slack · Tue, Nov 4"). Bots, joins, edits and deletions stay out; an edit or deletion in Slack doesn't change the Buzz copy. The channels are `MIRROR` in `lib/slackMirror.ts`. Setup, once (push this first: Slack checks the address when the app is created):
1. In Buzz, in **each** of the 11 channels: a new workflow → trigger **Webhook** → one **Send message** step, text `{{trigger.message}}` → save. (A Buzz workflow can only post in its own channel, so it's one per channel.) Put them all in one Vercel variable, `BUZZ_MIRROR_HOOKS`, one line per channel: the channel name, its URL, its secret, e.g. `general https://dogwise-academy.communities.buzz.xyz/hooks/<id> <secret>`.
2. api.slack.com/apps → **Create New App** → **From a manifest** → this workspace → paste `slack-mirror-manifest.yaml` → Create → **Install to Workspace**. Copy **OAuth & Permissions → Bot User OAuth Token** → Vercel `SLACK_MIRROR_TOKEN`, and **Basic Information → Signing Secret** → `SLACK_MIRROR_SIGNING_SECRET`. Redeploy.
3. In each of the 11 Slack channels: `/invite @Buzz Mirror`.
4. `/api/buzz/test?send=mirror` puts one TEST line in each Buzz channel and shows each channel's hook, to check all 11. Then open each channel's backfill link on the test page (`/api/slack/mirror/backfill?channel=general`): safe to open again, it never posts a day twice.
5. Switch day: Vercel `SLACK_MIRROR_OFF=1` and redeploy (or uninstall the Slack app). To add a channel: one line in `MIRROR`, invite the app, a workflow in the Buzz channel, and a line in `BUZZ_MIRROR_HOOKS`.

**Buzz for Claude** (the app's own Buzz account): Claude reads and posts in Buzz through an account of the app's own, **Dogwise App**, wherever the Dogwise App connector works (Claude on the web, the phones, and Desktop, where `mcp-bridge.mjs` forwards to the same `/api/mcp`). It's a Buzz agent you own, the way Buzz Desktop's agents are: its own key, plus a tag signed with your key saying it acts for you, so Buzz lets it in because you're a member. It reads only the channels and DMs it's in, and posts under its own name. The tools are `buzz_…` in `lib/buzzTools.ts` (reading: channels, messages, threads, search, DMs, people, canvases; writing: post, reply, edit, delete, react, DM, canvases, channel admin, profile, moderation, workflows; plus raw query/publish/API for the rest); the Buzz client is `lib/buzzAgent.ts`, built to match Buzz's own CLI. Every call is in the activity log as done through Claude. Setup, once (about 10 minutes):
1. Buzz → Settings → your private key backup → reveal and copy your key (`nsec1…`). It's only needed for step 2 and never goes into Vercel.
2. On your computer, in the repo: `git pull`, then `npm install`, then in PowerShell (it asks for your key; nothing shows while you paste):
   `$s = Read-Host "Your Buzz private key (nsec)" -AsSecureString; $env:BUZZ_OWNER_KEY = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)); node scripts/buzz-agent-key.mjs; Remove-Item Env:BUZZ_OWNER_KEY`
   Check the "Owner (you)" npub it prints is the one on your Buzz profile.
3. Vercel → Environment Variables (Production, marked Sensitive): `BUZZ_PRIVATE_KEY`, `BUZZ_AUTH_TAG` and `BUZZ_RELAY_URL`, as printed. Redeploy.
4. Open `/api/buzz/agent` as an admin: "The address answers" and "Buzz accepts the account" should both be ✓ (if not, it shows Buzz's own words). Then `?do=profile` (its name), `?do=join` (every open channel), add **Dogwise App** to each private channel Claude should read (in Buzz, the channel's members), and `?do=hello&channel=general` to see a post arrive.
5. In Claude, start a new chat (the connector's tool list is read when a chat starts) and ask, e.g., "what's new in #general?".
Claude agrees the wording with you before it posts, edits or deletes anything. To turn it off: remove `BUZZ_PRIVATE_KEY` and redeploy (the `buzz_` tools disappear). If the key ever leaks: run the script again for a new pair, put it in Vercel, and remove the old Dogwise App account from the channels in Buzz.

Try it without waiting for a real alert or payment (signed in as an admin, in the browser):
- `/api/buzz/test` shows what each channel would get, and sends nothing: a connection test, today's To do list as the 8 AM message would show it, and the last 3 real Stripe payments, Closed Won deals and Bark leads as Buzz would show them.
- `?send=office`, `?send=payments`, `?send=sales`, `?send=leads`, `?send=notion`, `?send=mirror` or `?send=all` posts them, each marked TEST (`&n=` up to 10 of each). It only reads Stripe, HubSpot and To do; it changes nothing, and test posts never count as announced.
- Each channel's line shows which hook the app is using: the end of the URL, and the secret's length and a 6-character tag (never the secret). To check a secret you hold matches, run this in PowerShell and paste it when asked; the tag it prints must match:
  `$s = (Read-Host "Secret") -replace '\s','' -replace '^["'']+|["'']+$',''; $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($s)); "tag " + (($h[0..2] | ForEach-Object { $_.ToString('x2') }) -join '') + ", $($s.Length) characters"`
- Under each message it says whether Buzz took it. Buzz answers "not found" (404) for a wrong secret, a wrong URL, a workflow that's off, or a workflow whose creator left the channel.

## Missed (late) forms
On a late form, admins now have two choices (dog page Forms tab, and the late-forms list on To do):
- **Not needed**: the form shouldn't exist (no penalty), as before.
- **Missed (late)**: it's late and not needed any more (e.g. the next week's check is already in). It leaves the trainer's list and reminders, shows as missing (program strip, HubSpot), and is listed at the top of the trainer's payslip until someone adds the deduction and ticks **Deducted** (migration 054). **Bring it back** undoes either.

## Trainer messages on To do
A trainer's message is on To do until someone opens their thread (Reply) or taps **No reply needed**. A thumbs up, "ok" or "thanks" isn't a To do item at all: it stays unread in Messages only.

## AI help (form checks, handover drafts, update captions)
All three use `ANTHROPIC_API_KEY` (migration 055; `ANTHROPIC_WRITER_MODEL` changes the model). Switches and numbers: Pulse → Office → **AI help**. Checklists: `/a/ai` (any admin).
- **Form checks** (`lib/formCheck.ts`): each submitted form is read against its checklist and the dog's chat, and the review page says "fits the standard" or what to look at (up to 3 points, quoting the form). What the admin then does is recorded, so Pulse shows how often they agree. Modes: Off · Suggest · Approve clean ones (weekly checks and intake forms with nothing to look at approve themselves; handover reports always come to a person).
- **Handover drafts** (`lib/handoverDraft.ts`): from 5 PM Eastern the evening before a dog goes home, the app starts the handover report from the chat, the weekly checks, the intake notes and the owner's answers: goals, training, homework, review. Never the health check, miles or photo. The trainer is told, changes anything, and ticks that they've read whatever is still as drafted. Dogs with fewer than 3 written updates aren't drafted. Kept / edited / rewritten is recorded per part.
- **Update captions** (the sparkle button in a dog's chat, trainers only): a few words become a short update in the trainer's own voice, to change before sending.
- A separate job runs them every 10 minutes (`/api/ai/cron`), so a slow answer never holds up reminders.

## Speak (speech to text, tidied by AI)
A **Speak** button in chats (the microphone, when the message box is empty; trainers and the office) and on forms (bottom bar). The person talks and taps Done; the words are tidied by Claude: into a short chat message in their own way of talking (it lands in the message box to change, send or schedule), or into the form's answers for the questions they talked about, with a short list of what's still to tell. It is never a voice message: nothing is sent until the person sends the text, and no recording is made or kept (migration 056 only counts uses).
- **Listening is the phone's own speech recognition** (the browser's, which uses Apple's dictation on iPhone and Google's on Android): no key, no cost, nothing to download. Only the words reach the app; tidying uses `ANTHROPIC_API_KEY`.
- Built to keep going and not lose words: it restarts itself after a pause, drops repeated phrases (Android), shows the words as they're heard, and if the phone stops or can't listen inside the app, a box opens with what was heard so far, to add to with the keyboard's own microphone or by typing. If the write-up fails, the words stay in the box.
- Optional, not needed: with `STT_API_KEY` + `STT_API_URL` (any transcription service with OpenAI's API, e.g. hosted Whisper) or `OPENAI_API_KEY` in Vercel, it records and transcribes on the server instead.
- Up to about 2.5 minutes at a time; longer forms are done in parts. Switch and numbers: Pulse → Office → AI help → Speak.

## AI vaccine checks
When a dog's vaccine records are uploaded in the app, Claude reads them (PDFs and photos, iPhone HEIC included) for **Rabies, Bordetella and the distemper combination** (DHPP, DHLPP, DAPP, DA2PP and its other names) and reports, for each, the date given and the date it's valid until. The app then decides: each must be valid **through the last day of the stay** (migration 057, `lib/vaccineCheck.ts`).
- The dog's Vaccines section and the "Check vaccines" To do item show **all in order**, **what's missing or runs out** (those boxes come ticked), or **needs a person** (handwritten or unclear, a different dog's name, a puppy too young for rabies, an exemption or titer).
- A person always confirms with **All OK** or **Save as missing**, as before; whether they agreed with the app is recorded (Pulse → Office → AI help → Vaccine checks, with the on/off switch). Nothing is approved by itself.
- Only records uploaded in the app are read. Ones from the HubSpot form or by email are checked by hand, as before.
- The rules (which names count, how "valid until" is worked out, what goes to a person) are on `/a/ai`, for any admin to change. **Check with AI** on the dog page reads the records again.

## AI trust: approval rates, Auto, and "Worth a look"
Every decision a person makes on something the AI did is logged (migration 058, `lib/aiTrust.ts`), and Pulse → Office → AI help shows, for each feature, **AI approval X% · 4 weeks · N decisions**.
- **Small edits count as agreeing** (`lib/aiChange.ts`): a fixed typo, a swapped word or an added sentence keeps 85%+ of the AI's words. On forms, any change to a yes/no, a choice, a number or a date counts as a correction.
- **Auto** (vaccine checks: approve "all in order"; form checks: approve clean weekly checks and intake forms) can only be switched on after 95%+ agreement over 30+ decisions in 4 weeks; the server checks. While on, 1 in 10 still goes to a person (a spot check); if people disagree with more than 1 in 10 of the last 20, Auto switches itself off and the admins get a notification. Switching Auto on or off is in the activity log.
- **Worth a look** lists, neutrally: a decision changed back on the same item within a day; 5+ decisions on AI-checked items within 2 minutes; one person agreeing with the AI 25+ points less than the rest of the team (10+ decisions each).

## Where the work goes (Pulse)
For learning how the app is used and why, so the next automation picks itself (migration 059). **Pulse → Where the work goes** shows, for the range: what the office did by hand and what trainers did, side by side, with counts, who, and how long after a thing came up; the one-tap reasons people gave when they overrode the app (a form marked not needed or missed, a To do item closed by hand, a client item closed); deal properties people changed in HubSpot itself (read once a day from HubSpot's own history, people only, not the app or workflows); and what the app did on its own in the same range. This is for the monthly review of what to automate, not for correcting anyone.

## Office brief (the connector, for Sean's Tower)
`office_brief` on the Claude connector returns To do in the sections a Slack post wants, in one call: decisions for Sean (a client question about money, a refund, cancelling or dates: owned by Sean, first on To do), calls to make, urgent messages, office questions, clients whose worries are adding up (2+ office or urgent messages in 7 days), trainers' messages, dogs starting soon, dogs going home with the handover's state, and counts. Each item has its owner (the trainer's POC), the days open, new / still open, the reminder history and a suggested message. `new: true` returns only what appeared since the last such call (an hourly feed in one cheap call). The agent's instructions are in `docs/comms-agent.md`.
- `new: true` keeps a "since" marker **per caller** (`caller`, required with `new: true`), so one caller never uses up another's new items. The app's own posts use the names `app` and `app-live`.
- **The app posts the brief itself** (`lib/briefPost.ts`, no AI): to Buzz #flagged-ongoing at 6 AM and 4 PM Eastern, and a new-only post on the hour from 7 AM to 10 PM when something has come in. Off until switched on (Pulse → Office → Office brief in Buzz), for the move off Slack. `BRIEF_BUZZ_CHANNEL` to post elsewhere.
- **Risk** counts as urgent: legal hints, chargebacks and disputes, bad reviews, welfare worries and politely worded complaints (Claude's prompt and the fallback rules). They're To do items until someone says how they were handled.
- **Decisions for Sean** cover every money question (refunds, compensation, credit, money back, prorating, discounts, balance, fees, dates) and the app's own "refund or partial pay?" and "check pay and refund" items.

## Watch list, client notes and wins (migration 060)
- **Watch this dog** (dog page header, admins): with a one-tap reason. While watched, the dog is in the office brief with what's happened since the last brief (new messages, urgent ones, the latest client message). Stop watching on the same button; it drops off 7 days after the dog goes home.
- **Client notes** (dog page, admins and the dog's trainer): standing things everyone should know about the client. Admins can mark a note office only. Shown on the trainer's dog page (not office-only ones) and with dogs going home in the brief.
- **Wins**: client messages praising the trainer or the progress are picked up with the message labels (Claude, with a rules fallback). They're in the brief, and per trainer on Pulse → Trainers.
- Also back in: vaccine and vet questions go to the office; Claude re-reads labels the simple rules made; a trainer isn't reminded about a waiting client once the office has it.

## QA box (migration 061)
**QA flag** on the dog page header (admins), with a one-tap reason. It does what the Tower's STEP 8d did, the moment it's pressed (`lib/qaBox.ts`, no AI): finds the client's contacts on the HubSpot deal plus duplicates sharing their email or phone; ticks `qa_flagged` and `mailer_hold` where not already (never unticks); moves their Follow Up Management deal (pipeline 801784332) to Manual Only (1467103810), only from In Conversation, Outreach, No Response or Waiting on Client, and only when `skip_fum_automation` isn't ticked. Checked again 20 minutes and a day later: `mailer_hold` restored, a live Mailer sequence parked (`dw_campaign` "-", step "0", `dw_next_send` ""), a deal that slipped out of Manual Only moved back. Every flag is recorded (`qa_flags`); a client with no contacts on the deal is listed to do by hand.

## The rest of the Tower, in the app (migration 062)
- **Case update** (dog page, admins): the team's update on a client's case goes on the HubSpot deal as a note at once, word for word ("Update from <first name>, <Weekday d Mon>: …"), with optional actions: close the client's open ticket (stage 4); follow-up declined (Follow Up deal to Not Interested); session booked (`follow_up_session__1/2/3`, and its Scheduled stage unless the deal is in Manual Only or Under Review). Before a stage move `skip_fum_automation` is ticked so nothing automated goes out, except a booked session for a client with no Mailer hold and no QA box (then only the date: FUM 20 sends the normal confirmation). Never a past date or over a date already set; with two follow-up deals, neither is changed. "Needs Sean" puts it under With Sean in the QA daily until marked settled. Replaces replying to the QA daily email.
- **QA daily email** (`lib/qaDaily.ts`, no AI): weekdays from 6:30 AM Eastern to Jeroni and Anita, Sean and Pedro copied (`QA_DAILY_TO`, `QA_DAILY_CC`); Monday covers Friday through the weekend. The To do count per person, new cases (QA flags), cases moving (case updates), With Sean (case updates marked for him and the decisions on To do), tickets that need a push (waiting for QA reply, high or urgent, quiet 3+ days, unassigned), follow-ups due (Under Review, In Conversation quiet 7+ days), flagged in HubSpot, to flag by hand, and the top 3 oldest items. Off until switched on (Pulse → Office). It doesn't read the Slack QA channels or Gmail as the Tower did: cases reach it through the app and HubSpot.
- **Trainer ratings** (`lib/ratings.ts`), Sean's rule over the last 7 days: a miss is a day in care with no photo or video, or a client waiting over 3 waking hours; 0-1 green, 2 amber, 3+ red; a client complaint about communication is red. On the Tower page.
- **Tower page** (`/a/tower`, admins; linked from Pulse → Office): risk and decisions, trainer ratings, the watch list, wins, the QA box and case updates.

## Terms & Conditions: the record and the welcome email (migration 063)
- The name field in the before-training details now links the Terms & Conditions ("Read the Terms & Conditions", new tab) before they type their name.
- When a client types their name (in the app, on their personal before-training link, or on the HubSpot form), the app records it: name, email, time, IP and device (in the app), and the terms version. The record is on **/a/terms**.
- Once per client deal, and only before training starts, they get a warm **"Welcome to Dogwise Academy"** email: what happens next (pickup day, trainer, updates every 24 hours, replies within about 3 hours, 9am-10pm), the handover and a month of support, and the packing list (attached when the app can open it, always linked). Only a small line at the bottom says a copy of what they agreed to is attached: a PDF with the record and the terms' text.
- The terms' text and "How we use their information and the app" are pasted on /a/terms (each save is a new version). Until the terms are pasted, the copy names the version on the website. The information section is a starting point to be checked.
- Clients see a "Packing list & program guide" link in their chat. `PACKING_LIST_URL` / `PACKING_LIST_DRIVE_ID` and `TERMS_URL` change the sources.

## Who owns what on To do (Sean's owners-first rule, 19 Nov)
Only a real money ask (a refund, a credit, compensation, money back) is a **Money ask (Sean decides)**: Jeroni's case, Sean deciding, first on To do and one "With Sean" line in the brief. Extensions, date changes, postponements and longer programs are an office question for the dog's POC (a longer program raises no refund; pay follows the days).

## Texts to trainers
The app's reminders text a trainer at most once every 12 hours, and the text never lists what's late or who's waiting: "Hi Sam, a quick nudge from Dogwise 🐾 You've got a few things waiting in the app when you get a sec" with the link. The details stay in the app and the phone notification. The email fallback (no phone number) reads the same. Texts the office sends from a To do item (Send as text) are their own words, as before.

### The agreement, at the end of the before-training details (migration 064)
The name no longer sits under "Vet and emergencies". It's the last part, **Your agreement**: a link to the exact Terms & Conditions pasted on /a/terms (public at **/terms**), a tick box ("I have read and agree to the Dogwise Academy Terms & Conditions") and their full name. Both are needed: the server refuses a client's signature without the tick. Same in the app and on the personal link. The checklist has "Agree to the Terms & Conditions" as its own item. The record keeps the tick and a SHA-256 fingerprint of the exact terms text, and the PDF is a formal **Record of acceptance** (logo, record number, the details as a table, the typed signature, date, page footers), then the full terms and the information section: what a payment provider asks for in a dispute.

## Follow-up only (dogs not in the app)
A dog whose program finished before the app (or was never booked in it) can still have its follow-ups in the app (migration 065):
- **Trainer:** Reports tab, then **Follow-up sessions**. If the dog isn't in the list: **Ask the office to add a dog** (dog and client name). It goes on To do and pushes the office.
- **Office:** the To do item opens Book a dog with **Follow-up only** ticked and the trainer picked: add the HubSpot deal and the program's real (past) dates, then Book.
- The trainer is notified and can book, log and be paid for its follow-up sessions (session pay and miles, as usual). A chat is made but the client isn't invited: use the Invite box on the chat to bring them in.
- Left out: lane and kennel checks, forms, training videos, program pay, the "New booking" email, Pulse, trainer ratings, and both HubSpot syncs (dates and progress), so nothing in HubSpot changes except the follow-up fields when sessions are logged.

## Won but not booked: a page before the booking
Dogs → **Not booked** lists every deal that's Closed Won in HubSpot with no booking in the app yet (the same ones To do shows). Each opens **/a/deals/<deal id>**: the deal's program and dates, and everything the client has already filled in on their before-training link (their own details and each dog's), read-only, with **Book this dog**. The "Dog" button on the To do item opens the same page. Nothing is created by looking: no chat, booking, forms or reminders until it's booked.

## Pulse, tidied
Office is now: the numbers; **Right now** (the six counts and To do waiting on the office, by owner); **Clients and bookings** (who hasn't heard from Dogwise, who's below the promised frequency, balances owed, bookings and cancellations in the range, incidents); and **How To do is being handled** at the bottom. Pickups and drop-offs (already on To do) and the two trainer lists (on the Trainers view) are gone from Office. The AI switches and counts, the Buzz brief switch and the QA daily switch moved to their own tab, **AI and automation**.

## How the office works (a private page)
**/a/pulse/people**: for each office person, a weekday-by-hour grid of their actions in the app (US Eastern), a typical day's first and last action, the share of clicks in quick runs, the share late at night, what they do most, their deal changes in HubSpot, and a day-by-day count; 7, 14, 30 or 60 days. Only the emails in `PEOPLE_INSIGHTS_EMAILS` (alma@ by default) can open it: everyone else gets "not found". There's no link in the menus; for those allowed, a faint dot sits after the "Snapshot of … Refresh" line at the top of Pulse. The hour-by-hour strip that was on Where the work goes moved here.

### Vaccine records from the HubSpot form
The app's vaccine check now reads the files clients upload on the HubSpot form too, not only ones uploaded in the app: it asks HubSpot's Files API for a short-lived download link (the HubSpot private app needs the **files** scope; without it, "Check with AI" says so and nothing else changes). PDFs and JPEG, PNG, WebP or GIF photos up to 4.5 MB are read. The 10-minute check picks up dogs starting in the next 30 days whose records came on the form and haven't been approved, marked missing or read yet, one per run. An admin still confirms, and that decision now counts toward the approval rate.

### Vaccine checks: why so few ran, and the fix (Nov 24)
The 10-minute AI job did handover drafts, then form checks, and only then vaccines, and only if under 12 seconds had been used: almost never. Of 33 dogs with records uploaded in the app, 2 had been read. Now the job takes turns: every other run vaccines go first (two dogs, up to 40 seconds), newest upload first. A record that can't be read is marked "needs a person" instead of being retried forever in front of the others. And it catches up: records a person decided on in the last 45 days are read too, and that person's decision is logged against the reading, so the approval rate reflects the work already done.

### The weekly health check is checked, never filled in
Speak doesn't fill in weekly health checks (no button on that form, and the server refuses it): the check is the trainer's own observation of the dog. The AI still checks every one against the weekly checklist, for the office only; trainers never see the check.

### Teaching, not just checking (migration 066)
- **Before a trainer sends a form**, Submit first takes a look (a few seconds, "Checking…"): the same checklist the office uses, the form as it is, and the dog's chat. If something's missing, up to three short tips written to the trainer ("You said yes to skin, but not where or since when"), with **Fix it** or **Send anyway**; a health worry adds "and tell the office in the chat". It never writes their answers. Slow or broken: the form just sends. Clean: "Looks good. Send it?".
- **Handover drafts** stay, with a clearer note at the top: "We filled in what we could, but it isn't finished", and what only the trainer can add.
- **The weekly health check** is never filled in by the app (no Speak there).
- Every look is kept (`form_coaching`) with what happened: **right first time**, **fixed after a nudge**, or **sent anyway**. Pulse → AI and automation shows the counts under Form checks.

### Smaller videos in the chat
Picking a video over 1 MB in a dog's chat asks once: make it smaller so it sends much faster, or send at full quality. Smaller = made on the phone before sending (lib/videoShrink.ts, Mediabunny over the browser's own video encoder): the long side at most 1920 px (1080p), about 3 Mbps, H.264 MP4, the sound as recorded, with a percentage while it works. Anything that can't be done (an older phone, a format it can't read, the sound would be lost, or no real saving) sends the original, as before. Chat only for now; form uploads are unchanged.

## To do: three shelves and Park (migration 068)
To do is sorted by whose move it is:
- **Needs you** (red): the office's move now. Several items about one trainer fold into one card ("Amanda Kranz: 5 things"): one call covers them, one Park parks them.
- **Waiting** (amber): the office has acted and is waiting on someone. Each row says who did what and when it's back; "Bring back now" undoes it.
- **The app is on it** (grey, folded): not the office's yet. Late forms still being reminded, and dogs that aren't ready more than 3 days before their start.

**Park** = "I've done my bit, check back in…": two taps (what you did; in 4 hours, tomorrow 9 AM Eastern, or in 2 days). The item comes back by itself when the time is up, saying what was done ("Back: Anita called the trainer on Sun 5:00 PM. It's still open."), or disappears if the trainer or client acts first. **Three parks at most**: the third button reads "Final park"; after it the item can't be parked again and stays in Needs you until it's dealt with. A client who has waited over 24 hours can't be parked, only answered; a form to review can't be parked. Parked items aren't counted in the menu badge, the office brief or Pulse's "waiting on the office". Every park is kept in `todo_parks` (who, what, when, about which trainer).
Rows are slimmer: the main action and Park as buttons, Dog and HubSpot as links, and "What the app already did" folded away. The client's wait is worked out live.

## Flagged forms must be acted on (migration 069)
A form the app's check flagged ("look at this first"), or with a health answer that isn't "all fine", can't be approved until every flag is ticked with a note of what was done (`lib/formFlags.ts`; the server refuses it otherwise). Each one is kept in `report_flag_acks` with who and when (before the migration is run: in the activity log). Sending a form back needs no ticks.

## Messages to trainers, said 75 ways (`lib/messageBank.ts`)
The app's nudge (text and email), the office's three suggested check-ins (no update, client waiting, late form) and the form reminder's greeting each have 75 wordings: 5 openers × 5 asks × 3 sign-offs, written by hand. A trainer's place in the rotation moves on each time, so two in a row never match. Edit the lists to change the wording.

## Smaller fixes (Nov 25)
Next.js 14.2.35 and nodemailer 10.6. Saving a payslip writes the new lines before removing the old ones, so a failed save can't empty it. "Stop these emails" now asks on a page with a button (mail scanners opening the link used to switch the emails off). Setup: after `schema.sql`, run every file in `supabase/migrations` in number order.

## Ending a stay, extending it, and pro bono days (migration 070)
All on the dog page, admins only. Pay follows by itself (`lib/payroll.ts`, `draftLines`); payslips already approved are never touched, and the person is told when one covers days that changed.
- **Cancel training**, once the training has started, asks "Is this a mid-training cancel?". **Yes**: cancelled as before (HubSpot Client Status, the trainer's calendar), plus the day the dog left and "pay the days with the trainer" or "no payment"; only the client's refund goes to Sean. **No, finished early**: the program ends on the day the dog left, the new end date goes to HubSpot, and nothing goes to Sean. Same pay question.
- **Extend**: a new drop-off date, written to HubSpot (the deal's end is the last dog's). Paid at the trainer's usual day rate, or **Pro bono**: the kennel stays taken and the dog is tracked, but the added days aren't on the payslip (`bookings.unpaid_days`, the last days of the stay).
- **Booked by mistake? Remove it** (before pickup): deletes the booking quietly. Nothing to HubSpot, the client or Sean; the deal's chat moves to the trainer who still has the dog; the other trainer's calendar is cleared if the box is ticked. Kept in the activity log.
- Booking a deal that is already booked with another trainer is refused ("use Change trainer") unless "Book anyway" is ticked.


## Extensions and their money (migration 074)

Until now the client's side of an extension lived only in HubSpot, typed by hand: **Program extension** ("1 week ext"), **Extension cost**, the end date, and a note. The app read none of it, so the dog's page showed the program as paid and nothing about the extension. Now:

- **Extend** (dog page, Actions) also asks what the client pays for the extra days (typed each time) and how: **Send a payment link**, **Already paid** (pick the day), or **No charge**. One press moves the end date, adds to Program extension and Extension cost, leaves a note on the deal, makes a Stripe link for just the extension and emails it to the client (`lib/extensionData.ts`). **Pro bono** is separate: it is about the trainer's pay, "no charge" is about the client.
- **Under Payment** on the dog's page, each extension has a line: period, price, paid, status, payment link. From there: email the link again, or "Paid another way" (switches the link off and counts the payment).
- **Amount Paid counts extensions.** A paid extension is added to HubSpot's Amount Paid, so it can reach Net Deal Amount (Amount + Extension cost). The status goes to Remaining Balance Due while an extension link is unpaid and back to Paid when everything is in; Refund, Program Cancelled and Delayed are never touched. "Already paid" never pushes Amount Paid past Net Deal Amount, so a payment someone added by hand isn't counted twice.
- **Typed straight into HubSpot?** For dogs still to go home, the 30-minute sync gives the extension a line: with the typed Extension cost and "Is it paid?", or "Needs a price" when only the end date moved (dog already in training). Those sit on To do until someone answers. Nothing is billed from a HubSpot edit alone.
- **To do** also shows an extension link unpaid for 3 days, or with the dog going home within 2.
- Deals with no extension line behave exactly as before (`recordPayment` in `lib/money.ts`). Rules are in `lib/extensions.ts` (pure, tested).


## Control: page rights and locked logins (migration 075)

Until now every admin could open every office page, a staff login was made by hand in Supabase, and making someone "inactive" didn't stop them signing in. Now:

- **Names** (`staffName` in `lib/access.ts`): an owner's own, then the name HubSpot has (read into the person's line every time HubSpot is read), then the name on their app login, and if none of those is a real name ("Dogwise Admin" isn't), their email.
- **Add a person** who isn't a HubSpot user (migration 077): name, email, pages. They're tagged "Added by hand", get a login and a sign-in email with their first page, and reading HubSpot leaves them alone. **Keep** on a flagged login does the same for one that's already there. **Remove** takes a person off: their pages go and their staff login is deleted (a trainer's or client's login is never touched; if the login can't be deleted it's locked for good). What they did stays in the log. A HubSpot user stays listed, with no login, because the list is HubSpot's users; someone removed who becomes a HubSpot user again reappears with no pages.
- **Two owners**, written in `lib/access.ts` (`OWNERS`, and `OWNER_CARD` for their names and what Control calls them: Alma is the Night's Watch, Sean is Owner). They always have every page plus **Control** (`/a/control`, linked from the side menu and from Your account), and can't be locked or changed from the app. To change who the owners are, change that list and deploy.
- **Page rights.** In Control, each person has a tick box per page: To do, Dogs, Chats, Sales, Trainers, Payslips, Tower, Pulse, Settings (Terms and form checklists), Activity log, My sales. The side menu shows only their pages, opening a page they don't have takes them to their first one, and the pay, settings and sales buttons refuse too. Ticking a first page for someone with no login makes it and emails them a sign-in code. The login's role follows the pages (any office page = admin, only My sales = sales). Pulse and the Activity log also still open for the `PULSE_EMAILS` / `LOG_VIEWERS` lists.
- **The people come from HubSpot's active users**, read every 30 minutes (with the sales sync) and whenever Control opens. A new HubSpot user appears with no pages. Someone who **was** a HubSpot user and no longer is has their login locked and their pages turned off by themselves; if they're added back, that lock comes off. A staff login HubSpot has never known (a shared login) is only **flagged** and keeps its pages until an owner decides. If HubSpot can't be read, or half the staff would vanish at once, nothing is changed and the log says so.
- **Locks**, for any login (staff, trainer or client, by sign-in email): 24 hours, 7 days, until a date, or until unlocked. A lock turns them away at once in the app (`/locked`), bans the login in Supabase for the same time, ends open sessions, removes their phone's notifications, and makes the database's own `is_admin()` / `my_trainer_id()` checks say no. Nothing is deleted. A timed lock opens again by itself.
- **Before the migration is run** nothing changes. Page rights are enforced by the app, not row by row in the database: an admin login without the Payslips page can't open it or use its buttons, but the database would still answer that login directly.
- Rules: `lib/access.ts` (pure, tested). Data, HubSpot and Supabase: `lib/accessData.ts`. The check on every page: `lib/accessFor.ts`, used by `getViewer` / `requireRole(role, page)` in `lib/data.ts`.

## Pulse: Overview, Trainers, App use (migration 076)
Pulse opens on **Overview**: six questions, each one number for the range against the same number of days before it, with a bar for every week (the weeks inside the range are dark). Clients: dogs that got an update each day, how long clients wait for a reply, clients left waiting. Trainers and office: forms on time, reminders needed per dog each week, how fast To do is cleared. A strip on top names what got **Better**, **Worse** or stayed the **Same** (a wobble under 2 points, or 5%, is "same"). Then **Right now** (dogs with no word for 24 hours, clients waiting, forms late, problems people hit) and five trainers who could use a hand next to five doing great. Weeks from before there was anything to count are left out, not shown as zero. The sums are the ones Pulse always used (`period` in `lib/pulse.ts`); the page is `lib/pulseOverview.ts`.
- **Trainers** is one line each: daily updates, replies, forms, reminders (and times the office stepped in), score, with a dot for on track, slipping or behind. Sort by any column; "Needs a hand first" is the default.
- **App use** is about chats: how many trainers and clients opened one in the range (office: used the app), people each day for four weeks, when they open them, what brought them in (a notification, or by themselves), badges seen, sign-ins, who has **gone quiet** (a dog today, no chat opened in 3 days), everyone with their last 14 days, and the **problems people hit**: error screens and anything that failed, one line per kind of problem with the names of who hit it. Tap a line for what the app said (counted) and each time it happened: who, when, on which dog or screen. Nothing there needs the Activity log. The Claude connector's own slips are listed last and not counted. Names are the person's own (the trainer, the client, the name Control has); a login with no real name shows its email, never "Dogwise Admin".
  A day counts as "opened a chat" if they opened a chat screen (`chat_opens`, written by the chat screen from migration 076 on), their read mark moved, or they posted. So the weeks before 076 are filled from messages, read marks and the activity log, and "what brought them in" appears once there are opens to count. `pulse_use` adds it up per person per day in the database; `lib/pulseUseData.ts` reads it and `lib/pulseUseView.ts` works it out.
- **More** holds the Office lists, Where the work goes, and AI and automation, unchanged. Sales is unchanged. The Claude connector's Pulse is unchanged.
- Until `076_chat_opens.sql` is run, App use says so and everything else works.

## Cases: the HubSpot tickets, worked from the app too (migration 078)
A case is a HubSpot ticket in the Support Pipeline. The app keeps a copy (`cases`, one row per ticket) so To do, the dog page, the chat, the Tower and Pulse can show it without calling HubSpot, and the two stay the same both ways:
- **App → HubSpot.** Every change made in the app (`lib/cases.ts`: `openCase`, `updateCase`, `closeCase`) is written to the ticket first, then that ticket is read back and the copy saved. If HubSpot refuses, nothing is changed in the app. A line added to the log is appended to the description HubSpot holds at that moment (never to the app's copy), dated the way the team writes theirs ("Dec 4, Alma: …").
- **HubSpot → app.** `syncCases()` runs on each HubSpot check (`/api/hubspot/sync`) and from "Refresh from HubSpot" on the Cases page (which also reads by itself when the copy is over 10 minutes old): every open ticket plus every ticket changed since the last read; all of them the first time. Only rows that differ are written, and the log is never read back from the database. Opening a dog's page re-reads that dog's open case when the copy is over 2 minutes old (capped at 2.5 seconds). A ticket closed, reopened, merged or deleted in HubSpot follows.
- **What the copy works out** (`lib/caseRules.ts`, no database in it): the `[Sean]` / `[FU]` / `[Refund]` tag from the subject; the deal (the ticket's association), then the booking (the dog named in the subject, a live booking before a cancelled one); the trainer (the ticket's Trainer field, else the trainer named in the first lines of the description, else the booking's); the last "Next step: …"; how long it has been at its stage and how long with Sean (from the ticket's history the first time, then from what changes).
- **Where it shows.** A chip ("Case open · Refund · Waiting for the client · 3 days") on the dog page, on every To do item about that client, and in the chat's header. **Cases** (`/a/cases`, from the tile next to the Tower strip on To do, and from the Tower): With Sean, Gone quiet, Open, and closed in the last 30 days; each opens to the same controls as the dog page. Pulse → Trainers and the Tower list cases per trainer.
- **To do.** A `[Sean]` case is one of Sean's decisions, with how long he's had it. A case that has sat past its stage's time with nothing new comes back as "Case gone quiet" (`CLOCK` in `lib/caseRules.ts`: New 1 day, Waiting for the client 4, Scheduling follow-up 5, Follow-up confirmed 10…); touching the ticket in either place restarts the clock.
- **Opening one from the app** (dog page, or "Open a case" on a client item on To do): a ticket in the team's format (first line "Client X/Dog | trainer | place | program | weeks | paid | dates"), stage New, the reason, priority and Trainer field set, owned by whoever holds the open cases, linked to the deal and its contacts, and the QA box ticked in the same step unless unticked. One open case per client: a second is refused and the first is shown.
- A **Case update** on the dog page still goes on the deal as a note; when the client has an open case it is also added to the case's log, and "Needs Sean" passes the case to Sean.
- Token scope: `tickets` (already used to close tickets). Pages: anyone with the Tower page.

## HubSpot "Ongoing" (All good / Warning / Needs attention): two fixes (Dec 4)
The app writes the deal's Ongoing field while the dog is in care (`lib/programSync.ts`).
- **A weekly check marked Missed no longer keeps the deal on Warning.** In the app it's settled (off To do and the late list, kept for the deduction), but the sync still counted it as late, so the deal said Warning until the dog went home. Its "Weekly report #n received" box still says No.
- **Once the dog is home, the app clears what it last wrote there**, once (HubSpot's history must say the last change was the app's). It used to stay, so finished programs said Warning. A value someone sets by hand after that is left alone. This reaches deals whose program ended in the last 30 days; older leftovers (mostly set by hand before the app) are untouched.
While the dog is in care the app still owns the field, so changing it by hand in HubSpot is undone on the next run.

## Postponed and booked again: the chat and the dogs follow (Dec 4)
A dog postponed (its booking is cancelled, the deal goes on Standby) and booked again later, often with another trainer, has a cancelled booking left on the deal for each time. Two things went wrong with that, both fixed:
- **The chat stayed with the old trainer until pickup day**, so the new trainer couldn't write to the client before pickup (Lexi: booked with Nicole, chat still Devon's). Now the chat belongs to the trainer who has the dog today, or before pickup to the trainer of the next booking that isn't cancelled (`chatOwner` in `lib/chatOrder.ts`). It moves when the booking is made (`lib/chat.ts`) and on every 10-minute chat check, which also catches chats already stuck. A split (trainer change mid-training) still moves on the change day.
- **Cancelled bookings counted as dogs** in Before training: one tab each, "HubSpot says 1 dog, 3 booked", a "not ready" To do item each, and the client's answers attached to the wrong one. Now a deal's dogs are its bookings that aren't cancelled (`dealDogs` in `lib/pretraining.ts`); all of them only when every booking on the deal is cancelled.
- **A dog booked again keeps what was saved on its cancelled bookings** (same deal, same dog name): answers it doesn't have yet, and the vaccine records with their check when it has none (`carryOver` in `lib/pretraining.ts`, on the 30-minute HubSpot read). Its own answers always win; the cancelled rows are left as they were. And a dog shows in its right place on the deal (dog 1 = the client's answers on the HubSpot contact) at once, not after the next read.
"Change trainer" on a booking is still the cleanest way to move a dog that hasn't been postponed: same booking, deal, chat and forms.

## Food is its own HubSpot property (Dec 4)
"What food does your dog eat?" used to be saved into the HubSpot contact's **Company Name** (`company`): the old HubSpot intake form was built on that box with its label changed, and the app followed it. It's now saved into **"What is your dog's current food and feeding schedule?"** (`what_is_your_dog_s_current_food_and_feeding_schedule_`), set in one place: `FOOD_KEY` in `lib/pretrainingFields.ts`. The app no longer writes Company Name. Food answered before the change still shows and still counts as answered (`withOldFood` reads Company Name when the food property is empty), so nobody is chased again; once the old values have been copied across in HubSpot and Company Name cleared, that fallback simply stops being used. The deal's Food box is filled as before.

## Fewer database requests (Dec 4)
Supabase counted 3.3 million requests in six weeks, and about a third were jobs asking once per dog for things they could ask once, or writing when nothing had changed. Fixed:
- **The 30-minute HubSpot reads** (`lib/pretraining.ts`, `lib/hubspotSync.ts`): what's open on To do is read once (`openIncidentRefs` in `lib/incidents.ts`), so a dog with nothing to close costs no write (it was two or three per dog, every run); a deal whose HubSpot answers haven't changed isn't written again (one write stamps all of them "read just now"); the deal's dogs and chats come from the lists already read instead of one read each.
- **AI settings** (`lib/aiSettings.ts`) are kept for a minute per server instance instead of being read for every waiting chat; `/a/ai` always reads them afresh, and saving forgets the copy.
- **An open chat screen** no longer writes "read up to here" on every 15-second check, only when a message arrives that it didn't have.
Not changed: the chat check still asks per waiting chat for its unanswered messages (two reads each, every 10 minutes).

## The number on the app's icon
On iPhone, iPad and installed desktop apps the home-screen icon carries the number of things waiting for that person: the same red numbers as the menu, added up. The app sets it when it's open (`components/AppBadge.tsx`) and the service worker sets it when a notification arrives (`public/sw.js` asks `/api/badge`), so it stays after the notifications are swiped away and clears once they've dealt with them. Android has no such number: its dot comes and goes with the notification, so there the reminders are the way back in. Notification links carry `?n=1`, which is how Pulse knows a notification brought someone in.

## Snout to tail: health check media waits for the office (migration 071)
Photos and videos added on a weekly health check are called **Snout to tail** and no longer go into the dog's chat when the trainer adds them. They are saved with the form (the booking's Drive folder, not the chat's "All media" folder). The office watches them on the form; a form with media is never approved automatically. They reach the client only through **Send media in chat**: a tick when approving, or the button on the approved form afterwards. Sent once, as the office, logged. The trainer's form says in red "This will be shown to the customer". Intake (pickup) and handover media are unchanged. The trainer's pre-send tips now say "message the Dogwise team" for a health worry, never "the chat".

## Payslip dates, who wrote a message, follow-up trainers' chats (migration 072)
- **Dates on these payslips** (Payslips, above the list): the Submitted and Paid dates printed on that pay run's payslips. The paid date is the run's paid date everywhere; the submitted date only changes what the payslip says (`pay_runs.shown_submit_date`), never which run it is.
- A message from the office says who wrote it: "Anita, Dogwise team" (first name from their profile; a profile with no real name stays "Dogwise team"). Chats (the database stamps it), the trainer's team thread, office check-ins and scheduled messages. The app's own automatic posts stay "Dogwise team".
- A trainer added to a chat for the follow-ups now has that chat in their Chats list (it only opened from the notification before).

## Trainer streaks and badges (migration 073)
Approved 28 Nov 2026. Trainers see how they're doing as a game, never as a grade: no red bars, no ranking, nothing taken away.
- **Where:** one card on Today, under the day's work (`components/StreakCard.tsx`), and a Badges page under Me (`/t/badges`). No new tab.
- **Streaks:** per dog (per chat), one update a day in the dog's chat; a message counts. A missed day can be saved once a week per dog by a photo or video with a few words the next day. Days with no dogs pause a streak (`lib/badges.ts`, pure and tested).
- **Badges:** 26, each Bronze to Platinum with levels several times apart, and 12 hidden ones. They count days and finished things, never single photos. The film each name plays on is shown under it. What each counts: `lib/badgeData.ts`.
- **No backlog:** everything counts from the day migration 073 was run (`app_state.badges_from`). The exception is time with Dogwise: an admin sets **Started with Dogwise** on the trainer's page.
- **The data:** the 10-minute job writes one row per dog in care for today and yesterday (`trainer_dog_days`); levels reached are kept in `trainer_badges`. The office's own numbers (Pulse) are untouched: a saved streak is still a missed day there.
- **Turning it down:** on the Badges page a trainer can stop the "new badge" card, or hide streaks and badges altogether. The app sends no notification about badges.
