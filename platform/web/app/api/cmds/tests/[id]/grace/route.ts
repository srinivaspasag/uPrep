import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { regradeQuestion } from "@/lib/regrade";
import { logKeyChange } from "@/lib/keyLog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Grace marks on one question of one test: everyone who attempted it (chose any
// option) gets it as correct — for a question that is out of syllabus, from the
// wrong subject, or has a wrong key. Reversible: switching it off judges every
// answer against the key again. Marks, ranks and reports all follow, because
// they are all worked out from the stored verdicts.
//   POST { qId, on: boolean } -> { ok, graceQIds, changed, students }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!isStaff(session.profile)) return NextResponse.json({ error: "Staff only" }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const qId = String(b.qId || "");
  const on = b.on === true;
  if (!ObjectId.isValid(params.id) || !ObjectId.isValid(qId)) return NextResponse.json({ error: "Invalid test or question" }, { status: 400 });
  try {
    const db = await getDb();
    const test: any = await db.collection("tests").findOne({ _id: new ObjectId(params.id) }, { projection: { metadata: 1, orgId: 1, graceQIds: 1 } });
    if (!test) return NextResponse.json({ error: "Test not found" }, { status: 404 });
    const inTest = (test.metadata || []).some((m: any) => (m?.qIds || []).map(String).includes(qId));
    if (!inTest) return NextResponse.json({ error: "That question is not in this test" }, { status: 400 });
    const wasOn = (test.graceQIds || []).map(String).includes(qId);
    await db.collection("tests").updateOne(
      { _id: test._id },
      on ? { $addToSet: { graceQIds: qId } } : { $pull: { graceQIds: qId } as any }
    );
    const r = await regradeQuestion(db, qId);
    try {
      if (wasOn === on) throw new Error("no change — nothing to log");
      const qd: any = await db.collection("questions").findOne({ _id: new ObjectId(qId) }, { projection: { type: 1 } });
      await logKeyChange(db, {
        orgId: session.orgId, qId, qType: String(qd?.type || "SCQ"), source: "grace", graceOn: on, oldKey: null, newKey: null,
        by: session.id, byName: `${session.firstName || ""} ${session.lastName || ""}`.trim() || session.memberId || "Staff",
        changed: r.changed, students: r.students, onlyTestId: params.id,
      });
    } catch {
      /* the log must never block grace marks */
    }
    const fresh: any = await db.collection("tests").findOne({ _id: test._id }, { projection: { graceQIds: 1 } });
    return NextResponse.json({ ok: true, graceQIds: fresh?.graceQIds || [], changed: r.changed, students: r.students });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Grace failed" }, { status: 500 });
  }
}
