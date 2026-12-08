"use client";

import { useCallback, useEffect, useState } from "react";

// "Test completed": the day's test is over. The admin clicks it once; the real
// test closes for everyone who has not started it, and it becomes a practice
// test for those students ("Practice-<name>" in their Practice Test folder).
// Their practice scores are kept apart: never in the scoreboard, averages or
// reports. Also warns when a test has no schedule / end time, because then
// nothing ever closes it by itself.
type St = { scheduled: boolean; closedByAdmin: boolean; closedAt: number | null; hasEndTime: boolean; endedBySchedule: boolean; lastEnd: number | null; open: boolean };
const when = (t: number) => new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function ClosePanel({ testId, testName }: { testId: string; testName?: string }) {
  const [st, setSt] = useState<St | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState(false);
  const pname = `Practice-${testName || "this test"}`;

  const load = useCallback(async () => {
    const r = await fetch(`/api/cmds/tests/${testId}/close`);
    if (r.status === 403) return setAllowed(false);
    const d = await r.json().catch(() => null);
    if (d && !d.error) setSt(d);
  }, [testId]);
  useEffect(() => {
    load();
  }, [load]);

  async function act(action: "close" | "reopen") {
    if (action === "close" && !confirm(`Mark this test as completed?\n\nStudents who did not take it will no longer see "Start test". It becomes a practice test for them: "${pname}", in their Practice Test folder. Their practice scores are NOT counted in the scoreboard, averages or reports.\n\nStudents writing it right now can still finish and submit.`)) return;
    setBusy(true);
    const r = await fetch(`/api/cmds/tests/${testId}/close`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return alert(d.error || "Couldn't change the test");
    setSt(d);
  }

  if (!allowed || !st) return null;
  const closed = st.closedByAdmin || st.endedBySchedule;
  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-black/5" data-testid="close-panel">
      <label className="block text-sm font-medium text-slate-700">Test completed</label>
      {closed ? (
        <>
          <p className="mt-1 text-xs text-slate-500" data-testid="closed-note">
            ✅ This test is completed{st.closedAt ? ` (${when(st.closedAt)})` : st.lastEnd ? ` (ended ${when(st.lastEnd)})` : ""}. Students who were absent can&apos;t take it for marks. They find it as <b>{pname}</b> in their
            <b> Practice Test</b> folder and can practise it — their practice scores stay out of the scoreboard, averages and reports.
          </p>
          {st.closedByAdmin && (
            <button disabled={busy} onClick={() => act("reopen")} className="mt-3 rounded border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              Undo — reopen the test
            </button>
          )}
        </>
      ) : (
        <>
          {!st.scheduled && (
            <p className="mt-1 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800" data-testid="no-schedule-warning">
              ⚠ This test has <b>no schedule or end time</b>, so nothing will ever close it by itself. Click <b>Test completed</b> when the day&apos;s test is over, or set an end time under Tools → Schedule a Test.
            </p>
          )}
          {st.scheduled && !st.hasEndTime && (
            <p className="mt-1 rounded bg-amber-50 px-3 py-2 text-xs text-amber-800">⚠ The schedule has no end time, so it stays open until you click Test completed.</p>
          )}
          <p className="mt-2 text-xs text-slate-500">
            When the day&apos;s test is over, click <b>Test completed</b>. It then becomes <b>{pname}</b> for the students who were absent, in their Practice Test folder. Their practice scores don&apos;t count in the scoreboard, averages or reports. Students writing it right now can still submit.
          </p>
          <button disabled={busy} onClick={() => act("close")} className="mt-3 rounded bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50" data-testid="close-test">
            {busy ? "Saving…" : "✅ Test completed"}
          </button>
        </>
      )}
    </div>
  );
}
