import { upperName } from "@/lib/upperName";
import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent, isAdminProfile } from "@/lib/roles";
import { normalizeCategoryCode } from "@/lib/testCategories";
import { cleanDate, cleanParts, cleanTime, PREP, withProgress } from "@/lib/questionPrep";

export const dynamic = "force-dynamic";

async function load(req: NextRequest, id: string) {
  if (!ObjectId.isValid(id)) return null;
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const db = await getDb();
  const plan: any = await db.collection(PREP).findOne({ _id: new ObjectId(id), orgId, recordState: "ACTIVE" });
  return plan ? { db, plan, orgId } : null;
}

// GET: one plan with each part's questions (short text, type, has key).
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile)) return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  const got = await load(req, params.id);
  if (!got) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  const [plan] = await withProgress(got.db, [got.plan]);
  const ids = plan.parts.flatMap((p) => p.questionIds);
  const info = new Map<string, any>();
  if (ids.length) {
    const oids = ids.map((x) => new ObjectId(x));
    const drafts: any[] = await got.db.collection("cmdsquestions").find({ _id: { $in: oids } }).toArray();
    for (const q of drafts) {
      const a = q.solutionInfo?.answer;
      info.set(String(q._id), {
        text: String(q.questionBody?.newText || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160),
        type: q.type || "SCQ",
        hasKey: q.type === "SUBJECTIVE" || (Array.isArray(a) ? a.length > 0 : !!a),
        published: !!q.published,
      });
    }
    const pub: any[] = await got.db.collection("questions").find({ _id: { $in: oids.filter((o) => !info.has(String(o))) } }).toArray();
    for (const q of pub)
      info.set(String(q._id), {
        text: String(q.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160),
        type: q.type || "SCQ",
        hasKey: !!q.hasAns || q.type === "SUBJECTIVE",
        published: true,
      });
  }
  return NextResponse.json({
    me: session!.id,
    isAdmin: isAdminProfile(session?.profile),
    plan: { ...plan, parts: plan.parts.map((p) => ({ ...p, questions: p.questionIds.map((id) => ({ id, topic: p.topicOf?.[id] || "", ...(info.get(id) || { text: "", type: "", hasKey: false }) })) })) },
  });
}

// PATCH (admin): edit name / category / due date / parts, or record the
// test made from it ({ testId }).
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!isAdminProfile(session?.profile)) return NextResponse.json({ error: "Only institute admins can change the plan." }, { status: 403 });
  const got = await load(req, params.id);
  if (!got) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  const b = await req.json().catch(() => ({}));
  const set: any = { lastUpdated: Date.now() };
  if (b.name !== undefined) {
    if (!String(b.name).trim()) return NextResponse.json({ error: "Test name is required" }, { status: 400 });
    set.name = upperName(b.name);
  }
  if (b.category !== undefined) set.category = normalizeCategoryCode(b.category || "") || null;
  if (b.dueDate !== undefined) set.dueDate = cleanDate(b.dueDate);
  if (b.testDate !== undefined) set.testDate = cleanDate(b.testDate);
  if (b.testTime !== undefined) set.testTime = cleanTime(b.testTime);
  if (b.testId !== undefined) {
    // A test can only come out of a plan once every subject is complete AND approved.
    if (ObjectId.isValid(b.testId)) {
      const [shaped] = await withProgress(got.db, [got.plan]);
      const notOk = shaped.parts.filter((x) => !x.complete || x.status !== "approved").map((x) => x.subject);
      if (notOk.length) return NextResponse.json({ error: `Every subject must be approved first. Not approved: ${notOk.join(", ")}.` }, { status: 400 });
    }
    set.testId = ObjectId.isValid(b.testId) ? b.testId : null;
  }
  if (b.parts !== undefined) {
    const parts = await cleanParts(got.db, got.orgId, b.parts, got.plan.parts);
    if (typeof parts === "string") return NextResponse.json({ error: parts }, { status: 400 });
    set.parts = parts;
  }
  await got.db.collection(PREP).updateOne({ _id: got.plan._id }, { $set: set });
  return NextResponse.json({ ok: true });
}

// DELETE (admin): removes the plan only — its questions stay in the bank.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!isAdminProfile(session?.profile)) return NextResponse.json({ error: "Only institute admins can delete a plan." }, { status: 403 });
  const got = await load(req, params.id);
  if (!got) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  await got.db.collection(PREP).updateOne({ _id: got.plan._id }, { $set: { recordState: "DELETED", lastUpdated: Date.now() } });
  return NextResponse.json({ ok: true });
}
