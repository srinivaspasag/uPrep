import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { fetchTestPayload } from "@/lib/test-payload";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";
import { testWindow, pinGate } from "@/lib/testWindow";

export const dynamic = "force-dynamic";

// Fetches a test's info + questions from the REAL legacy content service
// (getTestInfo / getTestQuestions). Answer keys are intentionally NOT sent to
// the client. userId/orgId come from the signed session cookie, never from
// the caller — this used to trust ?userId=/?orgId= directly, which let
// anyone read another student's alreadyAttempted status (and forwarded an
// arbitrary identity to the legacy service as callingUserId).
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const id = params.id;
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const userId = session.id;
  const orgId = session.orgId;

  try {
    const { test, questions } = await fetchTestPayload(id, orgId, userId);

    let resultVisibility = "VISIBLE";
    let password = "";
    // Legacy allows exactly ONE attempt per test, ever — confirmed in the
    // real backend source (AnalyticsManager.isMultiAttemptAllowed() is
    // hardcoded `return false`). Retaking an already-finished test makes
    // the real startAttempt call throw MULTI_ATTEMPTS_NOT_ALLOWED; legacy's
    // UI never lets a student reach that error because it checks attempt
    // status up front and routes straight to the existing result instead
    // (Tests.java testPageDirect). Surfaced here so the client can do the
    // same, instead of letting a student retake the whole test only to have
    // the submission silently rejected at the very end.
    let alreadyAttempted = false;
    if (ObjectId.isValid(id)) {
      try {
        const db = await getDb();
        const testDoc = await db.collection("tests").findOne({ _id: new ObjectId(id) }, { projection: { resultVisibility: 1, password: 1 } });
        if (testDoc?.resultVisibility) resultVisibility = String(testDoc.resultVisibility).toUpperCase();
        password = String(testDoc?.password || "").trim();
        if (userId) {
          const finished = await db
            .collection("userentityattempts")
            .findOne({ userId, "entity.id": id, "entity.type": "TEST", finished: true });
          alreadyAttempted = !!finished;
        }
      } catch {
        /* fall back to VISIBLE / not-attempted if the direct read fails */
      }
    }

    // Closed window: a student who never started can't open the test any more
    // (it would count in the results). They get the "ended" message and can
    // practise it instead (/api/tests/[id]/practice). Started attempts and
    // staff previews are unaffected.
    if (!alreadyAttempted && userId && !isStaff(session.profile)) {
      try {
        const db = await getDb();
        const w = await testWindow(db, orgId, id, userId);
        if (w.state === "ended") {
          const started = await db.collection("testprogress").findOne({ userId, testId: id }, { projection: { _id: 1 } });
          if (!started)
            return NextResponse.json({
              test: { ...test, resultVisibility },
              questions: [],
              questionCount: questions.length,
              ended: true,
              endedAt: w.endAt,
              alreadyAttempted,
            });
        }
      } catch {
        /* if the window can't be read, don't block the student */
      }
    }

    // Exam PIN: an admin has switched on the hall PIN for this test — nothing
    // loads until the student enters it.
    if (!alreadyAttempted && userId && !isStaff(session.profile)) {
      try {
        const db = await getDb();
        if ((await pinGate(db, orgId, id, userId)) === "needs_pin")
          return NextResponse.json({ test: { ...test, resultVisibility }, questions: [], questionCount: questions.length, pinRequired: true, alreadyAttempted });
      } catch {
        /* if the PIN can't be read, don't block the student */
      }
    }

    // Test password: students can see the test (name, duration, marks)
    // ahead of time, but its questions are only sent once they enter the
    // password the teacher announces at the start. A test they've already
    // started (saved progress) or finished stays open — they unlocked it once.
    if (password && !alreadyAttempted) {
      const given = String(req.headers.get("x-test-password") || "").trim();
      let started = false;
      try {
        started = !!(await (await getDb()).collection("testprogress").findOne({ userId, testId: id }, { projection: { _id: 1 } }));
      } catch {
        /* treat as not started */
      }
      if (!started && given.toLowerCase() !== password.toLowerCase()) {
        return NextResponse.json({
          test: { ...test, resultVisibility },
          questions: [],
          questionCount: questions.length,
          locked: true,
          wrongPassword: !!given,
          alreadyAttempted,
        });
      }
    }

    return NextResponse.json({
      test: { ...test, resultVisibility },
      questions,
      alreadyAttempted,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Failed to load test" },
      { status: e?.legacy ? 400 : 500 }
    );
  }
}
