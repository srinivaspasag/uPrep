import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { addToPart, canWorkOnPart, PREP } from "@/lib/questionPrep";

export const dynamic = "force-dynamic";

// POST { partId, add?: [questionId], remove?: [questionId] } — the part's
// faculty (or the admin) adds questions from the Question Bank or takes
// them out of the plan (the question itself is not deleted).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  const b = await req.json().catch(() => ({}));
  if (!ObjectId.isValid(params.id)) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  const orgId = await resolveOrgId(req, b.orgId);
  const db = await getDb();
  const plan: any = await db.collection(PREP).findOne({ _id: new ObjectId(params.id), orgId, recordState: "ACTIVE" });
  const part = plan?.parts?.find((p: any) => p.id === b.partId);
  if (!part) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  if (!canWorkOnPart(session, part)) return NextResponse.json({ error: `Only ${part.facultyName} or the admin can change ${part.subject}.` }, { status: 403 });

  const add: string[] = (Array.isArray(b.add) ? b.add : []).map(String).filter((id: string) => ObjectId.isValid(id));
  const remove = new Set<string>((Array.isArray(b.remove) ? b.remove : []).map(String));
  if (add.length) {
    // only this institute's own questions
    const oids = add.map((id) => new ObjectId(id));
    const ok = new Set<string>();
    for (const c of ["cmdsquestions", "questions"]) {
      const docs: any[] = await db.collection(c).find({ _id: { $in: oids }, "contentSrc.id": orgId, recordState: "ACTIVE" }).project({ _id: 1 }).toArray();
      docs.forEach((d) => ok.add(String(d._id)));
    }
    await addToPart(db, params.id, part.id, add.filter((id) => ok.has(id)), b.topic ? String(b.topic) : undefined);
  }
  if (remove.size) {
    const fresh: any = await db.collection(PREP).findOne({ _id: plan._id });
    const parts = fresh.parts.map((p: any) => {
      if (p.id !== part.id) return p;
      const rv = { ...(p.topicReviewed || {}) };
      for (const id of Array.from(remove)) if (p.topicOf?.[id]) rv[p.topicOf[id]] = false;
      const topicOf = { ...(p.topicOf || {}) };
      for (const id of Array.from(remove)) delete topicOf[id];
      return { ...p, questionIds: p.questionIds.filter((id: string) => !remove.has(id)), topicOf, topicReviewed: rv, status: "draft" };
    });
    await db.collection(PREP).updateOne({ _id: plan._id }, { $set: { parts, lastUpdated: Date.now() } });
  }
  // { tag: { questionId: topicName | "" } } — put questions under a topic
  if (b.tag && typeof b.tag === "object") {
    const fresh: any = await db.collection(PREP).findOne({ _id: plan._id });
    const parts = fresh.parts.map((p: any) => {
      if (p.id !== part.id) return p;
      const topicOf = { ...(p.topicOf || {}) };
      const rv = { ...(p.topicReviewed || {}) };
      for (const [qid, tn] of Object.entries(b.tag as Record<string, string>)) {
        if (!p.questionIds.includes(qid)) continue;
        if (topicOf[qid]) rv[topicOf[qid]] = false;
        if (tn) rv[String(tn)] = false;
        if (tn && (p.topics || []).some((t: any) => t.name === tn)) topicOf[qid] = String(tn);
        else delete topicOf[qid];
      }
      return { ...p, topicOf, topicReviewed: rv, status: "draft" };
    });
    await db.collection(PREP).updateOne({ _id: plan._id }, { $set: { parts, lastUpdated: Date.now() } });
  }
  return NextResponse.json({ ok: true });
}
