import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { getDb } from "./mongo";
import { LEGACY_LOCK_MS, stillRunning } from "./examClock";

// Aira (AI doubts) is closed to a student while they have a test in
// progress — otherwise "Pause & exit", ask Aira, resume answers the paper.
//
// A test is "in progress" when the test page has saved progress for it
// (testprogress — written when the exam starts, every few seconds while
// attempting and on Pause & exit, deleted on submit), its time is not over,
// and the student has no finished attempt for it. The clock keeps running
// while paused (lib/examClock), so Aira stays closed until the student
// submits or the test's time runs out — no matter how long they pause.

export type ActiveExam = { testId: string; testName: string };

export async function activeExam(userId: string): Promise<ActiveExam | null> {
  if (!userId) return null;
  const db = await getDb();
  const open: any[] = await db
    .collection("testprogress")
    .find({ userId, $or: [{ deadline: { $gt: Date.now() } }, { deadline: { $exists: false }, updatedAt: { $gt: Date.now() - LEGACY_LOCK_MS } }] })
    .sort({ updatedAt: -1 })
    .limit(20)
    .toArray();
  for (const p of open) {
    if (!stillRunning(p)) continue;
    const testId = String(p.testId);
    const finished = await db
      .collection("userentityattempts")
      .findOne({ userId, "entity.id": testId, finished: true }, { projection: { _id: 1 } });
    if (finished) continue;
    let t: any = null;
    if (ObjectId.isValid(testId)) {
      for (const coll of ["tests", "cmdstests"]) {
        t = await db.collection(coll).findOne({ _id: new ObjectId(testId) }, { projection: { name: 1 } });
        if (t) break;
      }
    }
    if (!t) continue;
    return { testId, testName: t.name || "your test" };
  }
  return null;
}

export function examLockMessage(exam: ActiveExam): string {
  return `Aira is closed while your test "${exam.testName}" is in progress. Finish and submit the test, then Aira will be available again.`;
}

// For API routes: a 423 response when the student is mid-exam, else null.
export async function examLockResponse(userId: string): Promise<NextResponse | null> {
  try {
    const exam = await activeExam(userId);
    if (!exam) return null;
    return NextResponse.json({ error: examLockMessage(exam), examLock: true, testId: exam.testId }, { status: 423 });
  } catch {
    return null; // never take Aira down because the check itself failed
  }
}
