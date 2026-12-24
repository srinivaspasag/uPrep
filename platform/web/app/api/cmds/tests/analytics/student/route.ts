import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { testAnalytics } from "@/lib/testAnalytics";
import { DEFAULT_TEST_CATEGORIES, inferCategory } from "@/lib/testCategories";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Parent progress report: every test one student has finished, each with the
// same score / rank / subject numbers the Test Analytics screen shows
// (lib/testAnalytics), oldest first. GET ?userId=<student id>[&testId=<id>]
// (testId = just that one test).
export async function GET(req: NextRequest) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const userId = req.nextUrl.searchParams.get("userId") || "";
  const onlyTest = req.nextUrl.searchParams.get("testId");
  if (!ObjectId.isValid(userId)) return NextResponse.json({ error: "Invalid student id" }, { status: 400 });
  try {
    const db = await getDb();
    const m: any = await db.collection("orgmembers").findOne({ _id: new ObjectId(userId), orgId });
    if (!m) return NextResponse.json({ error: "Student not found in your institute" }, { status: 404 });

    const finished: any[] = await db
      .collection("userentityattempts")
      .find({ orgId, userId, "entity.type": "TEST", finished: true, ...(onlyTest ? { "entity.id": onlyTest } : {}) })
      .project({ "entity.id": 1, endTime: 1 })
      .toArray();
    const lastAt = new Map<string, number>();
    for (const a of finished) {
      const id = String(a.entity?.id || "");
      if (id) lastAt.set(id, Math.max(lastAt.get(id) || 0, Number(a.endTime) || 0));
    }
    const testIds = Array.from(lastAt.keys())
      .sort((a, b) => (lastAt.get(a) || 0) - (lastAt.get(b) || 0))
      .slice(-60);

    const cats = [
      ...DEFAULT_TEST_CATEGORIES,
      ...((await db.collection("testcategories").find({ orgId }).toArray()) as any[]).map((c) => ({ code: c.code, name: c.name })),
    ];
    const testDocs: any[] = await db
      .collection("tests")
      .find({ _id: { $in: testIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } })
      .project({ name: 1, category: 1 })
      .toArray();
    const docById = new Map(testDocs.map((t) => [String(t._id), t]));

    const tests = [];
    for (const testId of testIds) {
      const a = await testAnalytics(db, orgId, testId, userId);
      const s = a?.student;
      if (!s) continue; // e.g. only staff attempts counted — nothing to report
      const subjMax = new Map<string, number>((a.subjects || []).map((x: any) => [x.name, x.totalMarks]));
      const doc = docById.get(testId);
      tests.push({
        testId,
        name: a.test?.name || doc?.name || "Test",
        category: doc?.category || inferCategory(doc?.name || "", cats) || "",
        date: s.endAt || lastAt.get(testId) || 0,
        totalMarks: a.test?.totalMarks || 0,
        totalQuestions: a.test?.totalQuestions || 0,
        score: s.score,
        percent: s.percent,
        rank: s.rank,
        outOf: s.totalStudents || a.overall?.students || 0,
        classAvg: a.overall?.avgScore ?? 0,
        highest: a.overall?.highScore ?? 0,
        timeSec: s.timeSec || 0,
        subjects: (s.subjects || []).map((x: any) => ({ ...x, totalMarks: subjMax.get(x.name) || 0 })),
        questions: onlyTest ? s.questions || [] : undefined,
      });
    }

    const programIds = Array.from(new Set(((m.programMemberships || []) as any[]).map((p) => String(p.programId || "")))).filter((id) => ObjectId.isValid(id));
    const progs: any[] = programIds.length
      ? await db.collection("orgprograms").find({ _id: { $in: programIds.map((id) => new ObjectId(id)) } }).project({ name: 1 }).toArray()
      : [];
    const org: any = ObjectId.isValid(orgId)
      ? await db.collection("organizations").findOne({ _id: new ObjectId(orgId) }, { projection: { name: 1, logoUrl: 1, watermarkUrl: 1 } })
      : null;

    return NextResponse.json({
      student: {
        name: `${m.firstName || ""} ${m.lastName || ""}`.trim() || m.memberId || "Student",
        memberId: m.memberId || "",
        batch: progs.map((p) => p.name).filter(Boolean).join(", "),
      },
      org: { name: org?.name || "", logoUrl: org?.logoUrl || "", watermarkUrl: org?.watermarkUrl || "" },
      tests,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to build the report" }, { status: 500 });
  }
}
