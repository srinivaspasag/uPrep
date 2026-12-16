import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Admin list of Aira questions that were not study questions (Aira refused them
// and the student saw the warning). Newest first, with how many times each
// student has done it.
// the doubt title and body are often the same text: show it once
function once(q: string): string {
  const t = q.trim();
  const n = t.length;
  if (n > 3 && n % 2 === 1) {
    const h = (n - 1) / 2;
    if (t.slice(0, h) === t.slice(h + 1)) return t.slice(0, h);
  }
  return t;
}

export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session || !isStaff(session.profile)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const db = await getDb();
  const rows: any[] = await db.collection("airaalerts").find({ orgId: session.orgId }).sort({ at: -1 }).limit(500).toArray();
  const count: Record<string, number> = {};
  for (const r of rows) count[r.userId] = (count[r.userId] || 0) + 1;
  const ids = Array.from(new Set(rows.map((r) => r.userId).filter(Boolean)));
  const members: any[] = ids.length
    ? await db.collection("orgmembers").find({ _id: { $in: ids.map((i) => { try { return new (require("mongodb").ObjectId)(i); } catch { return i; } }) as any } }, { projection: { memberId: 1, firstName: 1, lastName: 1 } }).toArray()
    : [];
  const info: Record<string, { memberId: string; name: string }> = {};
  for (const m of members) info[String(m._id)] = { memberId: m.memberId || "", name: `${m.firstName || ""} ${m.lastName || ""}`.trim() };
  const items = rows.map((r) => ({
    id: String(r._id),
    at: r.at,
    userId: r.userId,
    name: info[r.userId]?.name || r.userName || "Student",
    memberId: info[r.userId]?.memberId || "",
    question: once(String(r.question || "")),
    reason: r.reason || "",
    doubtId: r.doubtId,
    times: count[r.userId] || 1,
  }));
  const students = Object.entries(count)
    .map(([userId, times]) => ({ userId, times, name: info[userId]?.name || items.find((i) => i.userId === userId)?.name || "Student", memberId: info[userId]?.memberId || "" }))
    .sort((a, b) => b.times - a.times);
  return NextResponse.json({ items, students, total: rows.length });
}
