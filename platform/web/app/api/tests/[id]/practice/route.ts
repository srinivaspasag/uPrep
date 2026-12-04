import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { fetchTestPayload } from "@/lib/test-payload";
import { testWindow } from "@/lib/testWindow";
import { judge } from "@/lib/regrade";
import { marksMap } from "@/lib/testScore";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Practice mode for a test whose window has closed and that the student never
// took ("missed tests"). It is kept completely apart from the real attempt:
// nothing is sent to the exam backend, nothing is written to
// userentityattempts / userquestionattempts, so it can never reach the result
// sheet, ranks or analytics. Attempts are only kept in `practiceattempts` so
// the student (and a teacher, if ever needed) can look back at them.
async function allowed(req: NextRequest, testId: string) {
  const session = await sessionFromReq(req);
  if (!session) return { error: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  const db = await getDb();
  const staff = isStaff(session.profile);
  if (!staff) {
    const done = await db
      .collection("userentityattempts")
      .findOne({ userId: session.id, "entity.id": testId, "entity.type": "TEST", finished: true }, { projection: { _id: 1 } });
    if (done) return { error: NextResponse.json({ error: "You already took this test — see your result." }, { status: 409 }) };
    const w = await testWindow(db, session.orgId, testId, session.id);
    if (w.state !== "ended")
      return { error: NextResponse.json({ error: "Practice opens once the test window has closed." }, { status: 403 }) };
  }
  return { session, db };
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await allowed(req, params.id);
  if ("error" in a) return a.error;
  try {
    const { test, questions } = await fetchTestPayload(params.id, a.session.orgId, a.session.id);
    return NextResponse.json({ test, questions });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load test" }, { status: e?.legacy ? 400 : 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const a = await allowed(req, params.id);
  if ("error" in a) return a.error;
  const { session, db } = a;
  const body = await req.json().catch(() => ({}));
  const given: Record<string, string[]> = {};
  for (const [q, v] of Object.entries(body.answers || {})) {
    const arr = (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "").trim()).filter((x) => x !== "");
    if (arr.length) given[q] = arr;
  }
  try {
    const test: any = ObjectId.isValid(params.id)
      ? await db.collection("tests").findOne({ _id: new ObjectId(params.id) })
      : null;
    if (!test) return NextResponse.json({ error: "Test not found" }, { status: 404 });
    const marks = marksMap(test);
    const qIds: string[] = (test.metadata || []).flatMap((m: any) => (m?.qIds || []).map(String));
    const oids = qIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
    const [qs, keys]: any[] = await Promise.all([
      db.collection("questions").find({ _id: { $in: oids } }).project({ type: 1 }).toArray(),
      db.collection("answers").find({ qId: { $in: qIds } }).toArray(),
    ]);
    const typeOf = new Map<string, string>(qs.map((q: any) => [String(q._id), String(q.type || "SCQ")]));
    const keyOf = new Map<string, string[]>(keys.map((k: any) => [String(k.qId), ((k.answer || []).map(String) as string[])]));

    let score = 0;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    const items = qIds.map((qId) => {
      const key: string[] = keyOf.get(qId) || [];
      const g = given[qId] || [];
      const mk = marks[qId] || { positive: 0, negative: 0 };
      let verdict: "CORRECT" | "INCORRECT" | "PARTIAL" | "SKIPPED" = "SKIPPED";
      if (g.length && key.length) verdict = judge(typeOf.get(qId) || "SCQ", g, key, test);
      if (verdict === "CORRECT") {
        correct++;
        score += Number(mk.positive) || 0;
      } else if (verdict === "INCORRECT") {
        wrong++;
        score -= Number(mk.negative) || 0;
      } else if (verdict === "SKIPPED") skipped++;
      return { qId, verdict, given: g, key };
    });
    const total = qIds.reduce((s, id) => s + (Number(marks[id]?.positive) || 0), 0);
    await db.collection("practiceattempts").insertOne({
      userId: session.id,
      orgId: session.orgId,
      testId: params.id,
      answers: given,
      score,
      total,
      takenAt: Date.now(),
    });
    return NextResponse.json({ score, total, correct, wrong, skipped, items });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Practice check failed" }, { status: 500 });
  }
}
