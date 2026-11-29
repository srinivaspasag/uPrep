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
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 bg-slate-50/70 px-3 py-2.5">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or ID…"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-sm outline-none focus:border-blue-400"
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
                        className={`block w-full border-b border-slate-100 px-3 py-2.5 text-left transition hover:bg-slate-50 ${
                          selected === s.userId ? "bg-sky-50" : ""
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold ${
                              selected === s.userId ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {initials(s.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-slate-800">{s.name}</div>
                            <div className="text-xs text-slate-500">
                              {s.memberId ? `${s.memberId} · ` : ""}
                              {s.testsTaken} test{s.testsTaken === 1 ? "" : "s"}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
                              s.avgPercent >= 75
                                ? "bg-emerald-50 text-emerald-800"
                                : s.avgPercent >= 40
                                ? "bg-slate-100 text-slate-700"
                                : "bg-red-50 text-red-700"
                            }`}
                          >
                            {s.avgPercent}%
                          </span>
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
        <StudentHero detail={detail} />
        <div className="mt-6 rounded border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
          {student.name} has not finished any test yet.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StudentHero detail={detail} />
      <AnswerSplit correct={overall.correct} wrong={overall.wrong} left={overall.left} />
      <TrendChart tests={tests} name={student.name} />
      {subjects.length > 0 && <SubjectMeters subjects={subjects} />}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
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


// ------------------------------------------------------------ visual pieces
// Same visual language as Program Analytics / Overall Performance (data-viz
// method): tinted header card, one hero figure, a tall segmented bar for the
// answer split, a line chart for the trend (validated blue/orange pair),
// meter list for subjects; values in text inks, hover on every mark.
const SA_BLUE = "#257de0";
const SA_ORANGE = "#f47230";

const initials = (name: string) =>
  name
    .replace(/[^A-Za-z ]/g, " ")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

function StudentHero({ detail }: { detail: Detail }) {
  const s = detail.student;
  const o = detail.overall;
  const delta = Math.round((o.avgPercent - o.classAvgPercent) * 10) / 10;
  const facts: [string, string][] = [
    ["Tests taken", String(o.testsTaken)],
    ["Best rank", o.bestRank !== null ? `#${o.bestRank}` : "—"],
    ["Avg percentile", String(o.avgPercentile)],
    ["Accuracy", `${o.accuracy}%`],
    ["Best / lowest", `${o.bestPercent}% / ${o.lowestPercent}%`],
    ["Total time", fmtTime(o.totalTimeSec)],
  ];
  return (
    <div className="overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50/60 shadow-sm">
      <div className="flex flex-wrap items-start gap-4 p-5">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-lg font-semibold text-white shadow-sm">
          {initials(s.name)}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-semibold text-slate-900">{s.name}</h2>
          <p className="text-sm text-slate-500">{[s.memberId, s.contactNumber, s.email].filter(Boolean).join(" · ") || "—"}</p>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">Average score</div>
          <div className="text-5xl font-semibold tracking-tight text-slate-900">{o.avgPercent}%</div>
          <div className="mt-1 flex items-center justify-end gap-1.5 text-sm">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                delta >= 0 ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" : "bg-red-50 text-red-700 ring-1 ring-red-200"
              }`}
            >
              {delta >= 0 ? "▲" : "▼"} {Math.abs(delta)} pts
            </span>
            <span className="text-slate-500">vs class avg {o.classAvgPercent}%</span>
          </div>
        </div>
        <button
          onClick={() => window.print()}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm hover:bg-slate-50 print:hidden"
        >
          Print report
        </button>
      </div>
      <div className="grid grid-cols-2 gap-px border-t border-sky-100/80 bg-sky-100/60 sm:grid-cols-3 lg:grid-cols-6">
        {facts.map(([k, v]) => (
          <div key={k} className="bg-white/70 px-4 py-3">
            <div className="text-xs text-slate-500">{k}</div>
            <div className="mt-0.5 text-lg font-semibold text-slate-900">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Correct / wrong / left over all tests: one tall segmented bar.
function AnswerSplit({ correct, wrong, left }: { correct: number; wrong: number; left: number }) {
  const total = correct + wrong + left || 1;
  const parts = [
    { k: "Correct", n: correct, c: "#0aac23", ink: "#fff" },
    { k: "Wrong", n: wrong, c: "#ec4647", ink: "#fff" },
    { k: "Left", n: left, c: "#cbd5e1", ink: "#0b0b0b" },
  ].filter((p) => p.n > 0);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-slate-800">Answers across all tests</h3>
        <span className="text-xs text-slate-500">{correct + wrong + left} questions</span>
      </div>
      <div className="mt-3 flex h-7 gap-0.5">
        {parts.map((p, i) => {
          const pct = (p.n / total) * 100;
          return (
            <div
              key={p.k}
              title={`${p.k}: ${p.n} (${Math.round(pct)}%)`}
              className={`flex items-center px-2 text-xs font-semibold ${i === 0 ? "rounded-l" : ""} ${i === parts.length - 1 ? "rounded-r" : ""}`}
              style={{ width: `${pct}%`, background: p.c, color: p.ink }}
            >
              {pct >= 9 ? `${Math.round(pct)}%` : ""}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        {[
          ["Correct", correct, "#0aac23"],
          ["Wrong", wrong, "#ec4647"],
          ["Left", left, "#cbd5e1"],
        ].map(([k, n, c]) => (
          <span key={k as string} className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm" style={{ background: c as string }} />
            {k} <b className="text-slate-900">{n as number}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

// Score % per test (line + wash) against the class average (orange line).
function TrendChart({ tests, name }: { tests: TestRow[]; name: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const n = tests.length;
  const W = 720, H = 300, L = 44, R = 64, T = 16, B = 40;
  const x = (k: number) => (n > 1 ? L + (k * (W - L - R)) / (n - 1) : L + (W - L - R) / 2);
  const y = (v: number) => T + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - T - B);
  const path = (f: (t: TestRow) => number) => tests.map((t, k) => `${k ? "L" : "M"} ${x(k).toFixed(1)} ${y(f(t)).toFixed(1)}`).join(" ");
  const area = n ? `${path((t) => t.percent)} L ${x(n - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z` : "";
  const every = Math.max(1, Math.ceil(n / 10)); // date labels that fit
  const fmtD = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const last = tests[n - 1];
  let ya = last ? y(last.percent) + 4 : 0;
  let yc = last ? y(last.classAvgPercent) + 4 : 0;
  if (last && Math.abs(ya - yc) < 15) (ya > yc ? (ya = yc + 15) : (yc = ya + 15));
  // never below the axis line (it would run into the date labels)
  const over = Math.max(ya, yc) - (y(0) + 4);
  if (over > 0) (ya -= over), (yc -= over);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <h3 className="mr-auto text-sm font-semibold text-slate-800">Performance trend</h3>
        <span className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SA_BLUE }} />
          {name}
        </span>
        <span className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className="h-0.5 w-4 rounded" style={{ background: SA_ORANGE }} />
          Class average
        </span>
      </div>
      <div className="relative mt-2">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Score trend for ${name}`} onMouseLeave={() => setHover(null)}>
          <defs>
            <linearGradient id="saWash" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SA_BLUE} stopOpacity="0.16" />
              <stop offset="100%" stopColor={SA_BLUE} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#c2c2c2" : "#eef1f5"} strokeWidth="1" />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#666" style={{ fontVariantNumeric: "tabular-nums" }}>
                {v}%
              </text>
            </g>
          ))}
          <path d={area} fill="url(#saWash)" />
          <path d={path((t) => t.classAvgPercent)} fill="none" stroke={SA_ORANGE} strokeWidth="2" strokeLinejoin="round" />
          <path d={path((t) => t.percent)} fill="none" stroke={SA_BLUE} strokeWidth="2.5" strokeLinejoin="round" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#94a3b8" strokeWidth="1" />}
          {tests.map((t, k) => (
            <g key={t.testId}>
              <circle cx={x(k)} cy={y(t.classAvgPercent)} r={hover === k ? 4.5 : 3} fill={SA_ORANGE} stroke="#fff" strokeWidth="1.5" />
              <circle cx={x(k)} cy={y(t.percent)} r={hover === k ? 6 : 4.5} fill={SA_BLUE} stroke="#fff" strokeWidth="2" />
              {(k % every === 0 || k === n - 1 || hover === k) && (
                <text x={x(k)} y={H - B + 18} textAnchor="middle" fontSize="11" fill={hover === k ? "#191919" : "#666"} fontWeight={hover === k ? 600 : 400}>
                  {fmtD(t.date)}
                </text>
              )}
            </g>
          ))}
          {last && (
            <>
              <text x={x(n - 1) + 10} y={ya} fontSize="12" fontWeight="600" fill="#191919">
                {last.percent}%
              </text>
              <text x={x(n - 1) + 10} y={yc} fontSize="11" fill="#666">
                class
              </text>
            </>
          )}
          {tests.map((t, k) => {
            const half = n > 1 ? (W - L - R) / (n - 1) / 2 : (W - L - R) / 2;
            return (
              <rect
                key={`h-${t.testId}`}
                x={x(k) - half}
                y={T}
                width={half * 2}
                height={H - T - B + 22}
                fill="transparent"
                tabIndex={0}
                onMouseEnter={() => setHover(k)}
                onFocus={() => setHover(k)}
                aria-label={`${t.name}: ${t.percent}%, class average ${t.classAvgPercent}%, rank ${t.rank}`}
              />
            );
          })}
        </svg>
        {hover !== null && tests[hover] && (
          <div
            className="pointer-events-none absolute z-10 w-60 rounded-xl bg-slate-900/95 px-3.5 py-3 text-xs text-white shadow-xl"
            style={
              x(hover) / W < 0.55
                ? { left: `calc(${(x(hover) / W) * 100}% + 16px)`, top: 8 }
                : { left: `calc(${(x(hover) / W) * 100}% - 16px)`, top: 8, transform: "translateX(-100%)" }
            }
          >
            <div className="truncate font-medium text-sky-200">{tests[hover].name}</div>
            <div className="text-[11px] text-slate-400">{fmtD(tests[hover].date)}</div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="h-0.5 w-3 rounded" style={{ background: SA_BLUE }} />
              <span className="text-lg font-semibold">{tests[hover].percent}%</span>
              <span className="text-slate-300">
                {tests[hover].score}/{tests[hover].totalMarks}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="h-0.5 w-3 rounded" style={{ background: SA_ORANGE }} />
              <span className="font-semibold">{tests[hover].classAvgPercent}%</span>
              <span className="text-slate-300">class average</span>
            </div>
            <div className="mt-1 pl-5 text-slate-300">
              Rank {tests[hover].rank} of {tests[hover].totalStudents}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SubjectMeters({ subjects }: { subjects: SubjectTotal[] }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="mr-auto text-sm font-semibold text-slate-800">Subject-wise performance</h3>
        {subjects.length > 1 && (
          <>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs text-emerald-800 ring-1 ring-emerald-200">
              Strongest: {subjects[0].name}
            </span>
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs text-amber-800 ring-1 ring-amber-200">
              Needs work: {subjects[subjects.length - 1].name}
            </span>
          </>
        )}
      </div>
      <ul className="mt-4 grid gap-x-8 gap-y-4 md:grid-cols-2">
        {subjects.map((s) => (
          <li key={s.name}>
            <div className="flex items-baseline gap-2 text-sm">
              <span className="truncate font-medium text-slate-800">{s.name}</span>
              <span className="ml-auto tabular-nums font-semibold text-slate-900">{s.percent}%</span>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-sky-100">
              <div className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(100, s.percent))}%`, background: SA_BLUE }} />
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {s.score}/{s.totalMarks} marks · accuracy {s.accuracy}% · {s.correct} correct · {s.wrong} wrong · {s.left} left
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
