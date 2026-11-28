import { ObjectId, type Db } from "mongodb";
import { isAdminProfile } from "@/lib/roles";

// Once a test is published to students (visible — or scheduled — for any
// section), only the institute admin may change it: its settings, its
// questions, renaming or deleting it. Teachers prepare tests until then.

export const LOCKED_MSG = "This test is published to students — only the institute admin can change it now.";
export const LOCKED_QUESTION_MSG = "This question is in a published test — only the institute admin can change it now.";

export async function isTestPublished(db: Db, testId: string): Promise<boolean> {
  if (!ObjectId.isValid(testId)) return false;
  const t: any = await db.collection("tests").findOne({ _id: new ObjectId(testId) }, { projection: { visibleSectionIds: 1 } });
  if (Array.isArray(t?.visibleSectionIds) && t.visibleSectionIds.length > 0) return true;
  return !!(await db.collection("testschedules").findOne({ testId, recordState: { $ne: "INACTIVE" } }, { projection: { _id: 1 } }));
}

// Published tests that contain this question (by id).
export async function publishedTestsWithQuestion(db: Db, qId: string): Promise<string[]> {
  const tests: any[] = await db
    .collection("tests")
    .find({ "metadata.qIds": qId, recordState: { $ne: "INACTIVE" } })
    .project({ name: 1 })
    .toArray();
  const out: string[] = [];
  for (const t of tests) if (await isTestPublished(db, String(t._id))) out.push(t.name || "a test");
  return out;
}

// For routes: true when this caller may NOT change the test.
export async function testLockedFor(db: Db, profile: string | null | undefined, testId: string): Promise<boolean> {
  return !isAdminProfile(profile) && (await isTestPublished(db, testId));
}

export async function questionLockedFor(db: Db, profile: string | null | undefined, qId: string): Promise<string[]> {
  if (isAdminProfile(profile)) return [];
  return publishedTestsWithQuestion(db, qId);
}
