import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { getDb } from "./mongo";

// Aira (AI doubts) is closed to a student while they have a test in
// progress — otherwise "Pause & exit", ask Aira, resume answers the paper.
//
// A test is "in progress" when the test page has saved progress for it
// (testprogress — written on start, after every answer, every 15 s and on
// Pause & exit; removed only once the attempt is submitted, or by an admin's
// End/Reset in Test Analytics) and the student has no finished attempt for it.
//
// There is deliberately no time-based expiry and no "time ran out" escape:
// a paused attempt can be resumed at any later date, so any expiry here
// would let "pause, wait, ask Aira, resume" through. The way out is to
// submit the test (the lock screen links to it); a test whose time has run
// out is submitted automatically when it is opened. Progress for a test that
// no longer exists is ignored, so it can't lock Aira for good.

export type ActiveExam = { testId: string; testName: string };

export async function activeExam(userId: string): Promise<ActiveExam | null> {
  if (!userId) return null;
  const db = await getDb();
  const open: any[] = await db
    .collection("testprogress")
    .find({ userId })
    .sort({ updatedAt: -1 })
    .limit(20)
    .toArray();
  for (const p of open) {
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
