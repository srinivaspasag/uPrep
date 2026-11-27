import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";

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
    return NextResponse.json({
      progress: {
        answers: doc.answers || {},
        visited: doc.visited || {},
        marked: doc.marked || {},
        currentQId: doc.currentQId || null,
        remaining: doc.remaining ?? null,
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
    // Time left can only go DOWN, and never above the test's own duration.
    // This record is what keeps Aira closed mid-test (lib/examLock) and what
    // a resume restores, so a hand-made request must not be able to "run the
    // clock out" to open Aira and then put the time back, or add time.
    let remaining: number | null = typeof b.remaining === "number" && Number.isFinite(b.remaining) ? Math.max(0, b.remaining) : null;
    const prev: any = await db.collection(PROGRESS_COLL).findOne({ userId: uid, testId: params.id }, { projection: { remaining: 1 } });
    if (typeof prev?.remaining === "number") remaining = remaining === null ? prev.remaining : Math.min(remaining, prev.remaining);
    if (remaining !== null && ObjectId.isValid(params.id)) {
      const t: any = await db.collection("tests").findOne({ _id: new ObjectId(params.id) }, { projection: { duration: 1 } });
      const maxSec = Number(t?.duration) > 0 ? Math.ceil(Number(t.duration) / 1000) : 0;
      if (maxSec) remaining = Math.min(remaining, maxSec);
    }
    await db.collection(PROGRESS_COLL).updateOne(
      { userId: uid, testId: params.id },
      {
        $set: {
          answers: b.answers || {},
          visited: b.visited || {},
          marked: b.marked || {},
          currentQId: b.currentQId || null,
          remaining,
          qTime: b.qTime || {},
          updatedAt: Date.now(),
        },
      },
      { upsert: true }
    );
    return NextResponse.json({ ok: true });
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
