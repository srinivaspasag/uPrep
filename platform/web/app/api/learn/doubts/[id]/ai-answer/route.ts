import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { aiTutorConfigured, answerWithin } from "@/lib/aiTutor";
import { isStaff } from "@/lib/roles";
import { examLockResponse } from "@/lib/examLock";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function toId(id: string): ObjectId | string {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

// Aira now answers automatically when a doubt is posted (see
// POST /api/learn/doubts). This endpoint is kept for a manual re-ask —
// ensureAiAnswer() is idempotent, so calling it here just returns whatever
// already exists unless there's genuinely no answer yet.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!aiTutorConfigured()) {
    return NextResponse.json({ error: "AI answers aren't configured on this server" }, { status: 501 });
  }
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  // Closed while the student has a test in progress (lib/examLock).
  const examLocked = await examLockResponse(session.id);
  if (examLocked) return examLocked;

  const id = params.id;
  try {
    const db = await getDb();
    const doubt: any = await db.collection("discussions").findOne({ _id: toId(id) as any });
    if (!doubt) return NextResponse.json({ error: "Doubt not found" }, { status: 404 });
    if (doubt.userId !== session.id && !isStaff(session.profile)) return NextResponse.json({ error: "Not authorized" }, { status: 403 });

    const r = await answerWithin(db, id, "guided", 8000);
    if (r === "thinking")
      return NextResponse.json({ thinking: true, error: "Aira is still working on it — it will appear here in a few seconds." }, { status: 409 });

    const answer: any = await db
      .collection("comments")
      .find({ entityId: id, entityType: "DISCUSSION", userId: "ai-tutor", recordState: "ACTIVE" })
      .sort({ timeCreated: -1 })
      .limit(1)
      .next();
    if (!answer || r === "failed") return NextResponse.json({ error: "Aira couldn't answer this one right now — please try again in a minute." }, { status: 500 });

    return NextResponse.json({
      id: String(answer._id),
      content: answer.content,
      steps: answer.aiMeta?.steps || null,
      userName: "Aira",
      timeCreated: answer.timeCreated,
      confidence: answer.aiMeta?.confidence || null,
      lowConfidence: answer.aiMeta?.confidence !== "high",
      pending: false,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to generate an AI answer" }, { status: 500 });
  }
}
