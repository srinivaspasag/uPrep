import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { missedTestsFor } from "@/lib/missedTests";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The student's "Missed Tests" folder: tests whose time is over that they never took.
export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session?.orgId || isStaff(session.profile)) return NextResponse.json({ items: [] });
  try {
    const db = await getDb();
    const missed = await missedTestsFor(db, session.orgId, session.id);
    // the student's own practice scores (kept apart — never in the scoreboard, averages or reports)
    const tries: any[] = missed.length
      ? await db.collection("practiceattempts").find({ userId: session.id, testId: { $in: missed.map((m) => m.testId) } }).sort({ takenAt: -1 }).limit(2000).toArray()
      : [];
    const last = new Map<string, any>();
    const count = new Map<string, number>();
    for (const t of tries) {
      if (!last.has(t.testId)) last.set(t.testId, t);
      count.set(t.testId, (count.get(t.testId) || 0) + 1);
    }
    const items = missed.map((m) => ({
      ...m,
      practiceName: `Practice-${m.testName}`,
      lastPractice: last.has(m.testId) ? { score: last.get(m.testId).score, total: last.get(m.testId).total, at: last.get(m.testId).takenAt, tries: count.get(m.testId) } : null,
    }));
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store, private", Vary: "Cookie" } });
  } catch (e: any) {
    return NextResponse.json({ items: [], error: e?.message }, { status: 500 });
  }
}
