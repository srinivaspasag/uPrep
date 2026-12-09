"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// "Test completed" — kept out of sight in the ⋯ menu (top right of Edit Test) so
// it can't be clicked by accident. One click does two things together, so neither
// can be forgotten:
//   1. the test stops for everyone who has not started it, and the result opens
//      for students immediately (Result visibility → Show immediately);
//   2. it becomes a practice test for the absent students: "Practice-<name>", in
//      their Practice Test folder. Practice scores never reach the scoreboard,
//      averages or reports.
export type CloseSt = { scheduled: boolean; closedByAdmin: boolean; closedAt: number | null; hasEndTime: boolean; endedBySchedule: boolean; lastEnd: number | null; open: boolean };
const when = (t: number) => new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export function useCloseState(testId: string, onVisibility?: (v: string) => void) {
  const [st, setSt] = useState<CloseSt | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState(false);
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
    setBusy(true);
    const r = await fetch(`/api/cmds/tests/${testId}/close`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return alert(d.error || "Couldn't change the test");
    setSt(d);
    if (d.resultVisibility && onVisibility) onVisibility(d.resultVisibility);
  }
  return { st, allowed, busy, act };
}
type Ctl = ReturnType<typeof useCloseState>;

// The ⋯ button and its menu.
export function CloseMenu({ ctl, testName }: { ctl: Ctl; testName?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const { st, allowed, busy, act } = ctl;
  if (!allowed || !st) return null;
  const closed = st.closedByAdmin || st.endedBySchedule;
  const pname = `Practice-${testName || "this test"}`;
  async function complete() {
    setOpen(false);
    if (
      !confirm(
        `Mark this test as completed?\n\nThis does 2 things together:\n  1. Stops the test for students who haven't started it, and shows the result to students immediately.\n  2. Moves it to the Practice Test folder as "${pname}" for the students who were absent. Their practice scores don't count in the scoreboard, averages or reports.\n\nStudents who are writing it right now can still submit.`
      )
    )
      return;
    act("close");
  }
  return (
    <div className="relative" ref={box}>
      <button onClick={() => setOpen((o) => !o)} aria-label="More actions" title="More actions" className="rounded-md border border-slate-300 px-2.5 py-1.5 text-slate-600 hover:bg-slate-100" data-testid="more-menu">
        ⋯
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-64 rounded-lg bg-white py-1 text-sm shadow-lg ring-1 ring-black/10" data-testid="more-items">
          {!closed ? (
            <button disabled={busy} onClick={complete} className="block w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-50" data-testid="close-test">
              ✅ Test completed…
            </button>
          ) : st.closedByAdmin ? (
            <button
              disabled={busy}
              onClick={() => {
                setOpen(false);
                if (confirm("Reopen this test? Students who haven't taken it can start it again, and the result visibility goes back to what it was.")) act("reopen");
              }}
              className="block w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              data-testid="reopen-test"
            >
              ↩ Undo test completed
            </button>
          ) : (
            <span className="block px-4 py-2 text-slate-400">Test already ended by its schedule</span>
          )}
        </div>
      )}
    </div>
  );
}

// A quiet note under the title once the test is completed.
export function CloseBanner({ ctl, testName }: { ctl: Ctl; testName?: string }) {
  const { st } = ctl;
  if (!st) return null;
  const closed = st.closedByAdmin || st.endedBySchedule;
  if (!closed) return null;
  return (
    <p className="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 ring-1 ring-green-200" data-testid="closed-note">
      ✅ Test completed{st.closedAt ? ` (${when(st.closedAt)})` : st.lastEnd ? ` (ended ${when(st.lastEnd)})` : ""}. Results are shown to students. Absent students find <b>Practice-{testName || "this test"}</b> in their <b>Practice Test</b> folder.
    </p>
  );
}

export default CloseMenu;
