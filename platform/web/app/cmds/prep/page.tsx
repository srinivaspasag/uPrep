"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";
import PrepPlanForm, { type PlanInput, type Staff } from "@/components/PrepPlanForm";

// Question Preparation: every planned test, each faculty's part — target,
// done, pending — so the admin sees who still owes questions before a test.
type Part = { id: string; subject: string; facultyId: string; facultyName: string; target: number; done: number; pending: number; complete: boolean };
type Plan = { id: string; name: string; category: string; dueDate: string; testId: string; parts: Part[]; target: number; done: number; pending: number; ready: boolean };

const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const fmtDate = (d: string) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "—");

export default function QuestionPrepPage() {
  const [data, setData] = useState<{ me: string; isAdmin: boolean; plans: Plan[]; staff: Staff[] } | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [mine, setMine] = useState<boolean | null>(null);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(() => {
    fetch("/api/cmds/prep")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setData(d);
        setMine((m) => (m === null ? !d.isAdmin : m));
      })
      .catch((e) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    return data.plans
      .filter((p) => showDone || !p.testId)
      .flatMap((p) => p.parts.map((x) => ({ plan: p, part: x })))
      .filter((r) => !mine || r.part.facultyId === data.me);
  }, [data, mine, showDone]);

  // per-faculty totals across the open plans
  const byFaculty = useMemo(() => {
    const m = new Map<string, { name: string; target: number; done: number; tests: number }>();
    for (const { part } of rows) {
      const f = m.get(part.facultyId) || { name: part.facultyName, target: 0, done: 0, tests: 0 };
      f.target += part.target;
      f.done += Math.min(part.done, part.target);
      f.tests += 1;
      m.set(part.facultyId, f);
    }
    return Array.from(m.values()).sort((a, b) => b.target - b.done - (a.target - a.done));
  }, [rows]);

  async function create(p: PlanInput) {
    const r = await fetch("/api/cmds/prep", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return d.error || "Couldn't save the plan";
    setCreating(false);
    load();
  }

  return (
    <CmdsShell>
      <div className="mx-auto max-w-[1200px] px-6 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-light text-slate-700">Question Preparation</h1>
            <p className="text-sm text-slate-500">How many questions each faculty has added for every planned test — done and pending.</p>
          </div>
          <div className="flex items-center gap-2">
            {data && (
              <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
                <button onClick={() => setMine(true)} className={`rounded-md px-3 py-1 ${mine ? "bg-white shadow" : "text-slate-500"}`}>
                  My work
                </button>
                <button onClick={() => setMine(false)} className={`rounded-md px-3 py-1 ${!mine ? "bg-white shadow" : "text-slate-500"}`}>
                  All faculty
                </button>
              </div>
            )}
            {data?.isAdmin && !creating && (
              <button onClick={() => setCreating(true)} className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white">
                + Plan a test
              </button>
            )}
          </div>
        </div>

        {err && <p className="mt-4 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        {creating && data && (
          <div className="mt-4">
            <PrepPlanForm staff={data.staff} submitLabel="Save plan" onSubmit={create} onCancel={() => setCreating(false)} />
          </div>
        )}
        {!data && !err && <p className="mt-8 text-slate-400">Loading…</p>}

        {data && byFaculty.length > 0 && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="faculty-cards">
            {byFaculty.map((f) => (
              <div key={f.name} className="rounded-xl bg-white p-4 ring-1 ring-black/5">
                <div className="font-medium text-slate-700">{f.name}</div>
                <div className="mt-1 text-sm text-slate-500">
                  {f.done} of {f.target} done · <span className={f.target - f.done ? "font-medium text-amber-700" : "text-green-700"}>{f.target - f.done} pending</span>
                </div>
                <div className="mt-2 h-1.5 rounded bg-slate-100">
                  <div className="h-1.5 rounded bg-green-500" style={{ width: `${f.target ? (100 * f.done) / f.target : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}

        {data && (
          <div className="mt-5 overflow-x-auto rounded-xl bg-white ring-1 ring-black/5">
            <table className="w-full text-sm" data-testid="prep-table">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Test</th>
                  <th className="px-4 py-2 font-medium">Needed by</th>
                  <th className="px-4 py-2 font-medium">Faculty</th>
                  <th className="px-4 py-2 font-medium">Subject</th>
                  <th className="px-4 py-2 text-right font-medium">Target</th>
                  <th className="px-4 py-2 text-right font-medium">Done</th>
                  <th className="px-4 py-2 text-right font-medium">Pending</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      {mine ? "Nothing assigned to you right now." : data.isAdmin ? "No tests planned yet — click “+ Plan a test”." : "No tests planned yet."}
                    </td>
                  </tr>
                )}
                {rows.map(({ plan, part }, i) => {
                  const first = i === 0 || rows[i - 1].plan.id !== plan.id;
                  const late = !part.complete && plan.dueDate && plan.dueDate < today();
                  return (
                    <tr key={plan.id + part.id} className={first ? "border-t border-slate-200" : ""}>
                      <td className="px-4 py-2 align-top">
                        {first && (
                          <>
                            <Link href={`/cmds/prep/${plan.id}`} className="font-medium text-blue-700 hover:underline">
                              {plan.name}
                            </Link>
                            <div className="mt-0.5 text-xs">
                              {plan.testId ? (
                                <span className="text-slate-500">Test created</span>
                              ) : plan.ready ? (
                                <span className="rounded bg-green-100 px-1.5 py-0.5 font-medium text-green-800">✅ Ready</span>
                              ) : (
                                <span className="text-slate-500">
                                  {plan.done}/{plan.target} questions
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </td>
                      <td className={`px-4 py-2 align-top ${late ? "font-medium text-red-600" : "text-slate-600"}`}>{first || late ? fmtDate(plan.dueDate) : ""}</td>
                      <td className="px-4 py-2">{part.facultyName}{part.facultyId === data.me ? " (you)" : ""}</td>
                      <td className="px-4 py-2">{part.subject}</td>
                      <td className="px-4 py-2 text-right">{part.target}</td>
                      <td className="px-4 py-2 text-right">{part.done}</td>
                      <td className={`px-4 py-2 text-right ${part.pending ? "font-medium text-amber-700" : "text-slate-400"}`}>{part.pending}</td>
                      <td className="px-4 py-2">
                        {part.complete ? (
                          <span className="text-green-700">✅ Done</span>
                        ) : late ? (
                          <span className="text-red-600">⚠ Overdue</span>
                        ) : part.done ? (
                          <span className="text-amber-700">⏳ In progress</span>
                        ) : (
                          <span className="text-slate-500">Not started</span>
                        )}
                        {part.facultyId === data.me && !plan.testId && (
                          <Link href={`/cmds/prep/${plan.id}`} className="ml-2 text-xs text-blue-600 hover:underline">
                            Add questions →
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {data && data.plans.some((p) => p.testId) && (
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-500">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Also show plans whose test is already created
          </label>
        )}
      </div>
    </CmdsShell>
  );
}
