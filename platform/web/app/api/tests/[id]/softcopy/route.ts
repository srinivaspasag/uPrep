import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { testWindow } from "@/lib/testWindow";
import { loadPaper } from "@/lib/testPaper";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Soft copy of a test whose window has closed and that the student never took
// (an absent student): every question with its correct answer and solution,
// to READ for practice. Nothing can be answered or submitted here, so it can
// never reach marks, ranks or the scoreboard.
//
// Answers are only sent once the window is over and only to a student who has
// not taken the test, so a live test can never be read ahead through this.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const db = await getDb();
  if (!isStaff(session.profile)) {
    const done = await db
      .collection("userentityattempts")
      .findOne({ userId: session.id, "entity.id": params.id, "entity.type": "TEST", finished: true }, { projection: { _id: 1 } });
    if (done) return NextResponse.json({ error: "You already took this test — see your result and Your Answers tab." }, { status: 409 });
    const w = await testWindow(db, session.orgId, params.id, session.id);
    if (w.state !== "ended")
      return NextResponse.json({ error: "The soft copy opens once the test window has closed." }, { status: 403 });
  }
  const paper = await loadPaper(db, params.id);
  if (!paper) return NextResponse.json({ error: "Test not found" }, { status: 404 });
  return NextResponse.json({
    test: { name: paper.test.name, totalQuestions: paper.test.totalQuestions },
    sections: paper.sections.map((s) => ({
      name: s.name,
      questions: s.questions.map((q) => ({
        n: q.n, id: q.id, type: q.type, paragraph: q.paragraph, content: q.content,
        options: q.options, answer: q.answer, solution: q.solution,
      })),
    })),
  });
}
