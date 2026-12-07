import { newestFirst } from "@/lib/testDate";
import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { testAnalytics } from "@/lib/testAnalytics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Admin test analytics — mirrors the legacy "Result Analytics" screens:
//   GET                -> list of tests that have attempts (count + students)
//   GET ?testId=<id>   -> overall performance, per-question analysis, result sheet
//
// Scores are derived from per-question verdicts (userquestionattempts) against
// each test's marks map (metadata[].marks: qId -> {positive, negative}).

export async function GET(req: NextRequest) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const testId = req.nextUrl.searchParams.get("testId");
  const studentUserId = req.nextUrl.searchParams.get("userId");

  try {
    const db = await getDb();

    // ---- LIST MODE: tests that have attempts ----
    if (!testId) {
      // Student-only, same reasoning as DETAIL mode below — a staff/QA
      // attempt shouldn't count toward "N students" for a test either.
      const studentIds = (
        await db
          .collection("orgmembers")
          .find({ orgId, recordState: "ACTIVE", profile: "STUDENT" })
          .project({ _id: 1 })
          .toArray()
      ).map((m: any) => String(m._id));

      const grouped = await db
        .collection("userentityattempts")
        .aggregate([
          { $match: { orgId, "entity.type": "TEST", finished: true, userId: { $in: studentIds } } },
          {
            $group: {
              _id: "$entity.id",
              attempts: { $sum: 1 },
              students: { $addToSet: "$userId" },
              lastAt: { $max: "$endTime" },
            },
          },
        ])
        .toArray();

      const testOids = grouped
        .map((g: any) => {
          try {
            return new ObjectId(String(g._id));
          } catch {
            return null;
          }
        })
        .filter(Boolean) as any[];
      const tests = await db.collection("tests").find({ _id: { $in: testOids } }).toArray();
      const nameById = new Map((tests as any[]).map((t) => [String(t._id), t.name || t.title || "Test"]));

      const rows = grouped
        .map((g: any) => ({
          testId: String(g._id),
          name: nameById.get(String(g._id)) || "Test",
          attempts: g.attempts,
          students: Array.isArray(g.students) ? g.students.length : 0,
          lastAt: Number(g.lastAt) || 0,
        }));

      return NextResponse.json({ tests: newestFirst(rows, (r: any) => r.name, (r: any) => r.lastAt), orgId });
    }

    return NextResponse.json(await testAnalytics(db, orgId, testId, studentUserId));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load analytics" }, { status: 500 });
  }
}
