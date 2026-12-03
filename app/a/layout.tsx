import { Shell, type NavItem } from "@/components/Shell";
import { pulseOk } from "@/lib/preview";
import { requireRole, unreadForAdmin } from "@/lib/data";
import { unreadChats } from "@/lib/chatData";
import { todoCount } from "@/lib/todo";
import { can } from "@/lib/access";
import { logOk } from "@/lib/audit";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const v = await requireRole("admin");
  // The menu shows only the pages ticked for this person in Control (lib/access.ts). Counts are only worked out for pages they have.
  const [unread, chatsUnread, todo] = await Promise.all([can(v, "chats") ? unreadForAdmin() : 0, can(v, "chats") ? unreadChats(v) : 0, can(v, "todo") ? todoCount() : 0]);
  const main: (NavItem & { page: Parameters<typeof can>[1] })[] = [
    { page: "todo", href: "/a", label: "To do", icon: "todo", badge: todo, also: ["/a/reports"] },
    { page: "dogs", href: "/a/dogs", label: "Dogs", icon: "paw", also: ["/a/bookings"] },
    { page: "chats", href: "/a/chats", label: "Chats", icon: "chats", badge: chatsUnread + unread, also: ["/a/messages"] },
    { page: "sales", href: "/a/sales", label: "Sales", icon: "sales" },
    { page: ["trainers", "payslips"], href: can(v, "trainers") ? "/a/trainers" : "/a/trainers?view=pay", label: can(v, "trainers") ? "Trainers" : "Payslips", icon: can(v, "trainers") ? "users" : "pay" }
  ];
  // Pages normally reached from another page: in the menu for someone who doesn't have the page that leads to them
  const extra: (NavItem & { show: boolean })[] = [
    { show: can(v, "tower") && !can(v, "todo"), href: "/a/tower", label: "Tower", icon: "alert" },
    { show: can(v, "settings") && !can(v, ["todo", "trainers"]), href: "/a/terms", label: "Terms", icon: "reports" },
    { show: logOk(v) && !can(v, "todo"), href: "/a/log", label: "Log", icon: "grid" }
  ];
  const nav: NavItem[] = [...main.filter((n) => can(v, n.page)).map(({ page: _p, ...n }) => n), ...extra.filter((n) => n.show).map(({ show: _s, ...n }) => n)];
  if (!nav.length) nav.push(pulseOk(v) ? { href: "/a/pulse", label: "Pulse", icon: "grid" } : { href: "/a/account", label: "Account", icon: "profile" });
  return <Shell who={v.name} demo={v.demo} accountHref="/a/account" needsPassword={v.passwordSet === false} pulse={pulseOk(v)} control={!!v.owner} nav={nav}>{children}</Shell>;
}
