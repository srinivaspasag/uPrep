import { NextRequest, NextResponse } from "next/server";
import { API } from "@/lib/config";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { ObjectId } from "mongodb";
import { summarize, type ScoreSummary } from "@/lib/testScore";
import { isStaff } from "@/lib/roles";
import { graceAttempt } from "@/lib/regrade";
import { testWindow, pinGate } from "@/lib/testWindow";

export const dynamic = "force-dynamic";

// The attempt/grading pipeline must identify as the learn app: the backend
// skips its program/section library-link validation for "learn-app" and
// "cmds-app" callers. A "web-app" caller would require the test to be linked
// into a program (INVALID_ID otherwise), which standalone CMDS-authored tests
// are not.
const LEARN_APP = "learn-app";

type IncomingAnswer = { qId: string; answerGiven: string[]; timeTaken?: number };

// Collection for offline-attempt metadata only — see OFFLINE_ATTEMPT_META
// below. Purely descriptive; the real attempt record lives in the legacy
// backend's own storage via the startAttempt/recordAttempt/endAttempt calls
// in this route, same as every other submission. Never read by grading.
const OFFLINE_META_COLL = "offlineattemptmeta";

// Submits a test attempt to the REAL backend grading pipeline:
//   startAttempt -> recordAttempt (per question) -> endAttempt
// The backend grades each answer against the stored answer key. We never send
// the correct answers back to the browser — only per-question correctness and
// the aggregate score.
//
// Security fix: userId/orgId used to come straight from the request body,
// so anyone could submit (and have graded) a test attempt AS another
// student. Both now come only from the signed session cookie.
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const entityId = params.id;
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const userId = session.id;
  const orgId = session.orgId;
  const body = await req.json().catch(() => ({}));
  const answers: IncomingAnswer[] = Array.isArray(body.answers) ? body.answers : [];
  // Set by the Android app's offline-test flow when this attempt was taken
  // with no connectivity and is only now being synced — the student's device
  // clock is trusted for timing rather than blocking offline submission
  // outright (see offline-sync plan). Both fields are client epoch millis;
  // absent/non-numeric is treated as "not offline."
  const offline = body.offline === true;
  const deviceStartedAt = typeof body.deviceStartedAt === "number" ? body.deviceStartedAt : null;
  const deviceEndedAt = typeof body.deviceEndedAt === "number" ? body.deviceEndedAt : null;

  const base = () => ({
    callingApp: LEARN_APP,
    callingAppId: LEARN_APP,
    callingUserId: userId,
    userId,
    orgId,
    entityId,
    entityType: "TEST",
  });

  async function post(path: string, extra: Record<string, string>) {
    const form = new URLSearchParams({ ...base(), ...extra });
    const r = await fetch(`${API.content}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    // Backend sometimes returns an HTML error page on 500; guard JSON parse.
    const text = await r.text();
    try {
      return JSON.parse(text);
    } catch {
      return { errorCode: "BACKEND_ERROR", _raw: text.slice(0, 120) };
    }
  }

  try {
    // Window closed: only an attempt that was already under way may still be
    // submitted — a saved in-progress copy, or an offline attempt the device
    // started before the end time. Anything else would be a late attempt that
    // counts in the results.
    if (!isStaff(session.profile)) {
      const db = await getDb();
      const w = await testWindow(db, orgId, entityId, userId);
      if (w.state === "ended") {
        const underWay = await db.collection("testprogress").findOne({ userId, testId: entityId }, { projection: { _id: 1 } });
        const offlineInTime = offline && deviceStartedAt !== null && w.endAt !== null && deviceStartedAt <= w.endAt;
        if (!underWay && !offlineInTime)
          return NextResponse.json(
            { error: "This test has ended, so it can't be submitted now. You can practise it from your Practice Test folder.", ended: true },
            { status: 403 }
          );
      }
    }
    if (!isStaff(session.profile)) {
      const db = await getDb();
      const needs = (await pinGate(db, orgId, entityId, userId, { allowStarted: true })) === "needs_pin";
      const offlineOk = offline && deviceStartedAt !== null;
      if (needs && !offlineOk)
        return NextResponse.json({ error: "Enter the exam PIN to start this test.", pinRequired: true }, { status: 403 });
    }
    const start = await post("/analytics/startAttempt", {});
    const attemptId = start?.result?.info?.id;
    if (!attemptId) {
      return NextResponse.json(
        { error: start?.errorCode || "Could not start attempt" },
        { status: 400 }
      );
    }

    // Record each answer. For a TEST the backend intentionally suppresses the
    // per-question verdict in the recordAttempt response (isJudgeable=false),
    // so we don't rely on it here — the grade is stored server-side and read
    // back from the attempt records after the attempt is ended.
    //
    // Bug found live: this used to be `.catch(() => null)` with the HTTP
    // response never even inspected — a network failure OR a clean 400/500
    // from the backend were both silently swallowed, with no retry and no
    // way for the student (or anyone) to know an answered question never
    // actually got recorded. Confirmed against a real attempt: a student's
    // second answer had zero userquestionattempts row, silently scoring as
    // unanswered. Legacy avoids this failure mode structurally — it saves
    // each answer live, per-question, as the student answers it during the
    // test (Tests.java submitTestAnswer(), awaited synchronously so the
    // client gets a real confirmation) — not batched into one shot at final
    // submit. Matching that live-save architecture is a bigger rebuild; this
    // is the proportionate fix for the batch-at-submit design that exists
    // today: retry each save, and if it still fails, say so instead of
    // going quiet.
    const failedQIds: string[] = [];
    for (const a of answers) {
      const usp = new URLSearchParams({
        ...base(),
        attemptId,
        qId: a.qId,
        timeTaken: String(a.timeTaken ?? 0),
      });
      // answerGiven is a repeated form field; append each option string.
      for (const val of a.answerGiven || []) usp.append("answerGiven", val);

      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const r = await fetch(`${API.content}/analytics/recordAttempt`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: usp,
          });
          if (r.ok) {
            const text = await r.text();
            try {
              const parsed = JSON.parse(text);
              ok = !parsed?.errorCode;
            } catch {
              ok = false; // non-JSON body on a 200 is the backend's own HTML-error-page case
            }
          }
        } catch {
          // network-level failure — fall through to retry
        }
        if (!ok && attempt < 2) await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
      }
      // Only a question the student actually answered is worth flagging —
      // an empty answerGiven (skipped/marked-for-review-only) legitimately
      // has nothing to record, so a "failure" there isn't real data loss.
      if (!ok && (a.answerGiven || []).length > 0) failedQIds.push(a.qId);
    }

    await post("/analytics/endAttempt", { attemptId });

    // Questions the admin gave grace marks on count as correct for this attempt.
    try {
      const db = await getDb();
      const t = ObjectId.isValid(entityId) ? await db.collection("tests").findOne({ _id: new ObjectId(entityId) }, { projection: { graceQIds: 1 } }) : null;
      if (t) await graceAttempt(db, String(attemptId), t);
    } catch {
      /* non-fatal: the admin can press Grace again to re-apply */
    }

    // The attempt is finished: drop the saved pause state here rather than
    // relying on the browser to do it, so Aira (lib/examLock) reopens.
    try {
      const db = await getDb();
      await db.collection("testprogress").deleteOne({ userId, testId: entityId });
    } catch {
      // Non-fatal — examLock also ignores progress for a finished attempt.
    }

    // Record that this attempt was taken offline, if so — write-only, best
    // effort, never allowed to affect grading or the response below.
    if (offline) {
      try {
        const db = await getDb();
        await db.collection(OFFLINE_META_COLL).insertOne({
          attemptId,
          userId,
          orgId,
          entityId,
          offline: true,
          deviceStartedAt,
          deviceEndedAt,
          serverReceivedAt: Date.now(),
        } as any);
      } catch {
        // Non-fatal — the real attempt is already recorded by endAttempt above.
      }
    }

    // Read the stored, backend-computed verdicts for this attempt. This avoids
    // the legacy results HTTP endpoint (which has a Play 2.1 accessor issue on
    // the orgId field) while still surfacing the real, server-side grade.
    let correct = 0;
    let judgeable = 0;
    let ungraded = 0;
    const perQuestion: { qId: string; result: string }[] = [];
    let summary: ScoreSummary | null = null;
    try {
      const db = await getDb();
      const attempts = await db
        .collection("userquestionattempts")
        .find({ attemptId })
        .toArray();
      // Marks (+4/-1 etc.) aren't stored by the grader — see lib/testScore.
      const testDoc = ObjectId.isValid(entityId)
        ? await db.collection("tests").findOne({ _id: new ObjectId(entityId) }, { projection: { metadata: 1 } })
        : null;
      if (testDoc) summary = summarize(testDoc, attempts);
      const byQ = new Map<string, any>();
      for (const at of attempts) byQ.set(String(at.qId), at);

      for (const a of answers) {
        const at = byQ.get(String(a.qId));
        if (!at) {
          ungraded++;
          perQuestion.push({ qId: a.qId, result: "UNGRADED" });
          continue;
        }
        if (at.isJudgeable) {
          judgeable++;
          const verdict = String(at.isCorrect || "").toUpperCase();
          const isCorrect = verdict === "CORRECT";
          if (isCorrect) correct++;
          perQuestion.push({
            qId: a.qId,
            result: verdict === "PARTIAL" ? "PARTIAL" : isCorrect ? "CORRECT" : "INCORRECT",
          });
        } else {
          perQuestion.push({ qId: a.qId, result: "PENDING_REVIEW" });
        }
      }
    } catch {
      // If the read fails, fall back to reporting the attempt as recorded.
      for (const a of answers) perQuestion.push({ qId: a.qId, result: "PENDING_REVIEW" });
    }

    return NextResponse.json({
      graded: judgeable > 0,
      attemptId,
      total: answers.length,
      answered: answers.length,
      judgeable,
      correct,
      ungraded,
      perQuestion,
      failedQIds,
      summary,
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Failed to submit attempt" },
      { status: 500 }
    );
  }
}
