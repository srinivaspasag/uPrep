import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { secondsLeft, testDurationMs } from "@/lib/examClock";
import { isStaff } from "@/lib/roles";
import { testWindow, pinGate } from "@/lib/testWindow";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PROGRESS_COLL = "testprogress";

// In-progress attempt state so a student can pause a test and resume later (the
// legacy app persisted attempt state server-side; the new take-test flow kept
// it only in memory). Keyed by (userId, testId).
async function userId(req: NextRequest): Promise<string | null> {
  const s = await sessionFromReq(req);
  return s?.id || null;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const uid = await userId(req);
  if (!uid) return NextResponse.json({ progress: null }, { status: 401 });
  try {
    const db = await getDb();
    const doc: any = await db
      .collection(PROGRESS_COLL)
      .findOne({ userId: uid, testId: params.id });
    if (!doc) return NextResponse.json({ progress: null });
    // Attempt paused before the clock kept running: its clock starts now.
    if (typeof doc.deadline !== "number" && typeof doc.remaining === "number" && doc.remaining > 0) {
      doc.deadline = Date.now() + doc.remaining * 1000;
      await db.collection(PROGRESS_COLL).updateOne({ _id: doc._id, deadline: { $exists: false } }, { $set: { deadline: doc.deadline } });
    }
    return NextResponse.json({
      progress: {
        answers: doc.answers || {},
        visited: doc.visited || {},
        marked: doc.marked || {},
        currentQId: doc.currentQId || null,
        // from the server's deadline — the clock kept running while paused
        remaining: secondsLeft(doc),
        deadline: doc.deadline ?? null,
        qTime: doc.qTime || {},
        updatedAt: doc.updatedAt,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ progress: null, error: e?.message }, { status: 500 });
  }
}

type SaveBody = {
  answers?: Record<string, number>;
  remaining?: number;
  visited?: Record<string, boolean>;
  marked?: Record<string, boolean>;
  currentQId?: string | null;
  qTime?: Record<string, number>;
};

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const uid = await userId(req);
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as SaveBody;
  try {
    const db = await getDb();
    const now = Date.now();
    // The deadline is fixed by the server when the attempt is first saved
    // (the test page saves the moment the exam starts) and never moves.
    const existing: any = await db
      .collection(PROGRESS_COLL)
      .findOne({ userId: uid, testId: params.id }, { projection: { deadline: 1, remaining: 1 } });
    // Window closed and no attempt under way: nothing may be started now.
    if (!existing) {
      const sess = await sessionFromReq(req);
      if (sess?.orgId && !isStaff(sess.profile)) {
        const w = await testWindow(db, sess.orgId, params.id, uid);
        if (w.state === "ended") return NextResponse.json({ ok: false, ended: true, error: "This test has ended." }, { status: 403 });
        if ((await pinGate(db, sess.orgId, params.id, uid)) === "needs_pin")
          return NextResponse.json({ ok: false, pinRequired: true, error: "Enter the exam PIN to start." }, { status: 403 });
      }
    }
    // Already submitted: a late autosave must not re-open the attempt.
    if (!existing) {
      const done = await db
        .collection("userentityattempts")
        .findOne({ userId: uid, "entity.id": params.id, finished: true }, { projection: { _id: 1 } });
      if (done) return NextResponse.json({ ok: false, finished: true });
    }
    let deadline: number | undefined;
    if (typeof existing?.deadline !== "number") {
      const dur = await testDurationMs(db, params.id);
      const clientLeft = typeof b.remaining === "number" && b.remaining > 0 ? b.remaining * 1000 : null;
      // a resumed legacy attempt keeps what it had left; a new one gets the
      // full duration (never more than the test allows)
      const left = existing ? (typeof existing.remaining === "number" ? existing.remaining * 1000 : clientLeft) : dur ?? clientLeft;
      if (left) deadline = now + Math.min(left, dur ?? left);
    }
    await db.collection(PROGRESS_COLL).updateOne(
      { userId: uid, testId: params.id },
      {
        $set: {
          ...(deadline ? { deadline } : {}),
          answers: b.answers || {},
          visited: b.visited || {},
          marked: b.marked || {},
          currentQId: b.currentQId || null,
          remaining: typeof b.remaining === "number" ? b.remaining : null,
          qTime: b.qTime || {},
          updatedAt: now,
        },
      },
      { upsert: true }
    );
    const saved: any = await db.collection(PROGRESS_COLL).findOne({ userId: uid, testId: params.id }, { projection: { deadline: 1 } });
    return NextResponse.json({ ok: true, left: typeof saved?.deadline === "number" ? secondsLeft(saved) : null });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Save failed" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const uid = await userId(req);
  if (!uid) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  try {
    const db = await getDb();
    // Only once the attempt is submitted (the test page clears it then).
    // Deleting it mid-test would open Aira and restart the test with a fresh
    // clock; an admin can still clear it with End/Reset in Test Analytics.
    const finished = await db
      .collection("userentityattempts")
      .findOne({ userId: uid, "entity.id": params.id, finished: true }, { projection: { _id: 1 } });
    if (!finished) return NextResponse.json({ error: "Submit the test first" }, { status: 409 });
    await db.collection(PROGRESS_COLL).deleteOne({ userId: uid, testId: params.id });
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Clear failed" }, { status: 500 });
  }
}
