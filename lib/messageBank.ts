// Messages to trainers, said 75 ways each so they don't read like a machine wrote them. Each one says why it's worth doing
// (what the owner gets, and what the trainer gets), soft, clear and short, never a telling-off. Each kind has 5 openers, 5 asks and 3 sign-offs, written by hand; every combination is one
// message (5 × 5 × 3 = 75). Which one a trainer gets moves on every time (STRIDE changes the opener, the ask and the
// sign-off together), so two in a row never match and a trainer sees all 75 before one comes back.
// To change the wording, edit the lists: keep 5 / 5 / 3 and keep the {words in braces}. Pure: no database.
export type BankKind = "nudge" | "update_due" | "client_waiting" | "form_late" | "form_ready";
type Bank = { open: string[]; ask: string[]; close: string[] };

export const BANK: Record<BankKind, Bank> = {
  // Every message says why it's worth doing: what the owner gets out of it, and what the trainer does. Soft, clear, short.
  // The text (or email) from the app: open the app, never the details
  nudge: {
    open: ["Hi {first},", "Hey {first},", "Hi {first} 🐾", "{first}, quick one from Dogwise:", "Hello from Dogwise, {first} 🐾"],
    ask: ["an owner who hears from you today isn't messaging you tonight", "a quick look at the app now keeps owners calm and your evening quiet", "a couple of things in the app would put an owner's mind at rest", "owners relax when they see news, and you get fewer \"how is he?\" messages", "a few minutes in the app now saves you a longer catch-up later"],
    close: ["Whenever you get a sec:", "Two minutes does it:", "Have a look when you can:"]
  },
  // The office's suggested check-in: no update posted
  update_due: {
    open: ["Hi {first},", "Hey {first},", "{first}, quick one.", "Hi {first}, small favour.", "Hey {first} 🐾"],
    ask: ["{client} hasn't seen {dog} since {since}. One photo today settles them, and saves you the \"how is he?\" messages.", "it's been quiet in {dog}'s chat since {since}. A photo and a line today keep {client} calm, and your phone quiet tonight.", "{client} is missing {dog}, with nothing since {since}. Even one picture today means a lot to them, and keeps things easy for you.", "{dog}'s last update was {since}. A quick clip today shows {client} the work you're putting in.", "could {client} get a {dog} update today? The last was {since}, and owners who see progress are the ones who leave kind words."],
    close: ["Thanks!", "Appreciate it.", "Thank you, shout if anything's up."]
  },
  // The office's suggested check-in: a client is waiting for a reply
  client_waiting: {
    open: ["Hi {first},", "Hey {first},", "{first}, quick one.", "Hi {first}, when you have a minute:", "Hey {first} 🐾"],
    ask: ["{client} has been waiting {wait} for a reply about {dog}. A quick answer now settles them, and keeps it a short conversation.", "there's a message from {client} in {dog}'s chat, waiting {wait}. Two lines from you and they can relax, and so can you.", "{client} asked about {dog} {wait} ago. Mostly they just want to know all is well, so a short reply does it.", "{dog}'s chat has a question from {client}, waiting {wait}. Answering now is quicker than explaining the silence later.", "could you reply to {client} about {dog}? It's been {wait}, and a fast answer is what owners remember."],
    close: ["Thanks!", "Appreciate it.", "Thank you, tell me if you'd like us to step in."]
  },
  // The office's suggested check-in: a form is late
  form_late: {
    open: ["Hi {first},", "Hey {first},", "{first}, quick one.", "Hi {first}, small reminder.", "Hey {first} 🐾"],
    ask: ["{form} for {dog} hasn't come in yet. It's how we catch things early for the owner, and once it's in nobody chases you.", "we're still missing {form} for {dog}. A few minutes shows the owner their dog is being looked after, and it's off your list.", "{form} for {dog} is past its day. Sending it today lets us reassure the owner, and keeps your record clean.", "{form} for {dog} is the one thing we're waiting on. It's what lets us tell the owner all is well.", "could you send {form} for {dog} today? Owners trust what's written down, and it's one less thing hanging over you."],
    close: ["Thanks!", "Appreciate it.", "Thank you, tell me if something's in the way."]
  },
  // The heading of the app's form reminder (the list of forms follows it)
  form_ready: {
    open: ["Hi {first},", "Hey {first},", "{first},", "Hi {first} 🐾", "Hello {first},"],
    ask: ["your forms are open", "there's a form ready for you", "form time", "a form is waiting for you", "you've got a form to fill in"],
    close: ["five minutes, and the owner knows their dog is in good hands", "done early is done, and off your list", "it shows the owner the care you put in"]
  }
};

export const BANK_SIZE = 75;
const STRIDE = 31; // shares no factor with 75, and isn't a multiple of 5 or 3: every step changes all three parts

/** Message number `n` (any whole number) of a kind, before the names go in. */
export function bankTemplate(kind: BankKind, n: number): string {
  const b = BANK[kind], i = (((Math.trunc(n) * STRIDE) % BANK_SIZE) + BANK_SIZE) % BANK_SIZE;
  const open = b.open[i % 5], ask = b.ask[Math.floor(i / 5) % 5], close = b.close[Math.floor(i / 25) % 3];
  const body = ask;
  if (kind === "nudge") return `${open} ${body}. ${close}`;
  if (kind === "form_ready") return `${open} ${body}: ${close}`;
  return `${open} ${body} ${close}`;
}

const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
/** Where this trainer is in the rotation: their own starting point, moved on once per `hours` (a text goes at most every 12). */
export const bankTurn = (who: string, at: Date = new Date(), hours = 12) => hash(who) + Math.floor(at.getTime() / (hours * 3600000));

/** The message, with the names in. Unknown {words} are left out rather than shown. */
export function bankMessage(kind: BankKind, n: number, vars: Record<string, string | number | undefined | null>): string {
  return bankTemplate(kind, n).replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")).replace(/\s{2,}/g, " ").trim()
    .replace(/([.!?]|\u{1F43E})\s+([a-z])/gu, (_, end: string, c: string) => `${end} ${c.toUpperCase()}`); // a sentence starts with a capital, whatever went in
}
