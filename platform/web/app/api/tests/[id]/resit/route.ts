import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// A student enters the exam-hall PIN. Right PIN while the PIN is on -> the test
// opens for them (see pinGate in lib/testWindow). A 4-digit PIN can be
// guessed, so 5 wrong tries lock that student out of the test for 5 minutes.
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const pin = String(body.pin ?? "").trim();
  const db = await getDb();
  const now = Date.now();
  const key = { userId: session.id, testId: params.id };

  const f: any = await db.collection("resitfails").findOne(key);
  if (f?.lockedUntil && f.lockedUntil > now)
    return NextResponse.json({ error: `Too many wrong tries. Try again in ${Math.ceil((f.lockedUntil - now) / 60000)} min.` }, { status: 429 });

  const resit: any = await db.collection("testresits").findOne({ orgId: session.orgId, testId: params.id, closedAt: null, expiresAt: { $gte: now } } as any);
  if (!resit) return NextResponse.json({ error: "No PIN is on for this test." }, { status: 403 });

  if (!/^\d{4}$/.test(pin) || !same(pin, String(resit.pin))) {
    const fails = (f?.lockedUntil && f.lockedUntil <= now ? 0 : f?.fails || 0) + 1;
    await db.collection("resitfails").updateOne(key, { $set: { fails: fails >= MAX_FAILS ? 0 : fails, lockedUntil: fails >= MAX_FAILS ? now + LOCK_MS : 0 } }, { upsert: true });
    return NextResponse.json({ error: fails >= MAX_FAILS ? "Too many wrong tries. Wait 5 minutes." : "That PIN isn't right. Ask the invigilator." }, { status: 403 });
  }

  await db.collection("resitgrants").updateOne(
    { userId: session.id, resitId: String(resit._id) },
    { $setOnInsert: { userId: session.id, testId: params.id, resitId: String(resit._id), at: now } },
    { upsert: true }
  );
  await db.collection("resitfails").deleteOne(key);
  return NextResponse.json({ ok: true });
}
