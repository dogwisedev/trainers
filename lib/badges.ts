// Trainer streaks and badges: the catalogue and the rules, with no database in here (so they can be tested).
// The design this follows was approved on 28 Nov 2026. Each badge has up to four levels (Bronze, Silver, Gold, Platinum),
// each several times harder than the last; hidden ones have one level and show as "?" until earned. `origin` is the film
// (or show) the name plays on, shown under it. A badge counts DAYS or finished things, never single photos, so it can't be
// farmed in an afternoon. Nothing is ever taken away. What each one counts is worked out in lib/badgeData.ts.
export type BadgeDef = { id: string; name: string; origin: string; what: string; group: string; icon: string; levels: number[]; unit: string; hidden?: boolean };
export const TIERS = [{ key: "bronze", name: "Bronze", color: "#B4703A" }, { key: "silver", name: "Silver", color: "#7F8899" }, { key: "gold", name: "Gold", color: "#C9960C" }, { key: "platinum", name: "Platinum", color: "#3FA7B5" }] as const;
export const BADGE_ICONS: Record<string, string> = {
 "back": "M9 6L4 11l5 5 M4 11h11a4.5 4.5 0 0 1 0 9h-3",
 "beacon": "M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M12 13v8 M8 7a5.5 5.5 0 0 0 0 8 M16 7a5.5 5.5 0 0 1 0 8 M5 4.5a9.5 9.5 0 0 0 0 13 M19 4.5a9.5 9.5 0 0 1 0 13",
 "bolt": "M13 3L5 13h6l-1 8 8-10h-6l1-8z",
 "camera": "M4 8h4l1.5-2h5L16 8h4v11H4z M12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z",
 "cap": "M2 9l10-5 10 5-10 5z M6 11.5V16c2 2 10 2 12 0v-4.5 M22 9v6",
 "clap": "M4 10h16v9H4z M4 10l1-4 15 2-1 2 M8 6.5l2 3.5 M13 7.2l2 3",
 "clip": "M8 4h8v3H8z M6 5H5v16h14V5h-1 M8.5 14l2.5 2.5 4.5-5",
 "crate": "M3 8l9-4 9 4v10l-9 4-9-4z M3 8l9 4 9-4 M12 12v10",
 "crown": "M4 19h16 M4 16L3 7l5 4 4-7 4 7 5-4-1 9z",
 "dusk": "M2 20h20 M4 16h16 M7 16a5 5 0 0 1 10 0 M12 5v3 M5 9l2 1.5 M19 9l-2 1.5",
 "flame": "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z",
 "glass": "M6 3h12 M6 21h12 M7 3c0 5 5 6 5 9s-5 4-5 9 M17 3c0 5-5 6-5 9s5 4 5 9",
 "heart": "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.4A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
 "house": "M3 11l9-7 9 7 M5 10v10h14V10 M10 20v-6h4v6",
 "lens": "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z M15.5 15.5L21 21",
 "loop": "M4 11a7 7 0 0 1 12-4l2 2 M18 5v4h-4 M20 13a7 7 0 0 1-12 4l-2-2 M6 19v-4h4",
 "memo": "M6 3h9l4 4v14H6z M15 3v4h4 M9 11h7 M9 14h7 M9 17h4",
 "news": "M4 5h13v14H6a2 2 0 0 1-2-2V5z M17 9h3v8a2 2 0 0 1-2 2 M7 9h7 M7 12h7 M7 15h4",
 "quote": "M5 6h14v10H10l-4 3v-3H5z M9 10h6 M9 13h4",
 "reel": "M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4 M12 10v4 M10 12h4",
 "rocket": "M12 3c3 2 4 5 4 9l-2 3h-4l-2-3c0-4 1-7 4-9z M8 13l-3 3 3 1 M16 13l3 3-3 1 M11 18l1 3 1-3",
 "shield": "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3z M9 12l2.2 2.2L15 10",
 "star": "M12 3l2.5 6 6.5.5-5 4.2 1.6 6.3L12 16.5 6.4 20 8 13.7 3 9.5 9.5 9z",
 "sun": "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6L7 7 M17 17l1.4 1.4 M5.6 18.4L7 17 M17 7l1.4-1.4",
 "target": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
 "timer": "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M12 9v4l3 2 M9 2h6 M12 2v3",
 "twins": "M8.5 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M15.5 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
 "what": "M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4 M12 18h.01"
};
export const BADGES: BadgeDef[] = [
 {
  "id": "daily_beagle",
  "name": "The Daily Beagle",
  "origin": "Spider-Man",
  "what": "Days you sent a client a photo",
  "group": "Updates",
  "icon": "news",
  "levels": [
   5,
   30,
   120,
   365
  ],
  "unit": "days with a photo"
 },
 {
  "id": "show_progress",
  "name": "Show Me the Progress",
  "origin": "Jerry Maguire",
  "what": "Days you sent a training video",
  "group": "Updates",
  "icon": "clap",
  "levels": [
   5,
   25,
   100,
   300
  ],
  "unit": "days with a training video"
 },
 {
  "id": "groundhog",
  "name": "Groundhog Day",
  "origin": "Groundhog Day",
  "what": "Your longest run with every dog updated",
  "group": "Updates",
  "icon": "loop",
  "levels": [
   7,
   30,
   90,
   365
  ],
  "unit": "days in a row"
 },
 {
  "id": "good_morning",
  "name": "Good Morning, Dogwise",
  "origin": "Good Morning, Vietnam",
  "what": "Days your first update went out before 10 am",
  "group": "Updates",
  "icon": "sun",
  "levels": [
   5,
   30,
   120,
   365
  ],
  "unit": "early days"
 },
 {
  "id": "before_sunset",
  "name": "Before Sunset",
  "origin": "Before Sunset",
  "what": "Days every dog was updated before the 6 pm reminder",
  "group": "Updates",
  "icon": "dusk",
  "levels": [
   7,
   30,
   100,
   300
  ],
  "unit": "days"
 },
 {
  "id": "signal",
  "name": "The Signal",
  "origin": "Batman",
  "what": "Times you answered a worried client inside 30 minutes",
  "group": "Clients",
  "icon": "beacon",
  "levels": [
   3,
   10,
   30,
   100
  ],
  "unit": "quick answers"
 },
 {
  "id": "fast",
  "name": "The Fast and the Furriest",
  "origin": "The Fast and the Furious",
  "what": "Replies to a client inside an hour",
  "group": "Clients",
  "icon": "bolt",
  "levels": [
   10,
   50,
   200,
   750
  ],
  "unit": "fast replies"
 },
 {
  "id": "they_like",
  "name": "They Like You, They Really Like You",
  "origin": "Sally Field at the Oscars",
  "what": "Kind words from clients about you or their dog",
  "group": "Clients",
  "icon": "heart",
  "levels": [
   3,
   10,
   30,
   100
  ],
  "unit": "kind messages"
 },
 {
  "id": "woof",
  "name": "You Had Me at Woof",
  "origin": "Jerry Maguire",
  "what": "Praise from a client in their dog's first week",
  "group": "Clients",
  "icon": "quote",
  "levels": [
   1,
   5,
   15,
   40
  ],
  "unit": "times"
 },
 {
  "id": "houston",
  "name": "Houston, We Have No Problem",
  "origin": "Apollo 13",
  "what": "Programs finished without the office stepping in",
  "group": "Clients",
  "icon": "rocket",
  "levels": [
   3,
   10,
   30,
   80
  ],
  "unit": "programs"
 },
 {
  "id": "bark",
  "name": "I'll Be Bark",
  "origin": "The Terminator",
  "what": "Follow-up sessions done",
  "group": "Clients",
  "icon": "back",
  "levels": [
   3,
   10,
   30,
   100
  ],
  "unit": "sessions"
 },
 {
  "id": "looking",
  "name": "Here's Looking at You, Pup",
  "origin": "Casablanca",
  "what": "Handovers with a photo of you and the dog",
  "group": "Clients",
  "icon": "camera",
  "levels": [
   3,
   10,
   30,
   80
  ],
  "unit": "handovers"
 },
 {
  "id": "form_order",
  "name": "Form & Order",
  "origin": "Law & Order",
  "what": "Forms in on time, in a row",
  "group": "Paperwork",
  "icon": "clip",
  "levels": [
   5,
   20,
   60,
   200
  ],
  "unit": "forms in a row"
 },
 {
  "id": "king",
  "name": "King of the Drop-off",
  "origin": "Titanic",
  "what": "Handover reports approved first time",
  "group": "Paperwork",
  "icon": "crown",
  "levels": [
   3,
   10,
   30,
   80
  ],
  "unit": "reports"
 },
 {
  "id": "snout",
  "name": "From Snout Till Tail",
  "origin": "From Dusk Till Dawn",
  "what": "Programs with every health check in on time",
  "group": "Paperwork",
  "icon": "shield",
  "levels": [
   2,
   8,
   25,
   60
  ],
  "unit": "programs"
 },
 {
  "id": "truth",
  "name": "You Can Handle the Truth",
  "origin": "A Few Good Men",
  "what": "Health checks where you spotted something and said what, where and since when",
  "group": "Paperwork",
  "icon": "lens",
  "levels": [
   1,
   5,
   15,
   40
  ],
  "unit": "health checks"
 },
 {
  "id": "memo",
  "name": "Did You Get the Memo?",
  "origin": "Office Space",
  "what": "Forms sent with nothing left for the app to ask about",
  "group": "Paperwork",
  "icon": "memo",
  "levels": [
   5,
   20,
   60,
   200
  ],
  "unit": "forms"
 },
 {
  "id": "crate",
  "name": "We're Gonna Need a Bigger Crate",
  "origin": "Jaws",
  "what": "Dogs trained on a Big Puppy program",
  "group": "Dogs",
  "icon": "crate",
  "levels": [
   1,
   5,
   15,
   40
  ],
  "unit": "Big Puppy dogs"
 },
 {
  "id": "double",
  "name": "Double Trouble",
  "origin": "Twins",
  "what": "Two dogs from one home, trained together",
  "group": "Dogs",
  "icon": "twins",
  "levels": [
   1,
   3,
   8,
   20
  ],
  "unit": "pairs"
 },
 {
  "id": "graduate",
  "name": "The Graduate",
  "origin": "The Graduate",
  "what": "Programs completed",
  "group": "Dogs",
  "icon": "cap",
  "levels": [
   3,
   10,
   30,
   100
  ],
  "unit": "programs"
 },
 {
  "id": "terrier",
  "name": "Eye of the Terrier",
  "origin": "Rocky III",
  "what": "Rehab programs completed",
  "group": "Dogs",
  "icon": "target",
  "levels": [
   1,
   4,
   12,
   30
  ],
  "unit": "rehab programs"
 },
 {
  "id": "pawssible",
  "name": "Mission: Pawssible",
  "origin": "Mission: Impossible",
  "what": "Dogs taken at three days' notice or less",
  "group": "Dogs",
  "icon": "timer",
  "levels": [
   1,
   5,
   15,
   40
  ],
  "unit": "dogs"
 },
 {
  "id": "extended",
  "name": "The Extended Edition",
  "origin": "The Lord of the Rings",
  "what": "Dogs whose owners paid to extend their stay with you",
  "group": "Dogs",
  "icon": "reel",
  "levels": [
   1,
   4,
   12,
   30
  ],
  "unit": "dogs"
 },
 {
  "id": "vacancy",
  "name": "No Vacancy",
  "origin": "Psycho",
  "what": "Days with every kennel full and every dog updated",
  "group": "Dogs",
  "icon": "house",
  "levels": [
   3,
   15,
   50,
   150
  ],
  "unit": "days"
 },
 {
  "id": "years",
  "name": "It's Been 84 Years",
  "origin": "Titanic",
  "what": "Time training with Dogwise",
  "group": "The long game",
  "icon": "glass",
  "levels": [
   3,
   12,
   24,
   48
  ],
  "unit": "months"
 },
 {
  "id": "welcome",
  "name": "Welcome to the Party, Pal",
  "origin": "Die Hard",
  "what": "Your first program finished. One level, yours for good",
  "group": "The long game",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "program"
 },
 {
  "id": "midnight",
  "name": "Never After Midnight",
  "origin": "Gremlins",
  "what": "An update posted between midnight and 5 am",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "may4",
  "name": "May the Fourth",
  "origin": "Star Wars",
  "what": "Every dog updated on May 4",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "fri13",
  "name": "Still Standing",
  "origin": "Friday the 13th",
  "what": "Every dog updated on a Friday the 13th",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "xmas",
  "name": "Home Alone? Not Today",
  "origin": "Home Alone",
  "what": "An update on Christmas Day",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "feb2",
  "name": "It's Groundhog Day. Again",
  "origin": "Groundhog Day",
  "what": "An update on February 2",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "great_scott",
  "name": "Great Scott",
  "origin": "Back to the Future",
  "what": "Your first message scheduled for later",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "speech",
  "name": "The Trainer's Speech",
  "origin": "The King's Speech",
  "what": "Your first update written with Speak",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "catch_me",
  "name": "Catch Me If You Can",
  "origin": "Catch Me If You Can",
  "what": "A reply to a client inside one minute",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "n101",
  "name": "101",
  "origin": "101 Dalmatians",
  "what": "Your 101st day with a photo",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "corner",
  "name": "Nobody Puts Puppy in a Corner",
  "origin": "Dirty Dancing",
  "what": "Your first rehab dog goes home",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "seen_this",
  "name": "I've Seen This One",
  "origin": "Beethoven, Marley, Toto and friends",
  "what": "A dog who shares a name with a famous film dog",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 },
 {
  "id": "sequel",
  "name": "The Sequel Was Better",
  "origin": "The Godfather Part II",
  "what": "A client comes back and asks for you again",
  "group": "Hidden",
  "icon": "star",
  "levels": [
   1
  ],
  "unit": "",
  "hidden": true
 }
];
export const badgeById = (id: string) => BADGES.find((b) => b.id === id);
/** "It's Been 84 Years" is counted in months and shown in plain words. */
export const levelLabel = (b: BadgeDef, n: number) => { if (b.id !== "years") return String(n); const y = Math.floor(n / 12), m = n % 12; return !y ? `${m} month${m === 1 ? "" : "s"}` : m ? `${y} yr ${m} mo` : `${y} year${y === 1 ? "" : "s"}`; };

/** How many levels a count has reached (0 = none yet), and the next one to aim for. */
export function levelFor(b: BadgeDef, count: number): { level: number; next: number | null; from: number } {
  let level = 0;
  for (const t of b.levels) if (count >= t) level++;
  return { level, next: level < b.levels.length ? b.levels[level] : null, from: level ? b.levels[level - 1] : 0 };
}

// ── Streaks ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// One row per chat (a client's dog or dogs) per day it was in care. A streak is consecutive in-care days with an update,
// counted per chat. A missed day can be SAVED once a week per chat: the next day's update has a photo or video and a few
// words (SAVE_WORDS characters or more). Days with no row (no dogs, or the job didn't run) pause a streak; they never break it.
export type DogDay = { chat_id: string; day: string; dogs: string | null; dog_count: number; updates: number; photo: boolean; video: boolean; text_len: number; first_at: string | null };
export const SAVE_WORDS = 20;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export type DogStreak = { chatId: string; dogs: string; count: number; state: "done" | "pending" | "hold" | "start"; okDays: Set<string>; savedDays: Set<string> };

/** The streak of one chat, from its rows (any order). `today` is the Eastern day. */
export function dogStreak(rows: DogDay[], today: string): DogStreak {
  const list = [...rows].filter((r) => r.day <= today).sort((a, b) => b.day.localeCompare(a.day)); // newest first
  const ok = new Set<string>(), saved = new Set<string>();
  const out: DogStreak = { chatId: list[0]?.chat_id || "", dogs: list[0]?.dogs || "Dog", count: 0, state: "start", okDays: ok, savedDays: saved };
  if (!list.length) return out;
  let i = 0, lastSave: string | null = null, pendingToday = false;
  if (list[0].day === today && !list[0].updates) { pendingToday = true; i = 1; }
  for (; i < list.length; i++) {
    const r = list[i], newer = i > 0 ? list[i - 1] : null;
    if (r.updates > 0) { ok.add(r.day); out.count++; continue; }
    // A missed day. Saved if the next in-care day made up for it, and no other save in the week after it.
    const free = !lastSave || dayDiff(r.day, lastSave) >= 7;
    const madeUp = !!newer && newer.updates > 0 && (newer.photo || newer.video) && newer.text_len >= SAVE_WORDS;
    if (free && madeUp) { saved.add(r.day); ok.add(r.day); lastSave = r.day; continue; }
    // Yesterday missed and today still open: the streak before it is on hold until tonight, if a save is free
    if (free && newer && newer.day === today && pendingToday) { out.state = "hold"; out.count = runBefore(list, i + 1); return out; }
    break;
  }
  out.state = out.count === 0 ? "start" : pendingToday || list[0].day !== today ? "pending" : "done";
  return out;
}
function runBefore(list: DogDay[], from: number) { let n = 0; for (let i = from; i < list.length && list[i].updates > 0; i++) n++; return n; }

export type DayState = "yes" | "saved" | "no" | "open" | "none";
/** Every dog, day by day: the run the trainer is on now, the best ever, and the last seven days for the strip. */
export function trainerStreak(rows: DogDay[], today: string) {
  const byChat = new Map<string, DogDay[]>();
  for (const r of rows) byChat.set(r.chat_id, [...(byChat.get(r.chat_id) || []), r]);
  const streaks = new Map([...byChat.entries()].map(([id, rs]) => [id, dogStreak(rs, today)]));
  const byDay = new Map<string, DogDay[]>();
  for (const r of rows) if (r.day <= today) byDay.set(r.day, [...(byDay.get(r.day) || []), r]);
  const stateOf = (day: string): DayState => {
    const rs = byDay.get(day);
    if (!rs?.length) return "none";
    if (rs.every((r) => r.updates > 0)) return "yes";
    if (day === today) return "open";
    return rs.every((r) => r.updates > 0 || streaks.get(r.chat_id)?.savedDays.has(r.day)) ? "saved" : "no";
  };
  const days = [...byDay.keys()].sort();
  let best = 0, run = 0;
  for (const d of days) { const s = stateOf(d); if (s === "yes" || s === "saved") { run++; best = Math.max(best, run); } else if (s === "no") run = 0; }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) { const s = stateOf(days[i]); if (s === "yes" || s === "saved") current++; else if (s === "open") continue; else break; }
  const add = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const week = Array.from({ length: 7 }, (_, k) => { const d = add(today, k - 6); return { day: d, state: stateOf(d) }; });
  // The dogs with them today (a dog that went home this morning has no row today, so it drops off the card)
  const live = [...streaks.values()].filter((s) => byChat.get(s.chatId)?.some((r) => r.day === today));
  return { current, best, week, dogs: live.sort((a, b) => b.count - a.count), stateOf };
}
