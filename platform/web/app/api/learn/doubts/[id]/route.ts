import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { DEFAULT_ORG_ID } from "@/lib/config";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { examLockResponse } from "@/lib/examLock";
import { airaThinking, answerWithin, needsAiReply } from "@/lib/aiTutor";
import { latexToText } from "@/lib/latexToText";

export const dynamic = "force-dynamic";

function toId(id: string): ObjectId | string {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

// Content already on the platform tagged to the same chapter(s) as the
// doubt — shown as "matching solutions" alongside Aira's answer, the same
// way a student would find it browsing the Digital Library, just surfaced
// proactively instead of requiring a separate search.
async function relatedContentFor(db: any, orgId: string, boardIds: string[]) {
  if (!boardIds.length) return [];
  const filter = { boardIds: { $in: boardIds }, "contentSrc.id": orgId, recordState: "ACTIVE" };
  const [videos, books, documents] = await Promise.all([
    db.collection("videos").find(filter).sort({ lastUpdated: -1 }).limit(4).toArray(),
    db.collection("books").find(filter).sort({ lastUpdated: -1 }).limit(2).toArray(),
    db.collection("documents").find(filter).sort({ lastUpdated: -1 }).limit(2).toArray(),
  ]);
  const items = [
    ...(videos as any[]).map((v) => ({
      id: String(v._id),
      type: "VIDEO" as const,
      name: v.name || "(untitled video)",
      url: v.url || null,
      embedUrl: v.embedUrl || null,
      provider: v.provider || null,
    })),
    ...(books as any[]).map((b) => ({
      id: String(b._id),
      type: "BOOK" as const,
      name: b.name || "(untitled book)",
      url: b.url || null,
      embedUrl: null,
      provider: null,
    })),
    ...(documents as any[]).map((d) => ({
      id: String(d._id),
      type: "DOCUMENT" as const,
      name: d.name || "(untitled document)",
      url: d.url || null,
      embedUrl: null,
      provider: null,
    })),
  ];
  return items.slice(0, 6);
}

// GET one doubt + its answers (from `comments`). Also bumps the view count.
// Doubts are private (see app/api/learn/doubts/route.ts) — only the asker
// or staff can read one, not just anyone who has/guesses the id.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const id = params.id;
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  // Closed while the student has a test in progress (lib/examLock).
  const examLocked = await examLockResponse(session.id);
  if (examLocked) return examLocked;
  try {
    const db = await getDb();
    const doc: any = await db.collection("discussions").findOne({ _id: toId(id) as any });
    if (!doc) return NextResponse.json({ error: "Doubt not found" }, { status: 404 });
    if (doc.userId !== session.id && !isStaff(session.profile)) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403 });
    }

    await db
      .collection("discussions")
      .updateOne({ _id: toId(id) as any }, { $inc: { views: 1 } });

    // Every reply in order. Aira's not-sure answers (status pending_review)
    // are shown too, with a warning, while a teacher checks them.
    const answers: any[] = await db
      .collection("comments")
      .find({ entityId: id, entityType: "DISCUSSION", recordState: "ACTIVE" })
      .sort({ timeCreated: 1 })
      .limit(200)
      .toArray();
    // thinking: Aira is answering now; failed: Aira owes a reply but its
    // last try failed (or never ran) — the page offers "Try again".
    const owes = needsAiReply(doc, answers);
    const st = doc.aiState || {};
    const aiStatus = !owes
      ? "idle"
      : airaThinking(id) || (st.state === "thinking" && Date.now() - (st.since || 0) < 3 * 60000)
      ? "thinking"
      : "failed";

    const boardIds: string[] = Array.isArray(doc.boardIds) ? doc.boardIds.filter(Boolean) : [];
    const orgId = doc.contentSrc?.id || DEFAULT_ORG_ID;
    const relatedContent = await relatedContentFor(db, orgId, boardIds);

    // The Android app shows answers as plain text (no formula drawing), so it gets the
    // formulas already turned into readable symbols: \frac{1+\sqrt{5}}{2} -> (1+√5)/2.
    // The website draws formulas itself and gets the text as written.
    // App versions that draw formulas themselves say so with X-UPrep-Math: latex and get the original text.
    const forApp = /okhttp/i.test(req.headers.get("user-agent") || "") && req.headers.get("x-uprep-math") !== "latex";
    const txt = (t: string) => (forApp ? latexToText(t) : t);

    return NextResponse.json({
      relatedContent,
      aiPending: false, // older app versions: not-sure answers are no longer hidden
      aiStatus,
      doubt: {
        id: String(doc._id),
        name: doc.name || "(untitled doubt)",
        content: txt(doc.content || ""),
        userId: doc.userId || null,
        userName: doc.userName || "Student",
        subject: doc.subject || null,
        upVotes: doc.upVotes ?? 0,
        views: (doc.views ?? 0) + 1,
        state: doc.state || "UNASSIGNED",
        timeCreated: doc.timeCreated ?? 0,
      },
      answers: (answers as any[]).map((a) => ({
        id: String(a._id),
        content: txt(a.content || ""),
        userId: a.userId || null,
        userName: a.userName || "Member",
        timeCreated: a.timeCreated ?? 0,
        isAi: a.userId === "ai-tutor",
        isMine: a.userId === session.id,
        steps: forApp && Array.isArray(a.aiMeta?.steps) ? a.aiMeta.steps.map((st: any) => ({ ...st, title: txt(String(st?.title || "")), body: txt(String(st?.body || "")) })) : a.aiMeta?.steps || null,
        offTopic: !!a.aiMeta?.offTopic,
        pictures: [], // bank pictures switched off
        lowConfidence: a.userId === "ai-tutor" && a.aiMeta?.confidence !== "high",
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load doubt" }, { status: 500 });
  }
}

type AnswerBody = { content?: string };

// POST an answer to this doubt.
// Security fix: userId/userName used to come straight from the request
// body, so anyone could post an answer that displays as authored by
// another user. Author identity now comes only from the session.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const id = params.id;
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  // Closed while the student has a test in progress (lib/examLock).
  const examLocked = await examLockResponse(session.id);
  if (examLocked) return examLocked;
  const userName = [session.firstName, session.lastName].filter(Boolean).join(" ") || "Member";
  const b = (await req.json().catch(() => ({}))) as AnswerBody;
  const content = (b.content || "").trim();
  if (!content) return NextResponse.json({ error: "Answer cannot be empty" }, { status: 400 });

  try {
    const db = await getDb();
    const doubt: any = await db.collection("discussions").findOne({ _id: toId(id) as any });
    if (!doubt) return NextResponse.json({ error: "Doubt not found" }, { status: 404 });
    if (doubt.userId !== session.id && !isStaff(session.profile)) {
      return NextResponse.json({ error: "Not authorized" }, { status: 403 });
    }

    const now = Date.now();
    const _id = new ObjectId();
    await db.collection("comments").insertOne({
      _id,
      entityId: id,
      entityType: "DISCUSSION",
      content,
      userId: session.id,
      userName,
      recordState: "ACTIVE",
      timeCreated: now,
      lastUpdated: now,
    });
    const isAsker = doubt.userId === session.id;
    await db.collection("discussions").updateOne(
      { _id: toId(id) as any },
      { $inc: { comments: 1 }, $set: { lastUpdated: now, ...(isAsker ? {} : { state: "ANSWERED" }) } }
    );
    // The student's own message is a follow-up question: Aira replies,
    // keeping the whole conversation in mind (waits up to 8 s, else the
    // reply appears on the page when ready).
    const aira = isAsker ? await answerWithin(db, id, "detailed", 8000) : undefined;

    return NextResponse.json({
      id: _id.toHexString(),
      content,
      userName,
      timeCreated: now,
      isMine: true,
      aira,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to post answer" }, { status: 500 });
  }
}
