import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// "Test completed": the day's test is over. From this moment a student who never
// started it can't start or submit it any more — they get it as a practice test (Practice-<name>).
// Students already writing keep their
// saved attempt and can still submit it.
//
// Works on top of the schedule the server already honours (lib/testWindow):
//  - every schedule of the test is cut off at "now" (its old start/end are kept
//    so Reopen can put them back);
//  - a test that has no schedule gets one closed schedule, marked closedManually.
const COLL = "testschedules";

async function admin(req: NextRequest) {
  const s = await sessionFromReq(req);
  if (!s) return { err: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  if ((s.profile || "").toUpperCase() !== "MANAGER")
    return { err: NextResponse.json({ error: "Only an admin can close or reopen a test" }, { status: 403 }) };
  return { s };
}

async function state(db: any, orgId: string, testId: string) {
  const docs: any[] = await db.collection(COLL).find({ orgId, testId, recordState: "ACTIVE" }).toArray();
  const now = Date.now();
  const manual = docs.find((d) => d.closedManually);
  const closedHere = docs.some((d) => d.closedAt);
  const real = docs.filter((d) => !d.closedManually);
  const open = real.some((d) => !(Number(d.endAt) && now > Number(d.endAt)) );
  const lastEnd = docs.reduce((m, d) => Math.max(m, Number(d.endAt) || 0), 0);
  return {
    scheduled: real.length > 0 || !!manual,
    closedByAdmin: closedHere || !!manual,
    closedAt: docs.reduce((m, d) => Math.max(m, Number(d.closedAt) || 0), 0) || null,
    hasEndTime: real.length > 0 && real.every((d) => Number(d.endAt) > 0) || !!manual,
    endedBySchedule: docs.length > 0 && !open && !closedHere && !manual,
    lastEnd: lastEnd || null,
    open: docs.length === 0 || (open && !closedHere && !manual),
  };
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await admin(req);
  if ("err" in a) return a.err;
  const db = await getDb();
  return NextResponse.json(await state(db, a.s.orgId, params.id));
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await admin(req);
  if ("err" in a) return a.err;
  const b = await req.json().catch(() => ({}));
  const orgId = a.s.orgId;
  const testId = params.id;
  const db = await getDb();
  const now = Date.now();
  const test: any = ObjectId.isValid(testId) ? await db.collection("tests").findOne({ _id: new ObjectId(testId) }, { projection: { name: 1 } }) : null;
  if (!test) return NextResponse.json({ error: "Test not found" }, { status: 404 });

  const tests = db.collection("tests");
  if (b.action === "close") {
    // Process 1 of 2: results open for students immediately. Remember what it was, for Reopen.
    const cur: any = await tests.findOne({ _id: new ObjectId(testId) }, { projection: { resultVisibility: 1, prevResultVisibility: 1 } });
    const was = String(cur?.resultVisibility || "VISIBLE").toUpperCase();
    if (was !== "VISIBLE") await tests.updateOne({ _id: new ObjectId(testId) }, { $set: { prevResultVisibility: was, resultVisibility: "VISIBLE", lastUpdated: now } });
    const docs: any[] = await db.collection(COLL).find({ orgId, testId, recordState: "ACTIVE" }).toArray();
    const real = docs.filter((d) => !d.closedManually);
    if (!real.length) {
      await db.collection(COLL).insertOne({
        orgId, testId, testName: test.name || "Test", sectionIds: [], sectionNames: [],
        startAt: now - 1000, endAt: now, closedManually: true, closedAt: now, closedBy: a.s.id,
        recordState: "ACTIVE", timeCreated: now, lastUpdated: now,
      } as any);
    }
    for (const d of real) {
      const ended = Number(d.endAt) && Number(d.endAt) <= now;
      if (ended || d.closedAt) continue; // already over
      await db.collection(COLL).updateOne(
        { _id: d._id },
        { $set: { prevStartAt: d.startAt ?? null, prevEndAt: d.endAt ?? null, startAt: Math.min(Number(d.startAt) || now, now - 1000), endAt: now, closedAt: now, closedBy: a.s.id, lastUpdated: now } }
      );
    }
    return NextResponse.json({ ok: true, ...(await state(db, orgId, testId)), resultVisibility: String(((await tests.findOne({ _id: new ObjectId(testId) }, { projection: { resultVisibility: 1 } })) as any)?.resultVisibility || "VISIBLE").toUpperCase() });
  }

  if (b.action === "reopen") {
    const cur: any = await tests.findOne({ _id: new ObjectId(testId) }, { projection: { prevResultVisibility: 1 } });
    if (cur?.prevResultVisibility) await tests.updateOne({ _id: new ObjectId(testId) }, { $set: { resultVisibility: cur.prevResultVisibility, lastUpdated: now }, $unset: { prevResultVisibility: "" } });
    await db.collection(COLL).deleteMany({ orgId, testId, closedManually: true });
    const docs: any[] = await db.collection(COLL).find({ orgId, testId, recordState: "ACTIVE", closedAt: { $gt: 0 } }).toArray();
    for (const d of docs)
      await db.collection(COLL).updateOne(
        { _id: d._id },
        { $set: { startAt: d.prevStartAt ?? null, endAt: d.prevEndAt ?? null, lastUpdated: now }, $unset: { closedAt: "", closedBy: "", prevStartAt: "", prevEndAt: "" } }
      );
    return NextResponse.json({ ok: true, ...(await state(db, orgId, testId)), resultVisibility: String(((await tests.findOne({ _id: new ObjectId(testId) }, { projection: { resultVisibility: 1 } })) as any)?.resultVisibility || "VISIBLE").toUpperCase() });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
