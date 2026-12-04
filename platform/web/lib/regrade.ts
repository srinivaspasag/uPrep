import { ObjectId, type Db } from "mongodb";
import { isBlank } from "@/lib/testScore";

// Re-checks already-submitted answers after a question's answer key changes.
//
// The backend marks each answer CORRECT/INCORRECT/PARTIAL once, at submit
// time, and stores that verdict on userquestionattempts; every score, rank and
// report is worked out from it. So a corrected key has to be applied to the
// stored verdicts, or students who already took the test keep their old marks.
//
// judge() copies the live grader's rules (QuestionType.isCorrect in
// legacy/lms-master content-commons) so a re-check gives exactly what
// submitting the same answer today would give. Change them together.

export type Verdict = "CORRECT" | "INCORRECT" | "PARTIAL";

const sameItems = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");

function numericCorrect(correctRaw: string, givenRaw: string): boolean {
  const correct = correctRaw.trim();
  const given = givenRaw.trim();
  const c = Number(correct);
  const g = Number(given);
  if (!correct || !given || Number.isNaN(c) || Number.isNaN(g)) return false;
  if (c === g) return true;
  if (Math.abs(c) > Math.abs(g) || Math.sign(c) !== Math.sign(g)) return false;
  // A longer answer is accepted when it is within the last decimal place.
  const cPlaces = correct.length - correct.indexOf(".");
  const gPlaces = given.length - given.indexOf(".");
  const cDot = correct.includes(".");
  const gDot = given.includes(".");
  let n = 1;
  if (cDot && gDot) n = cPlaces === gPlaces ? gPlaces : Math.max(cPlaces, gPlaces) - 1;
  else if (gDot) n = gPlaces - 1;
  else if (cDot) n = cPlaces - 1;
  return Math.abs(g) - Math.abs(c) - 1 / Math.pow(10, Math.max(n, 1)) <= 1e-9;
}

export function judge(type: string, given: string[], key: string[], test: any): Verdict {
  const t = type.toUpperCase();
  if (t === "NUMERIC") return numericCorrect(String(key[0] ?? ""), String(given[0] ?? "")) ? "CORRECT" : "INCORRECT";

  const partialAllowed =
    t !== "SCQ" && !!test?.enablePartialMarks && (test.partialMarksQTypes || []).includes(t);
  if (sameItems(given, key)) return "CORRECT";
  const allInKey = given.every((a) => key.includes(a));
  if (partialAllowed) return allInKey ? "PARTIAL" : "INCORRECT";
  // Unless the test asks for every correct option on this type, choosing only
  // correct options counts as correct (the grader's rule).
  const exactOnly = t !== "SCQ" && (test?.oneOrMoreMarksQTypes || []).includes(t);
  return !exactOnly && allInKey ? "CORRECT" : "INCORRECT";
}

// Applies the question's current key to every submitted test answer for it.
// Teacher-graded rows are left alone. Returns what changed.
export async function regradeQuestion(db: Db, qId: string): Promise<{ changed: number; students: number }> {
  const none = { changed: 0, students: 0 };
  const [question, answer]: any[] = await Promise.all([
    db.collection("questions").findOne({ _id: new ObjectId(qId) }, { projection: { type: 1 } }),
    db.collection("answers").findOne({ qId }),
  ]);
  const type = String(question?.type || "SCQ").toUpperCase();
  const key: string[] = (answer?.answer || []).map(String);
  if (!question || key.length === 0 || !["SCQ", "MCQ", "PARA", "MATRIX", "NUMERIC"].includes(type)) return none;

  const rows: any[] = await db
    .collection("userquestionattempts")
    .find({ qId, isJudgeable: true, manualGraded: { $ne: true } })
    .toArray();
  if (rows.length === 0) return none;

  const attemptIds = Array.from(new Set(rows.map((r) => String(r.attemptId)))).filter((id) => ObjectId.isValid(id));
  const attempts: any[] = await db
    .collection("userentityattempts")
    .find({ _id: { $in: attemptIds.map((id) => new ObjectId(id)) }, "entity.type": "TEST" })
    .project({ entity: 1, userId: 1 })
    .toArray();
  const attemptById = new Map(attempts.map((a) => [String(a._id), a]));
  const testIds = Array.from(new Set(attempts.map((a) => String(a.entity.id)))).filter((id) => ObjectId.isValid(id));
  const tests: any[] = await db
    .collection("tests")
    .find({ _id: { $in: testIds.map((id) => new ObjectId(id)) } })
    .project({ enablePartialMarks: 1, partialMarksQTypes: 1, oneOrMoreMarksQTypes: 1, graceQIds: 1 })
    .toArray();
  const testById = new Map(tests.map((t) => [String(t._id), t]));

  const ops: any[] = [];
  const students = new Set<string>();
  for (const row of rows) {
    const attempt = attemptById.get(String(row.attemptId));
    if (!attempt || isBlank(row)) continue;
    const testDoc = testById.get(String(attempt.entity.id));
    // Grace marks: this question was given to everyone who attempted it, so any
    // chosen option counts as correct (switching grace off restores the real
    // verdict, because the key is judged again from scratch here).
    const graced = Array.isArray(testDoc?.graceQIds) && testDoc.graceQIds.map(String).includes(qId);
    const verdict: Verdict = graced ? "CORRECT" : judge(type, row.answerGiven.map(String), key, testDoc);
    if (verdict === String(row.isCorrect || "").toUpperCase()) continue;
    students.add(String(attempt.userId));
    ops.push({
      updateOne: {
        filter: { _id: row._id },
        // originalIsCorrect keeps what the student was first given.
        update: { $set: { isCorrect: verdict, originalIsCorrect: row.originalIsCorrect || row.isCorrect, regradedAt: Date.now() } },
      },
    });
  }
  if (ops.length) await db.collection("userquestionattempts").bulkWrite(ops);
  return { changed: ops.length, students: students.size };
}

// A finished attempt on a test that has graced questions: every graced question
// the student answered becomes correct. Run after each submit, because the live
// grader knows nothing about grace.
export async function graceAttempt(db: Db, attemptId: string, test: any): Promise<number> {
  const graced: string[] = Array.isArray(test?.graceQIds) ? test.graceQIds.map(String) : [];
  if (!graced.length || !attemptId) return 0;
  const rows: any[] = await db
    .collection("userquestionattempts")
    .find({ attemptId, qId: { $in: graced }, isJudgeable: true, manualGraded: { $ne: true } })
    .toArray();
  const ops = rows
    .filter((r) => !isBlank(r) && String(r.isCorrect || "").toUpperCase() !== "CORRECT")
    .map((r) => ({
      updateOne: {
        filter: { _id: r._id },
        update: { $set: { isCorrect: "CORRECT", originalIsCorrect: r.originalIsCorrect || r.isCorrect, regradedAt: Date.now() } },
      },
    }));
  if (ops.length) await db.collection("userquestionattempts").bulkWrite(ops);
  return ops.length;
}
