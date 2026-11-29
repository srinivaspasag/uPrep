import { ObjectId, type Db } from "mongodb";
import { withSubjectNames } from "@/lib/sectionSubject";
import { isBlank, marksMap, questionMarks } from "@/lib/testScore";
import { memberInfo, pctOf, scoresByTest } from "@/lib/studentScores";
import { resolveChapterNames } from "@/lib/legacyBoard";

// One student's full report on one test — the "Student-Wise Analytics"
// screen of the institute dashboard (opened from the Result Sheet) and the
// student's own result page share it:
//   Performance  rank, score, %, time taken, question counts, subject level
//                (with subject rank) and topic (chapter) level
//   Answers      every question with the student's answer, the correct
//                answer, time spent and the solution (grid + question view)
//   Print sheet  overall summary with the topper's figures, sectional summary
// Scores come from lib/studentScores (best attempt, institute rank), so the
// numbers match Test Analytics and the Result Sheet exactly.

export type Verdict = "CORRECT" | "INCORRECT" | "PARTIAL" | "UNANSWERED" | "UNGRADED";

export type ReportQuestion = {
  num: number;
  id: string;
  section: string;
  topic: string;
  type: string;
  content: string;
  options: string[];
  chosen: string[]; // option indexes ("0".."n") or the typed value (NUMERIC)
  correct: string[];
  verdict: Verdict;
  marks: number;
  positive: number;
  negative: number;
  timeSec: number;
  solution: string;
};

export type ReportSection = {
  name: string;
  score: number;
  totalMarks: number;
  percent: number;
  totalQuestions: number;
  correct: number;
  partial: number;
  wrong: number;
  left: number;
  rank: number;
  timeSec: number; // time spent on this subject's questions
  accuracy: number; // correct of attempted (judged), %
};

export type RankRow = { rank: number; name: string; memberId: string; score: number; percent: number; isMe: boolean };

export type ReportTopic = {
  section: string;
  name: string;
  score: number;
  total: number;
  correct: number;
  wrong: number;
  left: number;
};

export type TestReport = {
  test: { id: string; name: string; totalMarks: number; totalQuestions: number; durationMin: number };
  student: { userId: string; name: string; memberId: string };
  overall: {
    rank: number;
    totalStudents: number;
    score: number;
    totalMarks: number;
    percent: number;
    timeSec: number;
    startAt: number;
    endAt: number;
    attempts: number;
    correct: number;
    partial: number;
    wrong: number;
    left: number;
    ungraded: number;
    attempted: number;
    accuracy: number;
    classAvg: number;
    topper: { score: number; attempted: number; accuracy: number; percent: number };
  };
  sections: ReportSection[];
  topics: ReportTopic[];
  // Top of the class on this test (and the student's own row if outside it).
  ranklist: RankRow[];
  questions: ReportQuestion[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;

// "a".."d" / "A".."D" -> "0".."3"; option indexes pass through.
function normIndex(v: any): string {
  const s = String(v ?? "").trim();
  if (/^[a-h]$/i.test(s)) return String(s.toLowerCase().charCodeAt(0) - 97);
  return s;
}

function accuracyOf(s: { correct: number; wrong: number; partial: number }) {
  const judged = s.correct + s.wrong + s.partial;
  return judged > 0 ? pctOf(s.correct, judged) : 0;
}

// null when the student has no finished attempt on this test.
export async function buildTestReport(db: Db, orgId: string, testId: string, userId: string): Promise<TestReport | null> {
  if (!ObjectId.isValid(testId)) return null;
  const rawTest: any = await db.collection("tests").findOne({ _id: new ObjectId(testId) });
  if (!rawTest) return null;
  const test: any = await withSubjectNames(db, orgId, rawTest);

  const [scored] = await scoresByTest(db, orgId, [testId]);
  const me = scored?.rows.find((r) => r.userId === userId);
  if (!scored || !me) return null;
  const top = scored.rows[0];

  const rows: any[] = await db.collection("userquestionattempts").find({ attemptId: me.attemptId }).toArray();
  const rowByQ = new Map<string, any>();
  for (const r of rows) if (!rowByQ.has(String(r.qId))) rowByQ.set(String(r.qId), r);

  const meta: any[] = Array.isArray(test.metadata) ? test.metadata : [];
  const qIds: string[] = meta.flatMap((m) => (Array.isArray(m?.qIds) ? m.qIds.map(String) : []));
  const oids = qIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const [qDocs, aDocs] = await Promise.all([
    db
      .collection("questions")
      .find({ _id: { $in: oids } })
      .project({ content: 1, options: 1, type: 1, boardIds: 1, "solutionInfo.explanation": 1 })
      .toArray(),
    db.collection("answers").find({ qId: { $in: qIds } }).project({ qId: 1, answer: 1 }).toArray(),
  ]);
  const qById = new Map((qDocs as any[]).map((q) => [String(q._id), q]));
  const ansByQ = new Map((aDocs as any[]).map((a) => [String(a.qId), a.answer || []]));

  // Topic = the question's chapter (last boardIds entry), named by the
  // board service; untagged questions fall under "Other".
  const chapterOf = (q: any) => (Array.isArray(q?.boardIds) && q.boardIds.length ? String(q.boardIds[q.boardIds.length - 1]) : "");
  const chapterIds = Array.from(new Set((qDocs as any[]).map(chapterOf).filter(Boolean)));
  const chapterName = chapterIds.length ? await resolveChapterNames(orgId, chapterIds) : {};

  const marks = marksMap(test);
  const questions: ReportQuestion[] = [];
  let num = 0;
  for (const m of meta) {
    const section = m?.name || "Section";
    for (const raw of Array.isArray(m?.qIds) ? m.qIds : []) {
      const id = String(raw);
      num++;
      const q = qById.get(id);
      const row = rowByQ.get(id);
      const type = String(q?.type || "SCQ").toUpperCase();
      const numeric = type === "NUMERIC";
      const chosen = row && !isBlank(row) ? (row.answerGiven as any[]).map((v) => (numeric ? String(v) : normIndex(v))) : [];
      const v = String(row?.isCorrect || "").toUpperCase();
      const verdict: Verdict = chosen.length === 0
        ? "UNANSWERED"
        : !row.isJudgeable
        ? "UNGRADED"
        : v === "CORRECT"
        ? "CORRECT"
        : v === "PARTIAL"
        ? "PARTIAL"
        : "INCORRECT";
      const ch = chapterOf(q);
      questions.push({
        num,
        id,
        section,
        topic: (ch && chapterName[ch]) || "Other",
        type,
        content: q?.content || "",
        options: Array.isArray(q?.options) ? q.options : [],
        chosen,
        correct: ((ansByQ.get(id) || []) as any[]).map((x) => (numeric ? String(x) : normIndex(x))),
        verdict,
        marks: questionMarks(row, marks[id]),
        positive: Number(marks[id]?.positive) || 0,
        negative: Number(marks[id]?.negative) || 0,
        timeSec: Math.round(Number(row?.timeTaken) || 0),
        solution: q?.solutionInfo?.explanation || "",
      });
    }
  }

  // Subject level, with the student's rank on each subject's score.
  const sections: ReportSection[] = me.summary.sections.map((s, i) => {
    const qs = questions.filter((q) => q.section === s.name);
    const partial = qs.filter((q) => q.verdict === "PARTIAL").length;
    const better = scored.rows.filter((r) => (r.summary.sections[i]?.score ?? 0) > s.score).length;
    return {
      name: s.name,
      score: s.score,
      totalMarks: s.totalMarks,
      percent: pctOf(s.score, s.totalMarks),
      totalQuestions: s.totalQuestions,
      correct: s.correct,
      partial,
      wrong: s.wrong - partial,
      left: s.left,
      rank: better + 1,
      timeSec: qs.reduce((t, q) => t + q.timeSec, 0),
      accuracy: accuracyOf({ correct: s.correct, wrong: s.wrong - partial, partial }),
    };
  });

  // Topic level: per section, per chapter.
  const topicMap = new Map<string, ReportTopic>();
  for (const q of questions) {
    const k = `${q.section}\u0000${q.topic}`;
    const t = topicMap.get(k) || { section: q.section, name: q.topic, score: 0, total: 0, correct: 0, wrong: 0, left: 0 };
    t.total++;
    t.score += q.marks;
    if (q.verdict === "CORRECT") t.correct++;
    else if (q.verdict === "UNANSWERED") t.left++;
    else if (q.verdict !== "UNGRADED") t.wrong++;
    topicMap.set(k, t);
  }
  const topics = Array.from(topicMap.values()).map((t) => ({ ...t, score: round1(t.score) }));

  const RANK_TOP = 10;
  const rankRows = scored.rows.filter((r, i) => i < RANK_TOP || r.userId === userId);
  const rankInfo = await memberInfo(db, orgId, rankRows.map((r) => r.userId));
  const ranklist: RankRow[] = rankRows.map((r) => ({
    rank: r.rank,
    name: rankInfo.get(r.userId)?.name || "Student",
    memberId: rankInfo.get(r.userId)?.memberId || "",
    score: r.score,
    percent: r.percent,
    isMe: r.userId === userId,
  }));
  const info = rankInfo.get(userId) || (await memberInfo(db, orgId, [userId])).get(userId);
  const sm = me.summary;
  const attempted = sm.correct + sm.wrong + sm.partial + sm.ungraded;
  const ts = top.summary;
  return {
    test: {
      id: testId,
      name: test.name || test.title || "Test",
      totalMarks: me.totalMarks,
      totalQuestions: sm.totalQuestions,
      durationMin: Number(test.duration) ? Math.round(Number(test.duration) / 60000) : 0,
    },
    student: { userId, name: info?.name || "Student", memberId: info?.memberId || "" },
    overall: {
      rank: me.rank,
      totalStudents: me.totalStudents,
      score: me.score,
      totalMarks: me.totalMarks,
      percent: me.percent,
      timeSec: me.timeSec,
      startAt: me.startAt,
      endAt: me.endAt,
      attempts: me.attempts,
      correct: sm.correct,
      partial: sm.partial,
      wrong: sm.wrong,
      left: sm.left,
      ungraded: sm.ungraded,
      attempted,
      accuracy: accuracyOf(sm),
      classAvg: round1(scored.rows.reduce((s, r) => s + r.score, 0) / scored.rows.length),
      topper: {
        score: top.score,
        attempted: ts.correct + ts.wrong + ts.partial + ts.ungraded,
        accuracy: accuracyOf(ts),
        percent: top.percent,
      },
    },
    sections,
    topics,
    ranklist,
    questions,
  };
}
