import { ObjectId, type Db } from "mongodb";
import { withSubjectNames } from "@/lib/sectionSubject";
import { summarize, type ScoreSummary } from "@/lib/testScore";

// Per-student, per-test best scores for the CMDS student-level analytics
// (Program Analytics "Student-wise scores" and the Student Analytics page).
//
// Scores come from lib/testScore's summarize() — the same marks-map rules the
// student's own result page uses — so a teacher and the student always see
// the same number. "Best attempt wins", same as the Test Analytics result
// sheet. Only real students count (staff/QA attempts are dropped, see the
// note in app/api/cmds/tests/analytics/route.ts), and rank is the standard
// competition rank among this institute's students on that test.

export type StudentTestScore = {
  testId: string;
  userId: string;
  score: number;
  totalMarks: number;
  percent: number;
  attempts: number;
  lastAt: number;
  timeSec: number;
  // The best attempt itself (the one every number here describes).
  attemptId: string;
  startAt: number;
  endAt: number;
  rank: number;
  totalStudents: number;
  summary: ScoreSummary;
};

export type TestScores = {
  testId: string;
  name: string;
  totalMarks: number;
  totalQuestions: number;
  date: number;
  // Sorted best score first.
  rows: StudentTestScore[];
  avgPercent: number;
};

export const pctOf = (score: number, total: number) => (total > 0 ? Math.round((score / total) * 1000) / 10 : 0);

function oids(ids: string[]): ObjectId[] {
  return ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
}

// Ids (of those given) that are orgmembers with the STUDENT profile.
export async function studentIdsAmong(db: Db, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const docs = await db
    .collection("orgmembers")
    .find({ _id: { $in: oids(userIds) } })
    .project({ profile: 1 })
    .toArray();
  return new Set(
    (docs as any[]).filter((m) => String(m.profile || "").toUpperCase() === "STUDENT").map((m) => String(m._id))
  );
}

// Best score of every student on each of the given tests (testIds omitted =
// every test with a finished attempt in the org).
export async function scoresByTest(db: Db, orgId: string, testIds?: string[]): Promise<TestScores[]> {
  const match: any = { orgId, "entity.type": "TEST", finished: true };
  if (testIds) match["entity.id"] = { $in: testIds };
  const rawAttempts: any[] = await db.collection("userentityattempts").find(match).toArray();
  if (rawAttempts.length === 0) return [];

  const students = await studentIdsAmong(db, Array.from(new Set(rawAttempts.map((a) => String(a.userId)))));
  const attempts = rawAttempts.filter((a) => students.has(String(a.userId)));
  if (attempts.length === 0) return [];

  const qAttempts: any[] = await db
    .collection("userquestionattempts")
    .find({ attemptId: { $in: attempts.map((a) => String(a._id)) } })
    .toArray();
  const rowsByAttempt = new Map<string, any[]>();
  for (const q of qAttempts) {
    const k = String(q.attemptId);
    if (!rowsByAttempt.has(k)) rowsByAttempt.set(k, []);
    rowsByAttempt.get(k)!.push(q);
  }

  const byTest = new Map<string, any[]>();
  for (const a of attempts) {
    const tid = String(a.entity?.id);
    if (!byTest.has(tid)) byTest.set(tid, []);
    byTest.get(tid)!.push(a);
  }
  const testDocs: any[] = await Promise.all(
    (
      await db
        .collection("tests")
        .find({ _id: { $in: oids(Array.from(byTest.keys())) } })
        .project({ name: 1, title: 1, metadata: 1, totalMarks: 1 })
        .toArray()
    ).map((t) => withSubjectNames(db, orgId, t as any))
  );
  const testById = new Map(testDocs.map((t) => [String(t._id), t]));

  const out: TestScores[] = [];
  for (const [testId, list] of Array.from(byTest.entries())) {
    const test = testById.get(testId);
    if (!test) continue;
    const best = new Map<string, Omit<StudentTestScore, "rank" | "totalStudents">>();
    let date = 0;
    for (const at of list) {
      const uid = String(at.userId);
      const summary = summarize(test, rowsByAttempt.get(String(at._id)) || []);
      const totalMarks = Number(test.totalMarks) || summary.totalMarks;
      const start = Number(at.timeCreated) || 0;
      const end = Number(at.endTime) || start;
      date = Math.max(date, end);
      const prev = best.get(uid);
      const attemptsSoFar = (prev?.attempts || 0) + 1;
      const lastAt = Math.max(prev?.lastAt || 0, end);
      if (!prev || summary.score > prev.score) {
        best.set(uid, {
          testId,
          userId: uid,
          score: summary.score,
          totalMarks,
          percent: pctOf(summary.score, totalMarks),
          attempts: attemptsSoFar,
          lastAt,
          timeSec: start && end > start ? Math.round((end - start) / 1000) : 0,
          attemptId: String(at._id),
          startAt: start,
          endAt: end,
          summary,
        });
      } else {
        prev.attempts = attemptsSoFar;
        prev.lastAt = lastAt;
      }
    }
    const sorted = Array.from(best.values()).sort((a, b) => b.score - a.score);
    // Standard competition ranking: ties share a rank (2, 2, then 4).
    let rank = 1;
    const rows: StudentTestScore[] = sorted.map((r, i) => {
      if (i > 0 && r.score < sorted[i - 1].score) rank = i + 1;
      return { ...r, rank, totalStudents: sorted.length };
    });
    const totalMarks = rows[0]?.totalMarks || 0;
    out.push({
      testId,
      name: test.name || test.title || "Test",
      totalMarks,
      totalQuestions: rows[0]?.summary.totalQuestions || 0,
      date,
      rows,
      avgPercent: rows.length ? Math.round((rows.reduce((s, r) => s + r.percent, 0) / rows.length) * 10) / 10 : 0,
    });
  }
  return out.sort((a, b) => a.date - b.date);
}

export async function memberInfo(db: Db, orgId: string, userIds: string[]) {
  const docs: any[] = userIds.length
    ? await db
        .collection("orgmembers")
        .find({ _id: { $in: oids(userIds) }, orgId })
        .project({ firstName: 1, lastName: 1, memberId: 1, contactNumber: 1, email: 1, programMemberships: 1 })
        .toArray()
    : [];
  return new Map(
    docs.map((m) => [
      String(m._id),
      {
        name: `${m.firstName || ""} ${m.lastName || ""}`.trim() || m.memberId || "Student",
        memberId: m.memberId || "",
        contactNumber: m.contactNumber || "",
        email: m.email || "",
        programIds: Array.isArray(m.programMemberships) ? m.programMemberships.map((p: any) => String(p.programId)) : [],
      },
    ])
  );
}
