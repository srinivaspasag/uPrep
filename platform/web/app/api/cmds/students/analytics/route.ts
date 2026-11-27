import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { memberInfo, pctOf, scoresByTest } from "@/lib/studentScores";
import { sectionInfo } from "@/lib/questionImport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// CMDS Student Analytics — one student's results across every test.
//   GET                 -> every student with a finished test (tests taken, avg %)
//   GET ?userId=<id>    -> that student's score, %, rank and subject-wise
//                          breakdown on each test, plus overall/subject totals
// Scoring and ranking: lib/studentScores (same rules as the student's own
// result page and the Test Analytics result sheet).

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function GET(req: NextRequest) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const userId = req.nextUrl.searchParams.get("userId");

  try {
    const db = await getDb();

    // ---- LIST MODE ----
    if (!userId) {
      const tests = await scoresByTest(db, orgId);
      const agg = new Map<string, { tests: number; pctSum: number; lastAt: number; bestRank: number }>();
      for (const t of tests)
        for (const r of t.rows) {
          const a = agg.get(r.userId) || { tests: 0, pctSum: 0, lastAt: 0, bestRank: Infinity };
          a.tests++;
          a.pctSum += r.percent;
          a.lastAt = Math.max(a.lastAt, r.lastAt);
          a.bestRank = Math.min(a.bestRank, r.rank);
          agg.set(r.userId, a);
        }
      const info = await memberInfo(db, orgId, Array.from(agg.keys()));
      const students = Array.from(agg.entries())
        .map(([uid, a]) => ({
          userId: uid,
          name: info.get(uid)?.name || "Student",
          memberId: info.get(uid)?.memberId || "",
          testsTaken: a.tests,
          avgPercent: round1(a.pctSum / a.tests),
          bestRank: Number.isFinite(a.bestRank) ? a.bestRank : null,
          lastAt: a.lastAt,
        }))
        .sort((x, y) => x.name.localeCompare(y.name));
      return NextResponse.json({ students, orgId });
    }

    // ---- DETAIL MODE ----
    const mine = await db
      .collection("userentityattempts")
      .find({ orgId, userId, "entity.type": "TEST", finished: true })
      .project({ "entity.id": 1 })
      .toArray();
    const testIds = Array.from(new Set((mine as any[]).map((a) => String(a.entity?.id))));
    const info = (await memberInfo(db, orgId, [userId])).get(userId);
    const tests = testIds.length ? await scoresByTest(db, orgId, testIds) : [];

    const rows = tests
      .map((t) => {
        const me = t.rows.find((r) => r.userId === userId);
        if (!me) return null;
        const top = t.rows[0];
        const avgScore = t.rows.reduce((s, r) => s + r.score, 0) / t.rows.length;
        // Class average per subject, so each subject score has context.
        const sections = me.summary.sections.map((sec, i) => {
          const others = t.rows.map((r) => r.summary.sections[i]?.score || 0);
          return {
            ...sec,
            percent: pctOf(sec.score, sec.totalMarks),
            classAvg: round1(others.reduce((s, v) => s + v, 0) / others.length),
            classHigh: Math.max(...others),
          };
        });
        return {
          testId: t.testId,
          name: t.name,
          date: me.lastAt || t.date,
          score: me.score,
          totalMarks: me.totalMarks,
          percent: me.percent,
          rank: me.rank,
          totalStudents: me.totalStudents,
          attempts: me.attempts,
          timeSec: me.timeSec,
          correct: me.summary.correct,
          wrong: me.summary.wrong + me.summary.partial,
          left: me.summary.left,
          ungraded: me.summary.ungraded,
          totalQuestions: me.summary.totalQuestions,
          classAvgScore: round1(avgScore),
          classAvgPercent: t.avgPercent,
          topScore: top?.score || 0,
          sections,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => a.date - b.date);

    // Subject totals across all tests. Sections are grouped by subject, so
    // "Physics", "Physics · Section A" and "PHYSICS (SEC-B)" from different
    // papers all add up under Physics; a section with no recognisable subject
    // keeps its own name.
    const subjectOf = (name: string) => sectionInfo(name)?.subject || name;
    const subj = new Map<string, { score: number; total: number; correct: number; wrong: number; left: number; tests: number; seen: string }>();
    for (const r of rows)
      for (const s of r.sections) {
        const key = subjectOf(s.name);
        const a = subj.get(key) || { score: 0, total: 0, correct: 0, wrong: 0, left: 0, tests: 0, seen: "" };
        a.score += s.score;
        a.total += s.totalMarks;
        a.correct += s.correct;
        a.wrong += s.wrong;
        a.left += s.left;
        // count a test once per subject, even when it has two sections of it
        if (a.seen !== r.testId) a.tests++;
        a.seen = r.testId;
        subj.set(key, a);
      }
    const subjects = Array.from(subj.entries())
      .map(([name, a]) => ({
        name,
        tests: a.tests,
        score: round1(a.score),
        totalMarks: a.total,
        percent: pctOf(a.score, a.total),
        correct: a.correct,
        wrong: a.wrong,
        left: a.left,
        accuracy: a.correct + a.wrong > 0 ? pctOf(a.correct, a.correct + a.wrong) : 0,
      }))
      .sort((x, y) => y.percent - x.percent);

    const n = rows.length;
    const correct = rows.reduce((s, r) => s + r.correct, 0);
    const wrong = rows.reduce((s, r) => s + r.wrong, 0);
    const left = rows.reduce((s, r) => s + r.left, 0);
    const overall = {
      testsTaken: n,
      avgPercent: n ? round1(rows.reduce((s, r) => s + r.percent, 0) / n) : 0,
      classAvgPercent: n ? round1(rows.reduce((s, r) => s + r.classAvgPercent, 0) / n) : 0,
      bestPercent: n ? Math.max(...rows.map((r) => r.percent)) : 0,
      lowestPercent: n ? Math.min(...rows.map((r) => r.percent)) : 0,
      bestRank: n ? Math.min(...rows.map((r) => r.rank)) : null,
      // Mean of "share of the class at or below this student" per test.
      avgPercentile: n
        ? round1(
            rows.reduce(
              (s, r) => s + (r.totalStudents > 1 ? ((r.totalStudents - r.rank) / (r.totalStudents - 1)) * 100 : 100),
              0
            ) / n
          )
        : 0,
      correct,
      wrong,
      left,
      accuracy: correct + wrong > 0 ? pctOf(correct, correct + wrong) : 0,
      totalTimeSec: rows.reduce((s, r) => s + r.timeSec, 0),
    };

    return NextResponse.json({
      student: {
        userId,
        name: info?.name || "Student",
        memberId: info?.memberId || "",
        contactNumber: info?.contactNumber || "",
        email: info?.email || "",
      },
      overall,
      subjects,
      tests: rows,
      orgId,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load student analytics" }, { status: 500 });
  }
}
