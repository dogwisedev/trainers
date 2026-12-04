import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireOwner } from "@/lib/data";
import { isDemo } from "@/lib/supabase";
import { OWNERS, PAGES } from "@/lib/access";
import { staffList, syncStaff, type StaffEntry } from "@/lib/accessData";
import { ControlPanel } from "@/components/ControlPanel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Control: only the two owners (lib/access.ts). Which pages each member of staff can open, and locking a login.
// The people come from HubSpot's active users, read every 30 minutes and each time this page opens.
const DEMO_STAFF: StaffEntry[] = [
  { email: OWNERS[0], name: "Alma Somerville", tag: "Night's Watch", userId: "1", pages: PAGES.map((p) => p.key), saved: [], state: "owner", inHubspot: true, role: "admin", lastSignIn: new Date(Date.now() - 3600e3).toISOString(), lock: null, bannedUntil: null },
  { email: "shared@example.com", name: "Dogwise team (shared login)", userId: "2", pages: ["todo", "dogs", "chats", "sales", "trainers", "payslips", "tower", "settings"], saved: ["todo", "dogs", "chats", "sales", "trainers", "payslips", "tower", "settings"], state: "flagged", inHubspot: false, role: "admin", lastSignIn: new Date(Date.now() - 2 * 86400e3).toISOString(), lock: null, bannedUntil: null },
  { email: "left@example.com", name: "Someone Who Left", userId: "3", pages: [], saved: ["todo", "dogs", "chats"], state: "left", inHubspot: false, role: "admin", lastSignIn: new Date(Date.now() - 9 * 86400e3).toISOString(), lock: { user_id: "3", email: "left@example.com", until: null, reason: "No longer a HubSpot user", auto: true, locked_by: "HubSpot", locked_at: new Date().toISOString() }, bannedUntil: null },
  { email: "office@example.com", name: "Office Person", userId: "4", pages: ["todo", "dogs", "chats", "trainers"], saved: ["todo", "dogs", "chats", "trainers"], state: "on", inHubspot: true, role: "admin", lastSignIn: new Date(Date.now() - 5 * 3600e3).toISOString(), lock: null, bannedUntil: null },
  { email: "onhold@example.com", name: "Person On Hold", userId: "5", pages: ["todo", "dogs"], saved: ["todo", "dogs"], state: "locked", inHubspot: true, role: "admin", lastSignIn: null, lock: { user_id: "5", email: "onhold@example.com", until: new Date(Date.now() + 5 * 86400e3).toISOString(), reason: "On leave", auto: false, locked_by: "Alma", locked_at: new Date().toISOString() }, bannedUntil: null },
  { email: "sales@example.com", name: "Sales Person", userId: "6", pages: ["my_sales"], saved: ["my_sales"], state: "on", inHubspot: true, role: "sales", lastSignIn: new Date(Date.now() - 86400e3).toISOString(), lock: null, bannedUntil: null },
  { email: "new@example.com", name: "New Starter", userId: null, pages: [], saved: [], state: "no_login", inHubspot: true, role: null, lastSignIn: null, lock: null, bannedUntil: null }
];

export default async function Control() {
  await requireOwner();
  const feed = isDemo() ? null : await syncStaff({ fresh: true }).catch((e) => ({ ok: false, note: (e as Error).message, added: 0, left: [], back: [] }));
  const data = isDemo() ? { ready: true, staff: DEMO_STAFF, others: [] } : await staffList();
  return (
    <div className="space-y-4">
      <Link prefetch={false} href="/a/account" className="inline-flex items-center gap-1 text-small font-semibold text-ink-soft hover:text-ink"><ChevronLeft size={16} />Your account</Link>
      <div><h1 className="text-h1 font-extrabold leading-tight">Control</h1><p className="text-body text-ink-soft">Only you and Sean see this. Who can open which page, locking a login, and adding or removing a person. The people come from HubSpot&apos;s users, plus anyone you add by hand.</p></div>
      {!data.ready
        ? <p className="panel p-5 text-body">Run <b>supabase/migrations/075_control.sql</b> in Supabase first. Until then nothing has changed: every admin has every office page.</p>
        : <ControlPanel staff={data.staff} others={data.others} pages={PAGES.map((p) => ({ key: p.key, label: p.label, what: p.what }))} feed={feed && !feed.ok ? feed.note : ""} />}
    </div>
  );
}
