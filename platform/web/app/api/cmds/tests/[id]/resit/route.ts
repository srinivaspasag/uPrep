import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "crypto";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { testDurationMs } from "@/lib/examClock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Exam PIN. The admin makes a random 4-digit PIN for a test, shown ONLY here
// (MANAGER), and reads it out in the exam hall; students enter it to open the
// test. It lasts for the exam's full time (the scheduled window, or the test's
// duration), then closes by itself. Not for absent students: an ended test
// stays closed. Reading, making and closing it are all admin-only — teachers can't
// see the PIN.
async function admin(req: NextRequest) {
  const s = await sessionFromReq(req);
  if (!s) return { err: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  if ((s.profile || "").toUpperCase() !== "MANAGER")
    return { err: NextResponse.json({ error: "Only an admin can see or turn on the exam PIN" }, { status: 403 }) };
  return { s };
}

const shape = (r: any) =>
  r ? { pin: r.pin, startsAt: r.startsAt, expiresAt: r.expiresAt, entered: r.entered ?? 0 } : null;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await admin(req);
  if ("err" in a) return a.err;
  const db = await getDb();
  const r: any = await db.collection("testresits").findOne({ orgId: a.s.orgId, testId: params.id, closedAt: null, expiresAt: { $gte: Date.now() } } as any);
  if (!r) return NextResponse.json({ resit: null });
  const entered = await db.collection("resitgrants").countDocuments({ resitId: String(r._id) });
  return NextResponse.json({ resit: shape({ ...r, entered }), now: Date.now() });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await admin(req);
  if ("err" in a) return a.err;
  const db = await getDb();
  const now = Date.now();
  // The PIN is for the students sitting the test, so it can only be turned on
  // while the test is open — not after its time is over (absent students don't
  // get in with it).
  {
    const all: any[] = await db.collection("testschedules").find({ orgId: a.s.orgId, testId: params.id, recordState: "ACTIVE" } as any).project({ endAt: 1 }).toArray();
    if (all.length && all.every((x) => Number(x.endAt) > 0 && Number(x.endAt) < now))
      return NextResponse.json({ error: "This test's time is over, so a PIN can't be turned on for it." }, { status: 409 });
  }
  // Only one open PIN per test: a new one replaces (closes) the old.
  await db.collection("testresits").updateMany({ orgId: a.s.orgId, testId: params.id, closedAt: null } as any, { $set: { closedAt: now } });
  // Lasts for the exam's full time: until the scheduled window closes if the
  // test is scheduled, otherwise for its duration from now (a hall sitting).
  const dur = (await testDurationMs(db, params.id)) || 3 * 3600e3;
  const sched: any[] = await db.collection("testschedules").find({ orgId: a.s.orgId, testId: params.id, recordState: "ACTIVE" } as any).project({ endAt: 1 }).toArray();
  const openEnds = sched.map((x) => Number(x.endAt) || 0).filter((e) => e > now);
  const expiresAt = openEnds.length ? Math.max(...openEnds) : now + dur;
  const pin = String(randomInt(0, 10000)).padStart(4, "0");
  const doc = { orgId: a.s.orgId, testId: params.id, pin, startsAt: now, expiresAt, closedAt: null, createdBy: a.s.id };
  await db.collection("testresits").insertOne(doc as any);
  return NextResponse.json({ resit: shape(doc), now });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await admin(req);
  if ("err" in a) return a.err;
  const db = await getDb();
  await db.collection("testresits").updateMany({ orgId: a.s.orgId, testId: params.id, closedAt: null } as any, { $set: { closedAt: Date.now() } });
  return NextResponse.json({ ok: true });
}
