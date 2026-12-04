import type { Db } from "mongodb";
import { resolveStudentEnrollment } from "@/lib/enrollment";

// Where a test stands in its scheduled window, for one student.
//
// Before: the end time only hid a test from the student's list 6 hours later.
// Anyone with the link (or a folder that listed the test) could still open and
// submit it days afterwards, and that late attempt counted in the result
// sheet and ranking. Now the server refuses to START or SUBMIT a test once
// every window that applies to the student has closed. A student who had
// already started before the end keeps their saved attempt and can submit it.
//
//   none     the test has no schedule that applies to this student — unchanged
//   upcoming starts later
//   live     open now
//   ended    every applicable window has closed (endAt = the latest one)
//
// An ended test stays closed to students who never started it — the exam PIN
// (pinGate below) is only for the students sitting a test that is open.
export type TestWindow = { state: "none" | "upcoming" | "live" | "ended"; endAt: number | null };

export async function testWindow(db: Db, orgId: string, testId: string, userId: string): Promise<TestWindow> {
  const docs: any[] = await db
    .collection("testschedules")
    .find({ orgId, testId, recordState: "ACTIVE" } as any)
    .project({ sectionIds: 1, startAt: 1, endAt: 1 })
    .toArray();
  if (docs.length === 0) return { state: "none", endAt: null };

  let mine: Set<string> | null = null;
  const applicable: any[] = [];
  for (const s of docs) {
    const secs: string[] = Array.isArray(s.sectionIds) ? s.sectionIds.map(String) : [];
    if (secs.length === 0) {
      applicable.push(s);
      continue;
    }
    if (!mine) mine = new Set((await resolveStudentEnrollment(db, userId, [])).studentSectionIds);
    if (secs.some((id) => mine!.has(id))) applicable.push(s);
  }
  if (applicable.length === 0) return { state: "none", endAt: null };

  const now = Date.now();
  let upcoming = false;
  let latestEnd = 0;
  for (const s of applicable) {
    const startAt = Number(s.startAt) || 0;
    const endAt = Number(s.endAt) || 0;
    if (startAt && now < startAt) {
      upcoming = true;
      continue;
    }
    if (!endAt) return { state: "live", endAt: null }; // open-ended window
    if (now <= endAt) return { state: "live", endAt };
    latestEnd = Math.max(latestEnd, endAt);
  }
  if (upcoming) return { state: "upcoming", endAt: null };

  return { state: "ended", endAt: latestEnd };
}

// Exam PIN: while an admin has a PIN open for a test (/api/cmds/tests/[id]/resit)
// a student must enter it before the (open) test starts. Anyone who has started, finished, or entered the
// PIN already is let through. The PIN stops being asked for when it expires.
//
// Strict by default: a student who opened the test before the PIN was switched
// on still has to enter it to (re)open it. `allowStarted` is only for SUBMITTING
// — someone already writing must never lose their answers to a PIN.
export async function pinGate(
  db: Db,
  orgId: string,
  testId: string,
  userId: string,
  opts: { allowStarted?: boolean } = {}
): Promise<"ok" | "needs_pin"> {
  const now = Date.now();
  const pin: any = await db.collection("testresits").findOne({ orgId, testId, closedAt: null, expiresAt: { $gte: now } } as any, { projection: { _id: 1 } });
  if (!pin) return "ok";
  const [grant, started, done] = await Promise.all([
    db.collection("resitgrants").findOne({ userId, resitId: String(pin._id) }, { projection: { _id: 1 } }),
    db.collection("testprogress").findOne({ userId, testId }, { projection: { _id: 1 } }),
    db.collection("userentityattempts").findOne({ userId, "entity.id": testId, "entity.type": "TEST", finished: true }, { projection: { _id: 1 } }),
  ]);
  return grant || done || (opts.allowStarted && started) ? "ok" : "needs_pin";
}
