"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";
import PrepPlanForm, { type PlanInput, type Staff } from "@/components/PrepPlanForm";

// Question Preparation: every planned test, each faculty's part — target,
// done, pending — so the admin sees who still owes questions before a test.
type Part = { id: string; subject: string; facultyId: string; facultyName: string; target: number; done: number; pending: number; complete: boolean; status: "draft" | "submitted" | "approved" | "changes" };
type Plan = { id: string; name: string; category: string; dueDate: string; testDate: string; testTime: string; testId: string; parts: Part[]; target: number; done: number; pending: number; ready: boolean };

const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const fmtDate = (d: string) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "—");

// A faculty member as a round badge with their initials, like the institute's test list:
// a red number = questions still pending, a green tick = all their questions are in.
const AVATAR_COLORS = ["bg-indigo-500", "bg-fuchsia-500", "bg-sky-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-violet-500"];
function initials(name: string) {
  const w = name.replace(/\b(Dr|Prof|Mr|Ms|Mrs)\.?\s/gi, "").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || "?") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
}
function Avatar({ name, pending, title }: { name: string; pending: number; title: string }) {
  const color = AVATAR_COLORS[Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span className="relative inline-flex" title={title} data-testid="faculty-avatar">
      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-semibold text-white ${color}`}>{initials(name)}</span>
      {pending > 0 ? (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">{pending}</span>
      ) : (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-green-500 text-[9px] font-bold text-white ring-2 ring-white">✓</span>
      )}
    </span>
  );
}

export default function QuestionPrepPage() {
  const [data, setData] = useState<{ me: string; isAdmin: boolean; plans: Plan[]; staff: Staff[] } | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);
  const [mine, setMine] = useState<boolean | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [view, setView] = useState<"list" | "month">("month");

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
              <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm" data-testid="view-toggle">
                <button onClick={() => setView("month")} className={`rounded-md px-3 py-1 ${view === "month" ? "bg-white shadow" : "text-slate-500"}`}>
                  📅 Month
                </button>
                <button onClick={() => setView("list")} className={`rounded-md px-3 py-1 ${view === "list" ? "bg-white shadow" : "text-slate-500"}`}>
                  List
                </button>
              </div>
            )}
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

        {data && view === "month" && <MonthCalendar plans={data.plans.filter((p) => showDone || !p.testId)} />}

        {data && view === "list" && byFaculty.length > 0 && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="faculty-cards">
            {byFaculty.map((f) => (
              <div key={f.name} className="rounded-xl bg-white p-4 ring-1 ring-black/5">
                <div className="flex items-center gap-2 font-medium text-slate-700">
                  <Avatar name={f.name} pending={f.target - f.done} title={`${f.name}: ${f.target - f.done} pending`} />
                  {f.name}
                </div>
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

        {data && view === "list" && (
          <div className="mt-5 overflow-x-auto rounded-xl bg-white ring-1 ring-black/5">
            <table className="w-full text-sm" data-testid="prep-table">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 font-medium">Test</th>
                  <th className="px-4 py-2 font-medium">Test on</th>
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
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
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
                            <div className="mt-1.5 flex items-center gap-2" data-testid="plan-avatars">
                              {plan.parts.map((x) => (
                                <Avatar key={x.id} name={x.facultyName} pending={x.pending} title={`${x.facultyName} · ${x.subject} · ${x.pending ? x.pending + " pending" : "all done"}`} />
                              ))}
                            </div>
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
                      <td className="px-4 py-2 align-top text-slate-600">{first ? (plan.testDate ? `${fmtDate(plan.testDate)}${plan.testTime ? " " + plan.testTime : ""}` : <span className="text-slate-300">not set</span>) : ""}</td>
                      <td className={`px-4 py-2 align-top ${late ? "font-medium text-red-600" : "text-slate-600"}`}>{first || late ? fmtDate(plan.dueDate) : ""}</td>
                      <td className="px-4 py-2"><span className="flex items-center gap-2"><Avatar name={part.facultyName} pending={part.pending} title={`${part.facultyName} · ${part.pending ? part.pending + " pending" : "all done"}`} />{part.facultyName}{part.facultyId === data.me ? " (you)" : ""}</span></td>
                      <td className="px-4 py-2">{part.subject}</td>
                      <td className="px-4 py-2 text-right">{part.target}</td>
                      <td className="px-4 py-2 text-right">{part.done}</td>
                      <td className={`px-4 py-2 text-right ${part.pending ? "font-medium text-amber-700" : "text-slate-400"}`}>{part.pending}</td>
                      <td className="px-4 py-2">
                        {part.status === "approved" ? (
                          <span className="text-green-700">✅ Approved</span>
                        ) : part.status === "submitted" ? (
                          <span className="text-blue-700">🔎 In review</span>
                        ) : part.status === "changes" ? (
                          <span className="text-red-600">↩ Sent back</span>
                        ) : part.complete ? (
                          <span className="text-green-700">Done · not sent for review</span>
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

// A month at a glance: every planned test on its test date, coloured by how
// ready it is. Plans without a test date are listed under the grid.
function MonthCalendar({ plans }: { plans: Plan[] }) {
  const [cursor, setCursor] = useState(() => {
    const t = today();
    return { y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) - 1 };
  });
  const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
  const days = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // Monday first
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const key = (d: number) => `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const byDay = new Map<string, Plan[]>();
  for (const p of plans) if (p.testDate) byDay.set(p.testDate, [...(byDay.get(p.testDate) || []), p]);
  const undated = plans.filter((p) => !p.testDate);
  const t0 = today();
  const state = (p: Plan) => {
    const late = p.dueDate && p.dueDate < t0 && !p.parts.every((x) => x.complete);
    if (p.testId) return { tone: "bg-slate-100 text-slate-600 ring-slate-200", label: "Test created" };
    if (p.ready) return { tone: "bg-green-100 text-green-800 ring-green-200", label: "Ready" };
    if (late) return { tone: "bg-red-100 text-red-800 ring-red-200", label: "Overdue" };
    return { tone: "bg-amber-50 text-amber-800 ring-amber-200", label: "In progress" };
  };
  const monthName = first.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const step = (n: number) => setCursor((c) => ({ y: c.y + Math.floor((c.m + n) / 12), m: (c.m + n + 12) % 12 }));
  const inMonth = plans.filter((p) => p.testDate && p.testDate.startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`));
  return (
    <div className="mt-5 rounded-xl bg-white p-4 ring-1 ring-black/5" data-testid="month-calendar">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button onClick={() => step(-1)} className="rounded px-2 py-1 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Previous month">‹</button>
          <h2 className="w-44 text-center text-lg font-medium text-slate-700">{monthName}</h2>
          <button onClick={() => step(1)} className="rounded px-2 py-1 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50" aria-label="Next month">›</button>
        </div>
        <p className="text-sm text-slate-500">
          {inMonth.length} test(s) this month · {inMonth.filter((p) => p.ready || p.testId).length} ready · {inMonth.filter((p) => !p.ready && !p.testId).length} still need work
        </p>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-px overflow-hidden rounded-lg bg-slate-200 text-sm">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="bg-slate-50 px-2 py-1 text-xs font-medium uppercase text-slate-500">{d}</div>
        ))}
        {cells.map((d, i) => (
          <div key={i} className={`min-h-[92px] bg-white p-1.5 ${d && key(d) === t0 ? "ring-2 ring-inset ring-blue-400" : ""}`}>
            {d && <div className="text-xs text-slate-400">{d}</div>}
            {d && (byDay.get(key(d)) || []).map((p) => {
              const s = state(p);
              const approved = p.parts.filter((x) => x.status === "approved").length;
              return (
                <Link key={p.id} href={`/cmds/prep/${p.id}`} title={`${p.name} — ${s.label}`} className={`mt-1 block rounded px-1.5 py-1 text-xs ring-1 ${s.tone}`} data-testid="cal-chip">
                  <div className="font-medium leading-tight">{p.name}</div>
                  <div className="leading-tight opacity-80">
                    {p.testTime ? p.testTime + " · " : ""}
                    {p.done}/{p.target} questions
                  </div>
                  <div className="leading-tight opacity-80">{approved}/{p.parts.length} approved</div>
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-500">
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-amber-200" />In progress</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-red-300" />Overdue questions</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-green-300" />Ready (all approved)</span>
        <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded bg-slate-300" />Test created</span>
      </div>
      {undated.length > 0 && (
        <p className="mt-3 text-sm text-slate-500">
          No test date yet:{" "}
          {undated.map((p, i) => (
            <span key={p.id}>
              {i ? ", " : ""}
              <Link href={`/cmds/prep/${p.id}`} className="text-blue-600 hover:underline">{p.name}</Link>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
