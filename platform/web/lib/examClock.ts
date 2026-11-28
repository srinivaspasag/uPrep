import { ObjectId, type Db } from "mongodb";

// The exam clock runs on the server and does NOT stop while a test is paused:
// a 3-hour test ends 3 hours after the student starts it, like NEET/JEE.
// Pausing still saves answers (phone died, app closed) but buys no extra time
// — otherwise "Pause & exit", look it up anywhere (Aira, ChatGPT, a book),
// resume with the same time left.
//
// testprogress.deadline (ms) is fixed on the first save of an attempt.
// Attempts paused before this rule existed have no deadline: their clock
// starts running from the moment they are next opened (deadline = now +
// the time they had left), so nobody loses time they were promised.

export const LEGACY_LOCK_MS = 24 * 60 * 60 * 1000;

export async function testDurationMs(db: Db, testId: string): Promise<number | null> {
  if (!ObjectId.isValid(testId)) return null;
  const t: any = await db.collection("tests").findOne({ _id: new ObjectId(testId) }, { projection: { duration: 1 } });
  const d = Number(t?.duration);
  return Number.isFinite(d) && d > 0 ? d : null;
}

// Seconds left on a saved attempt (0 = time is over).
export function secondsLeft(doc: any, now = Date.now()): number {
  if (typeof doc?.deadline === "number") return Math.max(0, Math.ceil((doc.deadline - now) / 1000));
  return typeof doc?.remaining === "number" ? Math.max(0, doc.remaining) : 0;
}

// Is this saved attempt still running (locks Aira)?
export function stillRunning(doc: any, now = Date.now()): boolean {
  if (typeof doc?.deadline === "number") return doc.deadline > now;
  // legacy (no deadline yet): the old rule — some time left, touched within a day
  return typeof doc?.remaining === "number" && doc.remaining > 0 && Number(doc.updatedAt) > now - LEGACY_LOCK_MS;
}
