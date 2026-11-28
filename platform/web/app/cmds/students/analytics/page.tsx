"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";

type ListRow = {
  userId: string;
  name: string;
  memberId: string;
  testsTaken: number;
  avgPercent: number;
  bestRank: number | null;
  lastAt: number;
};
type Section = {
  name: string;
  score: number;
  totalMarks: number;
  totalQuestions: number;
  correct: number;
  wrong: number;
  left: number;
  percent: number;
  classAvg: number;
  classHigh: number;
};
type TestRow = {
  testId: string;
  name: string;
  date: number;
  score: number;
  totalMarks: number;
  percent: number;
  rank: number;
  totalStudents: number;
  attempts: number;
  timeSec: number;
  correct: number;
  wrong: number;
  left: number;
  ungraded: number;
  totalQuestions: number;
  classAvgScore: number;
  classAvgPercent: number;
  topScore: number;
  sections: Section[];
};
type SubjectTotal = {
  name: string;
  tests: number;
  score: number;
  totalMarks: number;
  percent: number;
  correct: number;
  wrong: number;
  left: number;
  accuracy: number;
};
type Detail = {
  student: { userId: string; name: string; memberId: string; contactNumber: string; email: string };
  overall: {
    testsTaken: number;
    avgPercent: number;
    classAvgPercent: number;
    bestPercent: number;
    lowestPercent: number;
    bestRank: number | null;
    avgPercentile: number;
    correct: number;
    wrong: number;
    left: number;
    accuracy: number;
    totalTimeSec: number;
  };
  subjects: SubjectTotal[];
  tests: TestRow[];
};

function fmtTime(sec: number): string {
  const s = Math.round(sec);
  if (!s) return "—";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${r}s` : `${r}s`;
}

const tone = (p: number) => (p >= 75 ? "text-emerald-700" : p >= 40 ? "text-slate-700" : "text-red-600");

export default function StudentAnalyticsPage() {
  const [list, setList] = useState<ListRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/cmds/students/analytics")
      .then((r) => r.json())
      .then((d) => setList(d.students || []))
      .finally(() => setListLoading(false));
    const uid = new URLSearchParams(window.location.search).get("userId");
    if (uid) open(uid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(userId: string) {
    setSelected(userId);
    setDetail(null);
    setExpanded(null);
    setDetailLoading(true);
    const url = new URL(window.location.href);
    url.searchParams.set("userId", userId);
    window.history.replaceState(null, "", url.toString());
    try {
      const d = await (await fetch(`/api/cmds/students/analytics?userId=${encodeURIComponent(userId)}`)).json();
      setDetail(d.error ? null : d);
    } finally {
      setDetailLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((s) => !q || s.name.toLowerCase().includes(q) || s.memberId.toLowerCase().includes(q));
  }, [list, query]);

  return (
    <CmdsShell>
      <div className="mx-auto max-w-[1200px] px-8 py-6">
        <h1 className="text-2xl font-light text-slate-700">Student Analytics</h1>
        <p className="mt-1 text-sm text-slate-500">
          Each student's score, rank and subject-wise performance on every test they have taken.
        </p>

        <div className="mt-6 flex gap-6">
          <aside className="w-[280px] shrink-0">
            <div className="rounded border border-slate-200">
              <div className="border-b border-slate-200 bg-slate-50 px-3 py-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or ID…"
                  className="w-full rounded border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
                />
              </div>
              {listLoading ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">Loading…</div>
              ) : filtered.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {list.length === 0 ? "No student has finished a test yet." : "No matching students."}
                </div>
              ) : (
                <ul className="max-h-[70vh] overflow-auto">
                  {filtered.map((s) => (
                    <li key={s.userId}>
                      <button
                        onClick={() => open(s.userId)}
                        className={`block w-full border-b border-slate-100 px-4 py-2.5 text-left hover:bg-slate-50 ${
                          selected === s.userId ? "bg-indigo-50" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-700">{s.name}</span>
                          <span className={`text-xs font-semibold ${tone(s.avgPercent)}`}>{s.avgPercent}%</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {s.memberId ? `${s.memberId} · ` : ""}
                          {s.testsTaken} test{s.testsTaken === 1 ? "" : "s"}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

          <main className="min-w-0 flex-1">
            {!selected ? (
              <div className="rounded border border-dashed border-slate-200 py-20 text-center text-sm text-slate-400">
                Pick a student on the left to see their analytics.
              </div>
            ) : detailLoading ? (
              <div className="py-20 text-center text-sm text-slate-400">Loading analytics…</div>
            ) : !detail ? (
              <div className="py-20 text-center text-sm text-slate-400">Couldn't load this student's analytics.</div>
            ) : (
              <StudentReport detail={detail} expanded={expanded} setExpanded={setExpanded} />
            )}
          </main>
        </div>
      </div>
    </CmdsShell>
  );
}

function StudentReport({
  detail,
  expanded,
  setExpanded,
}: {
  detail: Detail;
  expanded: string | null;
  setExpanded: (v: string | null) => void;
}) {
  const { student, overall, subjects, tests } = detail;

  if (tests.length === 0) {
    return (
      <div>
        <Header detail={detail} />
        <div className="mt-6 rounded border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
          {student.name} has not finished any test yet.
        </div>
      </div>
    );
  }

  const chartH = 150;
  const barW = Math.max(22, Math.min(48, Math.floor(620 / tests.length) - 10));
  const step = barW + 10;

  return (
    <div className="space-y-6">
      <Header detail={detail} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Tests taken" value={overall.testsTaken} />
        <Stat label="Average %" value={`${overall.avgPercent}%`} sub={`Class avg ${overall.classAvgPercent}%`} />
        <Stat label="Best / Lowest" value={`${overall.bestPercent}% / ${overall.lowestPercent}%`} />
        <Stat label="Best rank" value={overall.bestRank ?? "—"} sub={`Avg percentile ${overall.avgPercentile}`} />
        <Stat label="Accuracy" value={`${overall.accuracy}%`} sub="Correct of answered" />
        <Stat label="Correct" value={overall.correct} tone="text-emerald-600" />
        <Stat label="Wrong" value={overall.wrong} tone="text-red-500" />
        <Stat label="Left" value={overall.left} sub={`Total time ${fmtTime(overall.totalTimeSec)}`} />
      </div>

      {/* Score % per test vs the class average. */}
      <div className="rounded-lg border border-slate-200 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-600">Performance trend</h3>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-indigo-400" /> {student.name}
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-4 bg-amber-500" /> Class average
            </span>
          </div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <svg width={Math.max(620, tests.length * step)} height={chartH + 36}>
            {[0, 50, 100].map((g) => (
              <line
                key={g}
                x1={0}
                x2={Math.max(620, tests.length * step)}
                y1={chartH - (g / 100) * chartH}
                y2={chartH - (g / 100) * chartH}
                className="stroke-slate-100"
              />
            ))}
            {tests.map((t, i) => {
              const h = (Math.min(100, t.percent) / 100) * chartH;
              const x = i * step;
              const cy = chartH - (Math.min(100, t.classAvgPercent) / 100) * chartH;
              return (
                <g key={t.testId}>
                  <title>
                    {t.name}: {t.percent}% (class avg {t.classAvgPercent}%), rank {t.rank}/{t.totalStudents}
                  </title>
                  <rect x={x} y={chartH - h} width={barW} height={Math.max(1, h)} rx={3} className="fill-indigo-400" />
                  <line x1={x - 3} x2={x + barW + 3} y1={cy} y2={cy} strokeWidth={2} className="stroke-amber-500" />
                  <text x={x + barW / 2} y={chartH - h - 5} textAnchor="middle" className="fill-slate-600 text-[10px]">
                    {t.percent}%
                  </text>
                  <text x={x + barW / 2} y={chartH + 14} textAnchor="middle" className="fill-slate-400 text-[10px]">
                    {new Date(t.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </text>
                  <text x={x + barW / 2} y={chartH + 27} textAnchor="middle" className="fill-slate-400 text-[10px]">
                    #{t.rank}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {subjects.length > 0 && (
        <div className="rounded-lg border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-600">Subject-wise performance (all tests)</h3>
          <div className="mt-3 space-y-2.5">
            {subjects.map((s) => (
              <div key={s.name} className="grid grid-cols-[140px_1fr_220px] items-center gap-3 text-sm">
                <span className="truncate font-medium text-slate-700" title={s.name}>
                  {s.name}
                </span>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${
                      s.percent >= 75 ? "bg-emerald-500" : s.percent >= 40 ? "bg-indigo-400" : "bg-red-400"
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, s.percent))}%` }}
                  />
                </div>
                <span className="text-xs text-slate-500">
                  <span className={`font-semibold ${tone(s.percent)}`}>{s.percent}%</span> · {s.score}/{s.totalMarks} ·{" "}
                  <span className="text-emerald-600">{s.correct}C</span> <span className="text-red-500">{s.wrong}W</span>{" "}
                  <span className="text-slate-400">{s.left}L</span>
                </span>
              </div>
            ))}
          </div>
          {subjects.length > 1 && (
            <p className="mt-3 text-xs text-slate-500">
              Strongest: <span className="font-medium text-emerald-700">{subjects[0].name}</span> · Needs work:{" "}
              <span className="font-medium text-red-600">{subjects[subjects.length - 1].name}</span>
            </p>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded border border-slate-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Test</th>
              <th className="px-3 py-2 font-medium">Date</th>
              <th className="px-3 py-2 text-right font-medium">Score</th>
              <th className="px-3 py-2 text-right font-medium">%</th>
              <th className="px-3 py-2 text-right font-medium">Rank</th>
              <th className="px-3 py-2 text-right font-medium">Class avg</th>
              <th className="px-3 py-2 text-right font-medium">Top</th>
              <th className="px-3 py-2 text-center font-medium">C / W / L</th>
              <th className="px-3 py-2 font-medium">Time</th>
              <th className="px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {[...tests].reverse().map((t) => (
              <TestRowView key={t.testId} t={t} userId={detail.student.userId} open={expanded === t.testId} toggle={() => setExpanded(expanded === t.testId ? null : t.testId)} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TestRowView({ t, userId, open, toggle }: { t: TestRow; userId: string; open: boolean; toggle: () => void }) {
  return (
    <>
      <tr className="border-b border-slate-100 hover:bg-slate-50">
        <td className="px-3 py-2">
          <button onClick={toggle} className="text-left font-medium text-slate-700 hover:text-blue-600">
            <span className="mr-1 inline-block w-3 text-slate-400">{t.sections.length ? (open ? "▾" : "▸") : ""}</span>
            {t.name}
          </button>
        </td>
        <td className="px-3 py-2 text-slate-400">{new Date(t.date).toLocaleDateString()}</td>
        <td className="px-3 py-2 text-right font-semibold text-slate-800">
          {t.score}
          <span className="font-normal text-slate-400">/{t.totalMarks}</span>
        </td>
        <td className={`px-3 py-2 text-right font-medium ${tone(t.percent)}`}>{t.percent}%</td>
        <td className="px-3 py-2 text-right text-slate-700">
          {t.rank}
          <span className="text-slate-400">/{t.totalStudents}</span>
        </td>
        <td className="px-3 py-2 text-right text-slate-500">{t.classAvgScore}</td>
        <td className="px-3 py-2 text-right text-slate-500">{t.topScore}</td>
        <td className="whitespace-nowrap px-3 py-2 text-center text-xs">
          <span className="text-emerald-600">{t.correct}</span> / <span className="text-red-500">{t.wrong}</span> /{" "}
          <span className="text-slate-400">{t.left}</span>
          {t.ungraded > 0 && <span className="ml-1 text-amber-600" title="Answers waiting for subjective grading">+{t.ungraded}?</span>}
        </td>
        <td className="whitespace-nowrap px-3 py-2 text-slate-500">
          {fmtTime(t.timeSec)}
          {t.attempts > 1 && <span className="ml-1 text-xs text-slate-400">({t.attempts} tries)</span>}
        </td>
        <td className="px-3 py-2">
          <Link
            href={`/cmds/tests/${t.testId}/report?userId=${encodeURIComponent(userId)}`}
            className="whitespace-nowrap text-xs font-medium text-blue-600 hover:underline"
          >
            Report →
          </Link>
        </td>
      </tr>
      {open && t.sections.length > 0 && (
        <tr className="border-b border-slate-100 bg-slate-50/60">
          <td colSpan={10} className="px-6 py-3">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left uppercase tracking-wide text-slate-400">
                  <th className="py-1 font-medium">Subject</th>
                  <th className="py-1 text-right font-medium">Score</th>
                  <th className="py-1 text-right font-medium">%</th>
                  <th className="py-1 text-right font-medium">Class avg</th>
                  <th className="py-1 text-right font-medium">Class high</th>
                  <th className="py-1 text-right font-medium">Correct</th>
                  <th className="py-1 text-right font-medium">Wrong</th>
                  <th className="py-1 text-right font-medium">Left</th>
                </tr>
              </thead>
              <tbody>
                {t.sections.map((s) => (
                  <tr key={s.name} className="border-t border-slate-200/70">
                    <td className="py-1.5 font-medium text-blue-700">{s.name}</td>
                    <td className="py-1.5 text-right text-slate-700">
                      {s.score}
                      <span className="text-slate-400">/{s.totalMarks}</span>
                    </td>
                    <td className={`py-1.5 text-right ${tone(s.percent)}`}>{s.percent}%</td>
                    <td className="py-1.5 text-right text-slate-500">{s.classAvg}</td>
                    <td className="py-1.5 text-right text-slate-500">{s.classHigh}</td>
                    <td className="py-1.5 text-right text-emerald-600">{s.correct}</td>
                    <td className="py-1.5 text-right text-red-500">{s.wrong}</td>
                    <td className="py-1.5 text-right text-slate-400">{s.left}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}

function Header({ detail }: { detail: Detail }) {
  const s = detail.student;
  return (
    <div className="flex items-start justify-between">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">{s.name}</h2>
        <p className="text-xs text-slate-400">
          {[s.memberId, s.contactNumber, s.email].filter(Boolean).join(" · ") || "—"}
        </p>
      </div>
      <button
        onClick={() => window.print()}
        className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 print:hidden"
      >
        Print report
      </button>
    </div>
  );
}

function Stat({ label, value, sub, tone: t }: { label: string; value: string | number; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${t || "text-slate-800"}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  );
}
