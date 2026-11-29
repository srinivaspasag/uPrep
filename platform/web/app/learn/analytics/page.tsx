"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import LmsShell, { ZeroState } from "@/components/LmsShell";
import { getSession } from "@/lib/session";
import { subjectAccent } from "@/lib/subjectColors";

type Result = {
  entityId: string;
  name: string;
  score: number;
  totalMarks: number;
  percent: number;
  rank: number;
  totalStudents: number;
  attemptedAt: number;
};
type Fig = { pct: number; avg: number; high: number };
type TrendPoint = Fig & { testId: string; name: string; date: number; subjects: Record<string, Fig> };
type SubjectStat = { name: string; accuracy: number; total: number; percent: number };
type TypeStat = { type: string; accuracy: number; total: number };
type Summary = { testsAttempted: number; avgScore: number; accuracy: number; questionsAnswered: number };

const TYPE_LABEL: Record<string, string> = {
  SCQ: "Single Choice",
  MCQ: "Multiple Choice",
  NUMERIC: "Numeric",
  SUBJECTIVE: "Subjective",
  MATRIX: "Matrix",
  PARA: "Paragraph",
};

export default function AnalyticsPage() {
  const [results, setResults] = useState<Result[]>([]);
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [subjects, setSubjects] = useState<SubjectStat[]>([]);
  const [types, setTypes] = useState<TypeStat[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const s = getSession();
    if (!s) return;
    fetch(`/api/learn/analytics?userId=${encodeURIComponent(s.id)}`)
      .then((r) => r.json())
      .then((d) => {
        setResults((d.results || []).map((r: any) => ({ ...r, score: typeof r.scoreExact === "number" ? r.scoreExact : r.score })));
        setTrend((d.trend || []).map((t: any) => ({ ...t, pct: typeof t.percent === "number" ? t.percent : t.pct })));
        setSubjects(d.subjects || []);
        setTypes(d.types || []);
        setSummary(d.summary || null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const bySubjectWeakestFirst = useMemo(
    () => [...subjects].filter((s) => s.total >= 1).sort((a, b) => a.accuracy - b.accuracy),
    [subjects]
  );
  // A subject is a strength or a focus area, never both: strengths are the
  // best (60%+ accuracy), focus areas the rest, weakest first. With nothing
  // under 60%, the weakest subject is still the one to work on.
  const strengths = useMemo(() => {
    const ranked = [...subjects].filter((s) => s.total >= 3).sort((a, b) => b.accuracy - a.accuracy);
    const strong = ranked.filter((s) => s.accuracy >= 60);
    return (strong.length === ranked.length ? strong.slice(0, -1) : strong).slice(0, 3);
  }, [subjects]);
  const focusAreas = useMemo(
    () =>
      [...subjects]
        .filter((s) => s.total >= 3 && !strengths.some((x) => x.name === s.name))
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 3),
    [subjects, strengths]
  );

  return (
    <LmsShell active="analytics">
      <div className="relative overflow-hidden rounded-2xl border border-[#D9D6C9] bg-white p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-gradient-to-br from-violet-100 to-blue-100 opacity-70" />
        <div className="pointer-events-none absolute right-20 bottom-2 h-14 w-14 rounded-full bg-emerald-50" />
        <span className="relative inline-flex items-center gap-1.5 rounded-full bg-[#EDEEE9] px-3 py-1 text-xs font-medium uppercase tracking-wide text-[#8890A1]">
          📊 Analytics
        </span>
        <h1 className="relative mt-3 font-serif text-2xl font-semibold text-[#16233D] sm:text-3xl">
          Your progress, at a glance
        </h1>
        <p className="relative mt-1.5 max-w-md text-sm text-[#3E4A63]">
          Every test you've taken, broken down by subject and question type — so you know exactly
          what to study next.
        </p>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-[#8890A1]">Loading…</div>
      ) : results.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-dashed border-[#D9D6C9] bg-white">
          <ZeroState icon="📊" title="No analytics yet">
            <span>
              Attempt some{" "}
              <Link href="/learn/courses" className="font-medium text-amber-700 underline underline-offset-2">
                tests
              </Link>{" "}
              to see your analytics.
            </span>
          </ZeroState>
        </div>
      ) : (
        <>
          {/* Summary stat cards */}
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard icon="🎯" gradient="from-blue-500 to-indigo-600" label="Avg. Score" value={`${summary?.avgScore ?? 0}%`} />
            <StatCard icon="✅" gradient="from-emerald-500 to-teal-600" label="Accuracy" value={`${summary?.accuracy ?? 0}%`} />
            <StatCard icon="📝" gradient="from-violet-500 to-purple-600" label="Tests Attempted" value={String(summary?.testsAttempted ?? 0)} />
            <StatCard icon="❓" gradient="from-amber-500 to-orange-600" label="Questions Answered" value={String(summary?.questionsAnswered ?? 0)} />
          </div>

          {/* Result analytics: % marks per test, with the class average / highest */}
          {trend.length > 0 && <ResultGraph trend={trend} summary={summary} />}

          {/* Strengths & Focus areas */}
          {(strengths.length > 0 || focusAreas.length > 0) && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-5">
                <h2 className="flex items-center gap-1.5 font-serif text-base font-semibold text-[#16233D]">
                  🌟 Strengths
                </h2>
                <p className="mt-0.5 text-xs text-[#8890A1]">Your strongest subjects right now.</p>
                <ul className="mt-3 space-y-2">
                  {strengths.length === 0 ? (
                    <li className="text-xs text-[#8890A1]">Attempt a few more tests to see this.</li>
                  ) : (
                    strengths.map((s) => (
                      <li key={s.name} className="flex items-center justify-between text-sm">
                        <span className="text-[#3E4A63]">{s.name}</span>
                        <span className="font-serif font-semibold text-emerald-700">{s.accuracy}%</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
              <div className="rounded-2xl border border-rose-100 bg-rose-50/50 p-5">
                <h2 className="flex items-center gap-1.5 font-serif text-base font-semibold text-[#16233D]">
                  🎯 Focus Areas
                </h2>
                <p className="mt-0.5 text-xs text-[#8890A1]">Subjects worth extra revision time.</p>
                <ul className="mt-3 space-y-2">
                  {focusAreas.length === 0 ? (
                    <li className="text-xs text-[#8890A1]">Attempt a few more tests to see this.</li>
                  ) : (
                    focusAreas.map((s) => (
                      <li key={s.name} className="flex items-center justify-between text-sm">
                        <span className="text-[#3E4A63]">{s.name}</span>
                        <span className="font-serif font-semibold text-rose-700">{s.accuracy}%</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            </div>
          )}

          {/* Performance by subject */}
          {bySubjectWeakestFirst.length > 0 && (
            <div className="mt-6 rounded-2xl border border-[#D9D6C9] bg-white p-5">
              <h2 className="font-serif text-base font-semibold text-[#16233D]">Performance by subject</h2>
              <div className="mt-4 space-y-3">
                {bySubjectWeakestFirst.map((s) => {
                  const accent = subjectAccent(s.name);
                  return (
                    <div key={s.name}>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-[#16233D]">{s.name}</span>
                        <span className="text-xs text-[#8890A1]">
                          {s.accuracy}% <span className="text-[#D9D6C9]">·</span> {s.total} question{s.total === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#F0EFEA]">
                        <div
                          className={`h-full rounded-full ${accent.gradient}`}
                          style={{ width: `${Math.max(4, s.accuracy)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Performance by question type */}
          {types.length > 0 && (
            <div className="mt-6 rounded-2xl border border-[#D9D6C9] bg-white p-5">
              <h2 className="font-serif text-base font-semibold text-[#16233D]">Performance by question type</h2>
              <div className="mt-3 flex flex-wrap gap-2.5">
                {types.map((t) => (
                  <div key={t.type} className="flex items-center gap-2 rounded-xl bg-[#F8F7F3] px-3.5 py-2">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        t.accuracy >= 60 ? "bg-emerald-500" : t.accuracy >= 33 ? "bg-amber-500" : "bg-rose-500"
                      }`}
                    />
                    <span className="text-sm text-[#3E4A63]">{TYPE_LABEL[t.type] || t.type}</span>
                    <span className="font-serif text-sm font-semibold text-[#16233D]">{t.accuracy}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent results */}
          <div className="mt-6 overflow-hidden rounded-2xl border border-[#D9D6C9] bg-white">
            <div className="border-b border-[#D9D6C9] px-5 py-3.5">
              <h2 className="font-serif text-base font-semibold text-[#16233D]">Recent results</h2>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-[#8890A1]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Test</th>
                  <th className="px-5 py-2.5 font-medium">Score</th>
                  <th className="px-5 py-2.5 font-medium">%</th>
                  <th className="px-5 py-2.5 font-medium">Rank</th>
                  <th className="px-5 py-2.5 font-medium">Attempted</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDEEE9]">
                {results.map((r) => {
                  const pct = r.percent;
                  return (
                    <tr key={r.entityId} className="transition hover:bg-[#F8F7F3]">
                      <td className="px-5 py-3 font-medium text-[#16233D]">{r.name}</td>
                      <td className="px-5 py-3 text-[#3E4A63]">
                        {r.score}/{r.totalMarks}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                            pct >= 60
                              ? "bg-emerald-100 text-emerald-700"
                              : pct >= 33
                              ? "bg-amber-100 text-amber-700"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          {pct}%
                        </span>
                      </td>
                      <td className="px-5 py-3 text-[#3E4A63]">
                        {r.rank}
                        <span className="text-[#8890A1]">/{r.totalStudents}</span>
                      </td>
                      <td className="px-5 py-3 text-[#8890A1]">
                        {r.attemptedAt ? new Date(r.attemptedAt).toLocaleDateString() : "—"}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link href={`/test/${r.entityId}`} className="whitespace-nowrap text-xs font-medium text-violet-700 hover:underline">
                          View result →
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </>
      )}
    </LmsShell>
  );
}

function StatCard({ icon, gradient, label, value }: { icon: string; gradient: string; label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#D9D6C9] bg-white p-4">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} text-base shadow-sm`}>
        {icon}
      </span>
      <div className="mt-2.5 font-serif text-xl font-semibold text-[#16233D]">{value}</div>
      <div className="text-xs text-[#8890A1]">{label}</div>
    </div>
  );
}

// "Test Result Graph by % Marks": the student's % on every test (area), with
// optional class average / highest lines and a subject filter. Inline SVG.
function ResultGraph({ trend, summary }: { trend: TrendPoint[]; summary: Summary | null }) {
  const [subject, setSubject] = useState("all");
  const [showHigh, setShowHigh] = useState(false);
  const [showAvg, setShowAvg] = useState(true);
  const [hover, setHover] = useState<number | null>(null);
  const subjectNames = useMemo(() => Array.from(new Set(trend.flatMap((t) => Object.keys(t.subjects || {})))), [trend]);
  const pts = trend
    .map((t, i) => ({ i, t, f: subject === "all" ? (t as Fig) : t.subjects?.[subject] }))
    .filter((p): p is { i: number; t: TrendPoint; f: Fig } => !!p.f);

  const W = 640, H = 240, L = 36, R = 12, T = 12, B = 30;
  const n = pts.length;
  const x = (k: number) => (n > 1 ? L + (k * (W - L - R)) / (n - 1) : L + (W - L - R) / 2);
  const y = (v: number) => T + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - T - B);
  const path = (key: keyof Fig) => pts.map((p, k) => `${k ? "L" : "M"} ${x(k).toFixed(1)} ${y(p.f[key]).toFixed(1)}`).join(" ");
  const area = n ? `${path("pct")} L ${x(n - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z` : "";
  const avgPct = n ? Math.round((pts.reduce((s, p) => s + p.f.pct, 0) / n) * 10) / 10 : 0;

  return (
    <div className="mt-6 rounded-2xl border border-[#D9D6C9] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-serif text-base font-semibold text-[#16233D]">Test result graph by % marks</h2>
          <p className="mt-0.5 text-xs text-[#8890A1]">Every test you've taken, oldest to most recent. Hover a point for details.</p>
        </div>
        <div className="flex gap-6 text-center">
          <div>
            <div className="text-xs text-[#8890A1]">Tests</div>
            <div className="font-serif text-xl font-semibold text-[#16233D]">{n}</div>
          </div>
          <div>
            <div className="text-xs text-[#8890A1]">Avg. score</div>
            <div className="font-serif text-xl font-semibold text-[#16233D]">{subject === "all" ? summary?.avgScore ?? avgPct : avgPct}%</div>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-[#3E4A63]">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showHigh} onChange={(e) => setShowHigh(e.target.checked)} />
          Show highest
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showAvg} onChange={(e) => setShowAvg(e.target.checked)} />
          Show class average
        </label>
        <label className="flex items-center gap-1.5">
          Subject
          <select value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-lg border border-[#D9D6C9] px-2 py-1 text-sm">
            <option value="all">All subjects</option>
            {subjectNames.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <span className="ml-auto flex items-center gap-3 text-xs text-[#8890A1]">
          <span className="flex items-center gap-1"><span className="h-2 w-4 rounded bg-violet-500" />You</span>
          {showAvg && <span className="flex items-center gap-1"><span className="h-0.5 w-4 bg-amber-500" />Class average</span>}
          {showHigh && <span className="flex items-center gap-1"><span className="h-0.5 w-4 bg-emerald-600" />Highest</span>}
        </span>
      </div>
      {n === 0 ? (
        <p className="py-10 text-center text-sm text-[#8890A1]">No tests with this subject yet.</p>
      ) : (
        <div className="relative mt-3">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
            <defs>
              <linearGradient id="resultFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.04" />
              </linearGradient>
            </defs>
            {[0, 20, 40, 60, 80, 100].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#EDEEE9" />
                <text x={L - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="#8890A1">{v}</text>
              </g>
            ))}
            <text x={10} y={(H - B) / 2} fontSize="10" fill="#8890A1" transform={`rotate(-90 10 ${(H - B) / 2})`} textAnchor="middle">% marks</text>
            <path d={area} fill="url(#resultFill)" />
            <path d={path("pct")} fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinejoin="round" />
            {showAvg && <path d={path("avg")} fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 4" />}
            {showHigh && <path d={path("high")} fill="none" stroke="#059669" strokeWidth="2" strokeDasharray="2 3" />}
            {pts.map((p, k) => (
              <g key={p.t.testId} onMouseEnter={() => setHover(k)} onMouseLeave={() => setHover(null)}>
                <rect x={x(k) - 14} y={T} width={28} height={H - T - B} fill="transparent" />
                <circle cx={x(k)} cy={y(p.f.pct)} r={hover === k ? 6 : 4.5} fill="#fff" stroke="#8b5cf6" strokeWidth="2.5" />
                <text x={x(k)} y={H - B + 16} textAnchor="middle" fontSize="10" fill="#8890A1">Test {p.i + 1}</text>
              </g>
            ))}
          </svg>
          {hover !== null && pts[hover] && (
            <div
              className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-[#16233D] px-3 py-2 text-center text-xs text-white shadow-lg"
              style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(pts[hover].f.pct) / H) * 100}%`, transform: "translate(-50%, -115%)" }}
            >
              <div className="font-medium text-violet-200">{pts[hover].t.name}</div>
              <div className="mt-0.5 text-base font-semibold">{pts[hover].f.pct}%</div>
              <div className="text-[11px] text-slate-300">
                Class avg {pts[hover].f.avg}% · Highest {pts[hover].f.high}%
              </div>
            </div>
          )}
          <ol className="mt-3 grid gap-x-6 gap-y-1 text-xs text-[#3E4A63] sm:grid-cols-2">
            {pts.map((p) => (
              <li key={p.t.testId} className="flex gap-2">
                <span className="w-12 shrink-0 text-[#8890A1]">Test {p.i + 1}</span>
                <Link href={`/test/${p.t.testId}`} className="truncate hover:text-violet-700 hover:underline">
                  {p.t.name}
                </Link>
                <span className="ml-auto shrink-0 font-medium">{p.f.pct}%</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
