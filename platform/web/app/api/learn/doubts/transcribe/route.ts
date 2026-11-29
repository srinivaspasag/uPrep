import { NextRequest, NextResponse } from "next/server";
import { sessionFromReq } from "@/lib/server-session";
import { examLockResponse } from "@/lib/examLock";
import { groqMediaConfigured, transcribe } from "@/lib/groqMedia";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Ask Aira by voice: a short recording (web: webm/ogg, app: m4a) → text the
// student can check before sending. The recording itself is not kept.
export async function POST(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const examLocked = await examLockResponse(session.id);
  if (examLocked) return examLocked;
  if (!groqMediaConfigured()) return NextResponse.json({ error: "Voice isn't set up on this server yet — please type your question." }, { status: 503 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "No recording received — please try again." }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "That recording is too long — please keep it under 2 minutes." }, { status: 400 });
  try {
    const text = await transcribe(file);
    // silence comes back as "." or "…": nothing was said
    if (!/[A-Za-z0-9\u0080-\uFFFF]/.test(text.replace(/[.…,!?\s]/g, ""))) return NextResponse.json({ error: "Couldn't hear anything — please try again a little closer to the mic." }, { status: 422 });
    return NextResponse.json({ text });
  } catch (e: any) {
    console.error("[doubts/transcribe] failed", e?.message || e);
    return NextResponse.json({ error: "Couldn't understand the recording — please try again or type your question." }, { status: 500 });
  }
}
