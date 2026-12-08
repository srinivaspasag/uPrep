import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { isAdminProfile } from "@/lib/roles";
import { canWorkOnPart, PREP, withProgress } from "@/lib/questionPrep";

export const dynamic = "force-dynamic";

// POST { partId, action: "topic" | "submit" | "approve" | "changes", note?, topic?, value? }
//  topic   — the subject faculty (or the admin) marks one topic's questions reviewed (or not)
//  submit  — the part's faculty (or the admin) sends the finished part for review
//  approve — admin only
//  changes — admin only: sends it back to the faculty with a note
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  const b = await req.json().catch(() => ({}));
  if (!ObjectId.isValid(params.id)) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  const orgId = await resolveOrgId(req, b.orgId);
  const db = await getDb();
  const plan: any = await db.collection(PREP).findOne({ _id: new ObjectId(params.id), orgId, recordState: "ACTIVE" });
  const part = plan?.parts?.find((p: any) => p.id === b.partId);
  if (!part) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  if (plan.testId) return NextResponse.json({ error: "The test is already created." }, { status: 400 });
  const action = String(b.action || "");
  const admin = isAdminProfile(session?.profile);
  const note = String(b.note || "").trim().slice(0, 500);
  const now = Date.now();

  let patch: any;
  const needsReview = async () => {
    const [shaped] = await withProgress(db, [plan]);
    const sp = shaped.parts.find((p) => p.id === part.id)!;
    const todo = sp.topics.filter((t) => !t.reviewed).map((t) => t.name);
    return todo.length ? `${part.subject}: ${part.facultyName} must review every topic first. Not reviewed: ${todo.join(", ")}.` : "";
  };
  if (action === "topic") {
    if (!canWorkOnPart(session, part)) return NextResponse.json({ error: `Only ${part.facultyName} or the admin can review ${part.subject}.` }, { status: 403 });
    const tn = String(b.topic || "");
    if (!(part.topics || []).some((t: any) => t.name === tn)) return NextResponse.json({ error: "Unknown topic" }, { status: 400 });
    const [shaped] = await withProgress(db, [plan]);
    const st = shaped.parts.find((p) => p.id === part.id)!.topics.find((t) => t.name === tn)!;
    const value = b.value !== false;
    if (value && st.done < st.target) return NextResponse.json({ error: `${tn}: only ${st.done} of ${st.target} questions are in — add the rest before reviewing.` }, { status: 400 });
    patch = { topicReviewed: { ...(part.topicReviewed || {}), [tn]: value }, ...(value || part.status === "draft" ? {} : { status: "draft" }) };
  } else if (action === "submit") {
    const nr = await needsReview();
    if (nr) return NextResponse.json({ error: nr }, { status: 400 });
    if (!canWorkOnPart(session, part)) return NextResponse.json({ error: `Only ${part.facultyName} or the admin can send ${part.subject} for review.` }, { status: 403 });
    const [shaped] = await withProgress(db, [plan]);
    const sp = shaped.parts.find((p) => p.id === part.id)!;
    if (!sp.complete) return NextResponse.json({ error: `${part.subject}: add all ${part.target} questions first (${sp.done} so far).` }, { status: 400 });
    patch = { status: "submitted", reviewNote: "", reviewedBy: null, reviewedAt: null };
  } else if (action === "approve") {
    if (!admin) return NextResponse.json({ error: "Only institute admins can approve." }, { status: 403 });
    const [shaped] = await withProgress(db, [plan]);
    const sp = shaped.parts.find((p) => p.id === part.id)!;
    if (!sp.complete) return NextResponse.json({ error: `${part.subject}: only ${sp.done} of ${part.target} questions are in — it can't be approved yet.` }, { status: 400 });
    const nr = await needsReview();
    if (nr) return NextResponse.json({ error: nr }, { status: 400 });
    patch = { status: "approved", reviewNote: note, reviewedBy: session!.id, reviewedAt: now };
  } else if (action === "changes") {
    if (!admin) return NextResponse.json({ error: "Only institute admins can send a part back." }, { status: 403 });
    if (!note) return NextResponse.json({ error: "Write what needs to change." }, { status: 400 });
    patch = { status: "changes", reviewNote: note, reviewedBy: session!.id, reviewedAt: now };
  } else return NextResponse.json({ error: "Unknown action" }, { status: 400 });

  const parts = plan.parts.map((p: any) => (p.id === part.id ? { ...p, ...patch } : p));
  await db.collection(PREP).updateOne({ _id: plan._id }, { $set: { parts, lastUpdated: now } });
  return NextResponse.json({ ok: true, status: patch.status || part.status });
}
