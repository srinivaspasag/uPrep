import { nameDate } from "@/lib/testDate";
import { isGenericSection } from "@/lib/sectionSubject";
import { subjectFromText } from "@/lib/sectionText";
import { DEFAULT_TEST_CATEGORIES, inferCategory } from "@/lib/testCategories";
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
      const byId = new Map((tests as any[]).map((t) => [String(t._id), t]));
      // When a test was held: the date in its name ("WT-19 (07.12.26)"), else its schedule's
      // start, else when it was created. Never "last attempted" — late attempts by absent
      // students used to float old tests to the top.
      const sched: any[] = await db
        .collection("testschedules")
        .find({ orgId, testId: { $in: grouped.map((g: any) => String(g._id)) }, recordState: "ACTIVE" } as any)
        .project({ testId: 1, startAt: 1 })
        .toArray();
      const startOf = new Map<string, number>();
      for (const x of sched) {
        const st = Number(x.startAt) || 0;
        if (st && (!startOf.has(x.testId) || st < startOf.get(x.testId)!)) startOf.set(x.testId, st);
      }

      const rows = grouped.map((g: any) => {
        const id = String(g._id);
        const t: any = byId.get(id);
        const name = t?.name || t?.title || "Test";
        const created = Number(t?.timeCreated) || (ObjectId.isValid(id) ? new ObjectId(id).getTimestamp().getTime() : 0);
        // The date written in the test's own name ("WT-17 (23.11.26)") is THE date. A schedule only
        // decides it when the name has none — a test scheduled again later (practice, re-test) must
        // not jump to the top with the new day's date.
        const date = nameDate(name) || startOf.get(id) || created || Number(g.lastAt) || 0;
        // subjects: the test's own sections (a "General" section is skipped), else a subject named in the title
        const secs = Array.from(
          new Set(((t?.metadata || []) as any[]).map((m) => String(m?.name || "").trim()).filter((n) => n && !isGenericSection(n)))
        );
        const subjects = secs.length ? secs : [subjectFromText(name)].filter(Boolean);
        return {
          testId: id,
          name,
          attempts: g.attempts,
          students: Array.isArray(g.students) ? g.students.length : 0,
          lastAt: Number(g.lastAt) || 0,
          date,
          subjects,
          category: t?.category || inferCategory(name, DEFAULT_TEST_CATEGORIES) || "",
        };
      });

      const sorted = [...rows].sort((a, b) => b.date - a.date || b.lastAt - a.lastAt);
      return NextResponse.json({ tests: sorted, orgId });
    }

    return NextResponse.json(await testAnalytics(db, orgId, testId, studentUserId));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load analytics" }, { status: 500 });
  }
}
