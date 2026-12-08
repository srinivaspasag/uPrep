import type { Db } from "mongodb";
import { resolveStudentEnrollment } from "@/lib/enrollment";

// The tests a student MISSED: scheduled for them, every window that applies to
// them has closed, and they never finished the test. Used by the student's
// "Missed Tests" folder, to keep those tests out of the normal subject folders,
// and by the Tests page — one rule everywhere.
export type MissedTest = { testId: string; testName: string; startAt: number | null; endAt: number; durationMin: number | null };

export async function missedTestsFor(db: Db, orgId: string, userId: string, maxAgeMs = 90 * 24 * 60 * 60 * 1000): Promise<MissedTest[]> {
  const docs: any[] = await db.collection("testschedules").find({ orgId, recordState: "ACTIVE" } as any).sort({ startAt: -1 }).limit(5000).toArray();
  if (docs.length === 0) return [];
  const mine = new Set((await resolveStudentEnrollment(db, userId, [])).studentSectionIds);
  const now = Date.now();
  const by = new Map<string, { name: string; start: number; durationMin: number | null; ends: number[]; open: boolean }>();
  for (const s of docs) {
    const secs: string[] = Array.isArray(s.sectionIds) ? s.sectionIds.map(String) : [];
    if (secs.length && !secs.some((id) => mine.has(id))) continue; // not scheduled for this student
    const id = String(s.testId);
    const e = by.get(id) || { name: s.testName || "Test", start: Number(s.startAt) || 0, durationMin: s.durationMin || null, ends: [] as number[], open: false };
    const startAt = Number(s.startAt) || 0;
    const endAt = Number(s.endAt) || 0;
    if (!endAt || now <= endAt || (startAt && now < startAt)) e.open = true; // live, upcoming or open-ended
    else e.ends.push(endAt);
    e.start = Math.max(e.start, startAt);
    by.set(id, e);
  }
  const ended = Array.from(by.entries()).filter(([, e]) => !e.open && e.ends.length);
  if (ended.length === 0) return [];
  const fin: any[] = await db
    .collection("userentityattempts")
    .find({ userId, "entity.type": "TEST", finished: true })
    .project({ "entity.id": 1 })
    .toArray();
  const done = new Set(fin.map((f) => String(f.entity?.id)));
  return ended
    .filter(([id, e]) => !done.has(id) && now - Math.max(...e.ends) < maxAgeMs)
    .map(([id, e]) => ({ testId: id, testName: e.name, startAt: e.start || null, endAt: Math.max(...e.ends), durationMin: e.durationMin }))
    .sort((a, b) => b.endAt - a.endAt);
}
