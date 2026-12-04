import { NextResponse } from "next/server";
import { getViewer, unreadForAdmin, unreadForTrainer } from "@/lib/data";
import { unreadChats } from "@/lib/chatData";
import { listTodos } from "@/lib/reportData";
import { todoCount } from "@/lib/todo";
import { can } from "@/lib/access";

export const dynamic = "force-dynamic";

// How many things are waiting for the person signed in on this phone: the same red numbers as the app's menu, added up.
// The service worker asks when a notification arrives and puts the number on the home-screen icon (public/sw.js).
export async function GET() {
  const none = { headers: { "Cache-Control": "no-store" } };
  try {
    const v = await getViewer();
    if (!v || v.demo) return NextResponse.json({ n: null }, none);
    let n = 0;
    if (v.role === "trainer") {
      const [team, chats, forms] = await Promise.all([v.trainerId ? unreadForTrainer(v.trainerId) : 0, unreadChats(v), v.trainerId ? listTodos({ trainerId: v.trainerId }).then((t) => t.filter((x) => x.state !== "waiting").length).catch(() => 0) : 0]);
      n = team + chats + forms;
    } else if (v.role === "admin") {
      const [team, chats, todo] = await Promise.all([can(v, "chats") ? unreadForAdmin() : 0, can(v, "chats") ? unreadChats(v) : 0, can(v, "todo") ? todoCount() : 0]);
      n = team + chats + todo;
    } else if (v.role === "client") n = await unreadChats(v);
    return NextResponse.json({ n }, none);
  } catch { return NextResponse.json({ n: null }, none); }
}
