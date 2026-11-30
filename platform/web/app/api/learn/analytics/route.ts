import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { pctOf, scoresByTest } from "@/lib/studentScores";
import { sectionInfo } from "@/lib/questionImport";
import { sessionFromReq } from "@/lib/server-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The student's own analytics ("My Analytics"): every test taken with score,
// % and rank; a % marks trend with the class average and highest per test
// (overall and per subject, for the graph's subject filter); accuracy by
// subject (the test's sections, grouped by subject) and by question type.
// Built from userentityattempts + userquestionattempts — no new tracking.

const round1 = (n: number) => Math.round(n * 10) / 10;

// Security fix: this originally trusted ?userId=/?orgId= from the query
// string, so anyone could read another student's full score history and
// subject-level weaknesses. Identity now comes only from the session.
export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session)
    return NextResponse.json(
      { results: [], trend: [], subjects: [], types: [], summary: null, error: "Not authenticated" },
      { status: 401 }
    );
  const userId = session.id;
  const orgId = session.orgId;

  try {
    const db = await getDb();

    const attempts: any[] = await db
      .collection("userentityattempts")
      .find({ userId, orgId, "entity.type": "TEST", finished: true })
      .sort({ endTime: 1 })
      .toArray();

    if (attempts.length === 0)
      return NextResponse.json({ results: [], trend: [], subjects: [], types: [], summary: null });

    const testIds = Array.from(new Set(attempts.map((a) => a.entity?.id).filter(Boolean)));
    const attemptIds = attempts.map((a) => String(a._id));
    const allQAttempts = await db
      .collection("userquestionattempts")
      .find({ attemptId: { $in: attemptIds } })
      .toArray();

    // Look up the type of every distinct question answered, across
    // both the published (questions) and draft (cmdsquestions) collections —
    // an attempted test's questions are always published, but this stays
    // robust if a question is later unpublished.
    const allQIds = Array.from(new Set((allQAttempts as any[]).map((qa) => String(qa.qId))));
    const qOids = allQIds
      .map((id) => {
        try {
          return new ObjectId(id);
        } catch {
          return null;
        }
      })
      .filter(Boolean) as any[];
    const [pubQs, draftQs] = await Promise.all([
      db.collection("questions").find({ _id: { $in: qOids } }).project({ type: 1 }).toArray(),
      db.collection("cmdsquestions").find({ _id: { $in: qOids } }).project({ type: 1 }).toArray(),
    ]);
    const qInfoById = new Map<string, any>();
    for (const q of [...pubQs, ...draftQs] as any[]) qInfoById.set(String(q._id), q);

    // Scores, ranks and class figures come from lib/studentScores — the
    // same numbers as the student's result page and the institute's Test
    // Analytics (best attempt per test; total marks from the test's
    // sections, so tests without a stored totalMarks no longer show 0%).
    const scored = await scoresByTest(db, orgId, testIds.map(String));
    const subjectOf = (name: string) => sectionInfo(name)?.subject || name;

    const results: any[] = [];
    const trend: any[] = [];
    const subjectAgg = new Map<string, { correct: number; total: number; score: number; marks: number }>();
    let totalCorrect = 0;
    let totalJudged = 0;
    let totalAnswered = 0;
    for (const t of scored) {
      const me = t.rows.find((r) => r.userId === userId);
      if (!me) continue;
      const high = t.rows[0]?.percent ?? 0;
      // Per subject: this student's %, the class average % and the highest %.
      const subj: Record<string, { pct: number; avg: number; high: number }> = {};
      const names = Array.from(new Set(me.summary.sections.map((s) => subjectOf(s.name))));
      for (const name of names) {
        const pctFor = (r: (typeof t.rows)[number]) => {
          let sc = 0, mk = 0;
          for (const s of r.summary.sections) if (subjectOf(s.name) === name) { sc += s.score; mk += s.totalMarks; }
          return pctOf(sc, mk);
        };
        const all = t.rows.map(pctFor);
        subj[name] = { pct: pctFor(me), avg: round1(all.reduce((a, b) => a + b, 0) / all.length), high: Math.max(...all) };
      }
      for (const s of me.summary.sections) {
        const k = subjectOf(s.name);
        const a = subjectAgg.get(k) || { correct: 0, total: 0, score: 0, marks: 0 };
        a.correct += s.correct;
        a.total += s.correct + s.wrong;
        a.score += s.score;
        a.marks += s.totalMarks;
        subjectAgg.set(k, a);
      }
      const sm = me.summary;
      totalCorrect += sm.correct;
      totalJudged += sm.correct + sm.wrong + sm.partial;
      totalAnswered += sm.correct + sm.wrong + sm.partial + sm.ungraded;
      const attemptedAt = Math.round(me.lastAt || t.date); // whole ms: the app reads it as a Long
      results.push({
        entityId: t.testId,
        name: t.name,
        // whole numbers for the app (it reads Int); exact values alongside
        score: Math.round(me.score),
        scoreExact: me.score,
        totalMarks: Math.round(me.totalMarks),
        percent: me.percent,
        rank: me.rank,
        totalStudents: me.totalStudents,
        attemptedAt,
      });
      // pct stays a whole number: the Android app (1.15 and older) reads it as
      // an Int and its JSON parser fails on 59.2. The exact value is `percent`.
      trend.push({ testId: t.testId, name: t.name, date: attemptedAt, pct: Math.round(me.percent), percent: me.percent, avg: t.avgPercent, high, subjects: subj });
    }

    trend.sort((a, b) => a.date - b.date);
    results.sort((a, b) => b.attemptedAt - a.attemptedAt);

    const subjects = Array.from(subjectAgg.entries())
      .map(([name, v]) => ({
        name,
        accuracy: v.total ? Math.round((v.correct / v.total) * 100) : 0,
        total: v.total,
        percent: pctOf(v.score, v.marks),
      }))
      .sort((a, b) => b.total - a.total);

    // By question type (questions that still exist in the library).
    const typeAgg = new Map<string, { correct: number; total: number }>();
    const bestAttemptIds = new Set(scored.flatMap((t) => t.rows.filter((r) => r.userId === userId).map((r) => r.attemptId)));
    for (const qa of allQAttempts as any[]) {
      if (!bestAttemptIds.has(String(qa.attemptId)) || !qa.isJudgeable) continue;
      const type = qInfoById.get(String(qa.qId))?.type;
      if (!type) continue;
      const t = typeAgg.get(type) || { correct: 0, total: 0 };
      t.total++;
      if (String(qa.isCorrect || "").toUpperCase() === "CORRECT") t.correct++;
      typeAgg.set(type, t);
    }
    const types = Array.from(typeAgg.entries())
      .map(([type, v]) => ({ type, accuracy: v.total ? Math.round((v.correct / v.total) * 100) : 0, total: v.total }))
      .sort((a, b) => b.total - a.total);

    const avgScore = results.length ? round1(results.reduce((sum, r) => sum + r.percent, 0) / results.length) : 0;
    const accuracy = totalJudged ? Math.round((totalCorrect / totalJudged) * 100) : 0;

    return NextResponse.json({
      results,
      trend,
      subjects,
      types,
      summary: {
        testsAttempted: results.length,
        avgScore,
        accuracy,
        questionsAnswered: totalAnswered,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load analytics" }, { status: 500 });
  }
}
