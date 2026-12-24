"use client";

import PrintWatermark from "@/components/PrintWatermark";
import { Fragment, useEffect, useMemo, useState } from "react";
import CmdsShell from "@/components/CmdsShell";
import { getSession } from "@/lib/session";
import MathText from "@/components/MathText";
import PaperScale from "@/components/PaperScale";
import { downloadResultExcel, downloadResultPdf } from "@/lib/resultSheetExport";

type TestRow = { testId: string; name: string; attempts: number; students: number; lastAt: number; date?: number; subjects?: string[]; category?: string };
type Subject = { name: string; questionCount: number; totalMarks: number; topics: string[] };
type Overall = {
  attempts: number;
  students: number;
  avgScore: number;
  avgPercent: number;
  avgTimeSec: number;
  highScore: number;
  lowScore: number;
};
type QuestionStudent = { userId: string; name: string; memberId: string; timeSec: number };
type PerQuestion = {
  qId: string;
  label: string;
  section: string | null;
  content: string;
  type: string;
  options: string[];
  correctIndexes: string[];
  attempts: number;
  correct: number;
  incorrect: number;
  partial: number;
  ungraded: number;
  notAttempted: number;
  correctPercent: number;
  avgTimeSec: number;
  grace?: boolean;
  correctStudents: QuestionStudent[];
  wrongStudents: QuestionStudent[];
};
type SubjectCWL = {
  name: string;
  correct: number;
  wrong: number;
  left: number;
  total: number;
  score: number;
  rank: number | null;
};
type ResultRow = {
  userId: string;
  name: string;
  memberId: string;
  contactNumber: string;
  score: number;
  percent: number;
  attempts: number;
  lastAt: number;
  timeSec: number;
  startAt: number;
  endAt: number;
  subjects: SubjectCWL[];
  rank: number;
  totalStudents: number;
};
type TopPerformer = { name: string; memberId: string; score: number; percent: number };
type DistBucket = { label: string; count: number; percentOfStudents: number };
type StudentQuestion = {
  qId: string;
  label: string;
  verdict: string;
  marks: { positive: number; negative: number } | null;
  timeSec: number;
};
type StudentDetail = ResultRow & { questions: StudentQuestion[] };

// mm:ss for sub-minute precision where it matters (per-question), plain
// "Xm" for test-level averages where seconds are just noise.
function fmtTime(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")} hrs`;
}

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];
type Detail = {
  test: {
    id: string;
    name: string;
    totalMarks: number;
    durationMin: number;
    totalQuestions: number;
    orgName?: string;
    logoUrl?: string;
    watermarkUrl?: string;
    batch?: string;
  };
  overall: Overall;
  subjects: Subject[];
  topPerformers: TopPerformer[];
  distribution: DistBucket[];
  perQuestion: PerQuestion[];
  resultSheet: ResultRow[];
};
type InProgress = {
  userId: string;
  name: string;
  memberId: string;
  answered: number;
  remaining: number | null;
  updatedAt: number;
};

export default function TestAnalyticsPage() {
  const [tests, setTests] = useState<TestRow[]>([]);
  const [find, setFind] = useState("");
  const [fSubject, setFSubject] = useState("");
  const [fCategory, setFCategory] = useState("");
  const [fFrom, setFFrom] = useState("");
  const [fTo, setFTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [tab, setTab] = useState<"details" | "overview" | "questions" | "results" | "monitor">("details");
  const [inProgress, setInProgress] = useState<InProgress[]>([]);
  const [minPct, setMinPct] = useState("");
  const [maxPct, setMaxPct] = useState("");
  const [busy, setBusy] = useState(false);
  const [studentsFor, setStudentsFor] = useState<{ question: PerQuestion; kind: "correct" | "wrong" } | null>(null);
  const [solutionFor, setSolutionFor] = useState<PerQuestion | null>(null);
  // Matches legacy's "Most/Least Attempted" and "Most/Least Correct" question
  // sort (AnalyticsManager.getQuestionSetOrderQuery — sorts by attempts or
  // correct count, asc/desc). We already compute both per question, so this
  // is a pure client-side resort, no new data needed.
  const [qView, setQView] = useState<"questions" | "table">("questions");
  const [qSort, setQSort] = useState<"default" | "mostAttempted" | "leastAttempted" | "mostCorrect" | "leastCorrect">(
    "default"
  );
  const [resultView, setResultView] = useState<"overall" | "cwl">("overall");
  const [exporting, setExporting] = useState<"" | "excel" | "pdf">("");

  // Excel / PDF result sheet in the institute's printed format, for the
  // students currently listed (the Min % / Max % filter applies).
  async function downloadSheet(kind: "excel" | "pdf") {
    if (!detail) return;
    const lo = minPct === "" ? -Infinity : Number(minPct);
    const hi = maxPct === "" ? Infinity : Number(maxPct);
    const input = {
      testName: detail.test.name,
      totalMarks: detail.test.totalMarks,
      orgName: detail.test.orgName || "",
      logoUrl: detail.test.logoUrl || "",
      watermarkUrl: detail.test.watermarkUrl || "",
      batch: detail.test.batch || "",
      subjects: detail.subjects.map((x) => ({ name: x.name, totalMarks: x.totalMarks })),
      rows: detail.resultSheet.filter((r) => r.percent >= lo && r.percent <= hi),
    };
    setExporting(kind);
    try {
      if (kind === "excel") await downloadResultExcel(input);
      else await downloadResultPdf(input);
    } catch (e: any) {
      alert(`Could not prepare the ${kind === "excel" ? "Excel" : "PDF"} file: ${e?.message || e}`);
    } finally {
      setExporting("");
    }
  }
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [studentOpen, setStudentOpen] = useState(false);
  const [studentDetail, setStudentDetail] = useState<StudentDetail | null>(null);
  const [studentLoading, setStudentLoading] = useState(false);
  const isAdmin = (getSession()?.profile || "").trim().toUpperCase() === "MANAGER";

  async function openStudent(userId: string) {
    if (!selected) return;
    setStudentOpen(true);
    setStudentLoading(true);
    setStudentDetail(null);
    const d = await (
      await fetch(`/api/cmds/tests/analytics?testId=${encodeURIComponent(selected)}&userId=${encodeURIComponent(userId)}`)
    ).json();
    setStudentDetail(d.student || null);
    setStudentLoading(false);
  }

  const subjectNames = useMemo(() => {
    if (!detail) return [];
    return Array.from(new Set(detail.perQuestion.map((q) => q.section).filter(Boolean))) as string[];
  }, [detail]);

  const sortedQuestions = useMemo(() => {
    if (!detail) return [];
    const list = detail.perQuestion.filter((q) => subjectFilter === "all" || q.section === subjectFilter);
    switch (qSort) {
      case "mostAttempted":
        return list.sort((a, b) => b.attempts - a.attempts);
      case "leastAttempted":
        return list.sort((a, b) => a.attempts - b.attempts);
      case "mostCorrect":
        return list.sort((a, b) => b.correct - a.correct);
      case "leastCorrect":
        return list.sort((a, b) => a.correct - b.correct);
      default:
        return list;
    }
  }, [detail, qSort, subjectFilter]);

  useEffect(() => {
    fetch("/api/cmds/tests/analytics")
      .then((r) => r.json())
      .then((d) => {
        setTests(d.tests || []);
        // Deep link from the Program Analytics tab's "Open →" link.
        const sp = new URLSearchParams(window.location.search);
        const deepLinkId = sp.get("testId");
        if (deepLinkId) open(deepLinkId);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadMonitor(testId: string) {
    const d = await (await fetch(`/api/cmds/tests/attempts?testId=${encodeURIComponent(testId)}`)).json();
    setInProgress(d.inProgress || []);
  }

  async function open(testId: string) {
    setSelected(testId);
    setDetail(null);
    setDetailLoading(true);
    setTab("details");
    setMinPct("");
    setMaxPct("");
    setSubjectFilter("all");
    setResultView("overall");
    const d = await (await fetch(`/api/cmds/tests/analytics?testId=${encodeURIComponent(testId)}`)).json();
    setDetail(d);
    setDetailLoading(false);
    loadMonitor(testId);
  }

  // Grace marks: give (or take back) full marks for one question to everyone who
  // attempted it. Marks and ranks update straight away.
  async function toggleGrace(q: PerQuestion) {
    if (!selected) return;
    const on = !q.grace;
    const msg = on
      ? `Give grace marks for ${q.label}?\n\nEveryone who attempted it (chose any option) gets it as correct. Marks and ranks update now. You can undo this.`
      : `Take back the grace marks for ${q.label}?\n\nAnswers are marked against the answer key again.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    const r = await fetch(`/api/cmds/tests/${selected}/grace`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qId: q.qId, on }),
    }).then((x) => x.json());
    setBusy(false);
    if (r.error) return window.alert(r.error);
    const d = await (await fetch(`/api/cmds/tests/analytics?testId=${encodeURIComponent(selected)}`)).json();
    setDetail(d);
    window.alert(on ? `Done. ${r.students} student${r.students === 1 ? "" : "s"} got marks they did not have.` : `Done. ${r.students} student${r.students === 1 ? "" : "s"} went back to their real marks.`);
  }

  async function attemptAction(action: "reset" | "end", userId: string, name: string) {
    if (!selected) return;
    const verb = action === "reset" ? "reset (delete) all attempts for" : "end the in-progress test of";
    if (!window.confirm(`Are you sure you want to ${verb} ${name}?`)) return;
    setBusy(true);
    await fetch("/api/cmds/tests/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, testId: selected, userId }),
    });
    setBusy(false);
    // Refresh detail + monitor to reflect the change.
    const d = await (await fetch(`/api/cmds/tests/analytics?testId=${encodeURIComponent(selected)}`)).json();
    setDetail(d);
    loadMonitor(selected);
  }

  // Search: the test NAME must START with what is typed — "w" finds only tests
  // beginning with W (WT-19, WT-18…), "dt 65" finds DT-65…  (dashes, dots and
  // spaces are ignored, so "dt65" and "DT-65" both work). Order stays newest first.
  const norm = (s: string) => s.toLowerCase().replace(/[-_./()\[\],:]+/g, " ").replace(/\s+/g, " ").trim();
  const words = norm(find).split(" ").filter(Boolean);
  const dayStart = (d: string) => (d ? new Date(d + "T00:00:00").getTime() : 0);
  const from = dayStart(fFrom), to = fTo ? dayStart(fTo) + 864e5 - 1 : 0;
  const subjectOptions = Array.from(new Set(tests.flatMap((t) => t.subjects || []))).sort();
  const categoryOptions = Array.from(new Set(tests.map((t) => t.category || "").filter(Boolean))).sort();
  const filtering = words.length > 0 || !!fSubject || !!fCategory || !!fFrom || !!fTo;
  const squash = (s: string) => norm(s).replace(/ /g, "");
  const matched = tests.filter((t) => {
    if (words.length && !squash(t.name).startsWith(squash(find))) return false;
    if (fSubject && !(t.subjects || []).includes(fSubject)) return false;
    if (fCategory && t.category !== fCategory) return false;
    if (from && (t.date || 0) < from) return false;
    if (to && (t.date || 0) > to) return false;
    return true;
  });
  const shown = matched;
  const clearAll = () => { setFind(""); setFSubject(""); setFCategory(""); setFFrom(""); setFTo(""); };
  const fmt = (ms?: number) => (ms ? new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");

  return (
    <CmdsShell>
      <div className="mx-auto max-w-[1100px] px-8 py-6">
        <h1 className="text-2xl font-light text-slate-700">Test Analytics</h1>
        <p className="mt-1 text-sm text-slate-500">
          Overall performance, per-question analysis, and the result sheet for every test your students
          have attempted.
        </p>

        <div className="mt-6 flex gap-6">
          {/* Test list */}
          <aside className="w-[280px] shrink-0">
            <div className="rounded border border-slate-200">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Tests with attempts
              </div>
              <div className="border-b border-slate-200 p-2">
                <div className="relative">
                  <input
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                    placeholder="Search tests… e.g. WT-19, DT 65, 07.12"
                    aria-label="Search tests"
                    data-testid="test-search"
                    className="w-full rounded border border-slate-300 py-1.5 pl-3 pr-7 text-sm text-slate-700 outline-none focus:border-indigo-400"
                  />
                  {find && (
                    <button onClick={() => setFind("")} aria-label="Clear search" className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600">
                      ✕
                    </button>
                  )}
                </div>
                {!loading && tests.length > 0 && (
                  <div className="mt-2 space-y-1.5" data-testid="test-filters">
                    <div className="grid grid-cols-2 gap-1.5">
                      <select value={fSubject} onChange={(e) => setFSubject(e.target.value)} aria-label="Filter by subject" className="rounded border border-slate-300 px-1.5 py-1 text-xs text-slate-600">
                        <option value="">All subjects</option>
                        {subjectOptions.map((x) => (
                          <option key={x} value={x}>{x}</option>
                        ))}
                      </select>
                      <select value={fCategory} onChange={(e) => setFCategory(e.target.value)} aria-label="Filter by test type" className="rounded border border-slate-300 px-1.5 py-1 text-xs text-slate-600">
                        <option value="">All types</option>
                        {categoryOptions.map((x) => (
                          <option key={x} value={x}>{x}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="text-[10px] uppercase text-slate-400">
                        From
                        <input type="date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-xs normal-case text-slate-600" />
                      </label>
                      <label className="text-[10px] uppercase text-slate-400">
                        To
                        <input type="date" value={fTo} onChange={(e) => setFTo(e.target.value)} className="mt-0.5 w-full rounded border border-slate-300 px-1.5 py-1 text-xs normal-case text-slate-600" />
                      </label>
                    </div>
                  </div>
                )}
                {filtering && !loading && (
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400" data-testid="search-count">
                    <span>{shown.length} of {tests.length} test{tests.length === 1 ? "" : "s"}</span>
                    <button onClick={clearAll} className="text-indigo-600 hover:underline">Clear filters</button>
                  </div>
                )}
              </div>
              {loading ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">Loading…</div>
              ) : shown.length === 0 && tests.length > 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">No test matches these filters.</div>
              ) : tests.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  No attempts recorded yet.
                </div>
              ) : (
                <ul className="max-h-[70vh] overflow-auto">
                  {shown.map((t) => (
                    <li key={t.testId}>
                      <button
                        onClick={() => open(t.testId)}
                        className={`block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${
                          selected === t.testId ? "bg-indigo-50" : ""
                        }`}
                      >
                        <div className="text-sm font-medium text-slate-700">{t.name}</div>
                        <div className="mt-0.5 text-xs text-slate-400">
                          {t.date ? `${fmt(t.date)} · ` : ""}
                          {t.attempts} attempt{t.attempts === 1 ? "" : "s"} · {t.students} student
                          {t.students === 1 ? "" : "s"}
                        </div>
                        {(t.subjects?.length || t.category) ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {t.category && <span className="rounded bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500">{t.category}</span>}
                            {(t.subjects || []).map((x) => (
                              <span key={x} className="rounded bg-indigo-50 px-1.5 text-[10px] text-indigo-600">{x}</span>
                            ))}
                          </div>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

          {/* Detail */}
          <main className="min-w-0 flex-1">
            {!selected ? (
              <div className="rounded border border-dashed border-slate-200 py-20 text-center text-sm text-slate-400">
                Pick a test on the left to see its analytics.
              </div>
            ) : detailLoading || !detail ? (
              <div className="py-20 text-center text-sm text-slate-400">Loading analytics…</div>
            ) : (
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-slate-800">{detail.test.name}</h2>
                  <button
                    onClick={() => selected && open(selected)}
                    title="Analytics here are computed fresh from attempt records on every load — this just re-fetches."
                    className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                  >
                    ↻ Refresh
                  </button>
                </div>
                <div className="mt-4 flex gap-6 border-b border-slate-200 text-sm">
                  {(["details", "overview", "questions", "results", "monitor"] as const).map((k) => (
                    <button
                      key={k}
                      onClick={() => setTab(k)}
                      className={`-mb-px border-b-2 pb-2 capitalize ${
                        tab === k
                          ? "border-emerald-500 font-semibold text-slate-900"
                          : "border-transparent text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {k === "details"
                        ? "Test details"
                        : k === "questions"
                        ? "Per-question"
                        : k === "results"
                        ? "Result sheet"
                        : k === "monitor"
                        ? `In progress${inProgress.length ? ` (${inProgress.length})` : ""}`
                        : "Overall performance"}
                    </button>
                  ))}
                </div>

                {tab === "details" && (
                  <div className="mt-5 grid gap-6 lg:grid-cols-[240px_1fr]">
                    {/* Test summary + Leader Board (top 20), like the legacy
                        Test Details side panel. */}
                    <aside className="space-y-4">
                      <div className="rounded-lg border border-slate-200 p-4 text-sm text-slate-600">
                        <div className="flex justify-between py-0.5">
                          <span>Average score</span>
                          <b className="text-slate-800">{detail.overall.avgScore}</b>
                        </div>
                        <div className="flex justify-between py-0.5">
                          <span>Average time</span>
                          <b className="text-slate-800">{fmtTime(detail.overall.avgTimeSec)}</b>
                        </div>
                        <div className="flex justify-between py-0.5">
                          <span>Attempts</span>
                          <b className="text-slate-800">{detail.overall.attempts}</b>
                        </div>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-4">
                        <div className="flex items-baseline justify-between">
                          <h3 className="text-sm font-semibold text-slate-700">Leader Board</h3>
                          {detail.resultSheet.length > 20 && (
                            <button onClick={() => setTab("results")} className="text-xs text-blue-600 hover:underline">
                              View all
                            </button>
                          )}
                        </div>
                        {detail.resultSheet.length === 0 ? (
                          <p className="mt-2 text-xs text-slate-400">No finished attempts yet.</p>
                        ) : (
                          <ol className="mt-2 space-y-2.5">
                            {detail.resultSheet.slice(0, 20).map((r) => (
                              <li key={r.userId} className="flex gap-3 text-sm">
                                <span className="w-5 shrink-0 text-right font-semibold text-slate-500">{r.rank}.</span>
                                <div className="min-w-0">
                                  <a
                                    href={`/cmds/tests/${selected}/report?userId=${encodeURIComponent(r.userId)}`}
                                    className="block truncate text-slate-700 hover:text-blue-600 hover:underline"
                                  >
                                    {r.name}
                                  </a>
                                  <div className="text-xs text-slate-400">
                                    {r.score} marks{r.timeSec ? ` · ${fmtTime(r.timeSec)}` : ""}
                                  </div>
                                </div>
                              </li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </aside>
                    <div className="min-w-0 space-y-6">
                    <div className="grid grid-cols-3 gap-4">
                      <Stat label="Total marks" value={detail.test.totalMarks} />
                      <Stat label="Time alloted" value={`${detail.test.durationMin} min`} />
                      <Stat label="Total questions" value={detail.test.totalQuestions} />
                    </div>

                    {detail.subjects.length === 0 ? (
                      <p className="text-sm text-slate-400">No subject breakdown available for this test.</p>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {detail.subjects.map((s) => (
                          <div key={s.name} className="rounded-lg border border-slate-200 p-4">
                            <h3 className="text-sm font-semibold text-blue-700">{s.name}</h3>
                            <div className="mt-2 text-xs font-medium uppercase tracking-wide text-slate-400">
                              Format
                            </div>
                            <p className="mt-1 text-sm text-slate-600">
                              <span className="font-semibold text-slate-800">{s.questionCount}</span> Questions ·{" "}
                              <span className="font-semibold text-slate-800">{s.totalMarks}</span> Marks
                            </p>
                            <div className="mt-3 border-t border-slate-100 pt-3">
                              <div className="text-xs font-medium uppercase tracking-wide text-slate-400">
                                Curriculum
                              </div>
                              {s.topics.length === 0 ? (
                                <p className="mt-1 text-sm text-slate-400">
                                  Questions not tagged to chapters yet.{" "}
                                  <a href="/cmds/questions" className="text-blue-600 hover:underline">
                                    Tag them in Question Bank
                                  </a>{" "}
                                  to see the curriculum.
                                </p>
                              ) : (
                                <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                                  {s.topics.map((t) => (
                                    <li key={t}>{t}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    </div>
                  </div>
                )}

                {tab === "overview" && <OverviewPanel detail={detail} onSeeAll={() => setTab("results")} />}

                {tab === "questions" && (
                  <div className="mt-5">
                    <div className="flex items-center gap-4">
                      <label className="text-xs text-slate-500">
                        Filter by{" "}
                        <select
                          value={subjectFilter}
                          onChange={(e) => setSubjectFilter(e.target.value)}
                          className="ml-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 outline-none focus:border-slate-500"
                        >
                          <option value="all">All subjects</option>
                          {subjectNames.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-xs text-slate-500">
                        Sort by{" "}
                        <select
                          value={qSort}
                          onChange={(e) => setQSort(e.target.value as typeof qSort)}
                          className="ml-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 outline-none focus:border-slate-500"
                        >
                          <option value="default">Question order</option>
                          <option value="mostAttempted">Most attempted</option>
                          <option value="leastAttempted">Least attempted</option>
                          <option value="mostCorrect">Most correct</option>
                          <option value="leastCorrect">Least correct</option>
                        </select>
                      </label>
                      <div className="ml-auto inline-flex overflow-hidden rounded border border-slate-300 text-xs">
                        {(["questions", "table"] as const).map((v) => (
                          <button
                            key={v}
                            onClick={() => setQView(v)}
                            className={`px-3 py-1 ${qView === v ? "bg-slate-800 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
                          >
                            {v === "questions" ? "Question view" : "Table view"}
                          </button>
                        ))}
                      </div>
                    </div>
                    {qView === "questions" ? (
                      <div className="mt-3 space-y-3">
                        {/* option pictures at the same text size as their question */}
                        <PaperScale />
                        {sortedQuestions.length === 0 ? (
                          <p className="py-8 text-center text-sm text-slate-400">No question data.</p>
                        ) : (
                          sortedQuestions.map((q) => (
                            <QuestionAnalyticsCard
                              key={q.qId}
                              q={q}
                              onStudents={(kind) => setStudentsFor({ question: q, kind })}
                              onSolution={() => setSolutionFor(q)}
                              onGrace={() => toggleGrace(q)}
                            />
                          ))
                        )}
                      </div>
                    ) : (
                    <div className="mt-2 overflow-hidden rounded border border-slate-200">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                          <th className="px-4 py-2 font-medium">Q</th>
                          <th className="px-4 py-2 font-medium">Attempts</th>
                          <th className="px-4 py-2 font-medium">Correct</th>
                          <th className="px-4 py-2 font-medium">Incorrect</th>
                          <th className="px-4 py-2 font-medium">Partial</th>
                          <th className="px-4 py-2 font-medium">Ungraded</th>
                          <th className="px-4 py-2 font-medium">Not attempted</th>
                          <th className="px-4 py-2 font-medium">Avg time</th>
                          <th className="px-4 py-2 font-medium">% Correct</th>
                          <th className="px-4 py-2 font-medium" />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedQuestions.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="px-4 py-8 text-center text-slate-400">
                              No question data.
                            </td>
                          </tr>
                        ) : (
                          sortedQuestions.map((q) => (
                            <tr key={q.qId} className="border-b border-slate-100">
                              <td className="px-4 py-2 font-medium text-slate-700">{q.label}</td>
                              <td className="px-4 py-2 text-slate-500">{q.attempts}</td>
                              <td className="px-4 py-2">
                                {q.correctStudents.length > 0 ? (
                                  <button
                                    onClick={() => setStudentsFor({ question: q, kind: "correct" })}
                                    className="font-medium text-emerald-600 hover:underline"
                                    title="See who answered correctly, with time taken"
                                  >
                                    {q.correct}
                                  </button>
                                ) : (
                                  <span className="text-emerald-600">{q.correct}</span>
                                )}
                              </td>
                              <td className="px-4 py-2">
                                {q.wrongStudents.length > 0 ? (
                                  <button
                                    onClick={() => setStudentsFor({ question: q, kind: "wrong" })}
                                    className="font-medium text-red-500 hover:underline"
                                    title="See who answered incorrectly, with time taken"
                                  >
                                    {q.incorrect}
                                  </button>
                                ) : (
                                  <span className="text-red-500">{q.incorrect}</span>
                                )}
                              </td>
                              <td className="px-4 py-2 text-amber-600">{q.partial}</td>
                              <td className="px-4 py-2 text-slate-400">{q.ungraded}</td>
                              <td className="px-4 py-2 text-slate-400">{q.notAttempted}</td>
                              <td className="px-4 py-2 text-slate-500">{fmtTime(q.avgTimeSec)}</td>
                              <td className="px-4 py-2">
                                <div className="flex items-center gap-2">
                                  <div className="h-1.5 w-24 overflow-hidden rounded bg-slate-100">
                                    <div
                                      className="h-full bg-emerald-500"
                                      style={{ width: `${q.correctPercent}%` }}
                                    />
                                  </div>
                                  <span className="text-xs text-slate-500">{q.correctPercent}%</span>
                                </div>
                              </td>
                              <td className="px-4 py-2">
                                <button
                                  onClick={() => setSolutionFor(q)}
                                  className="text-xs text-blue-600 hover:underline"
                                >
                                  View solution
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                    </div>
                    )}
                  </div>
                )}

                {tab === "results" && (
                  <div className="mt-5">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div className="flex items-end gap-3">
                        <label className="text-xs text-slate-500">
                          View
                          <select
                            value={resultView}
                            onChange={(e) => setResultView(e.target.value as typeof resultView)}
                            className="mt-1 block rounded border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
                          >
                            <option value="overall">Overall Results</option>
                            <option value="cwl">CWL Analytics</option>
                          </select>
                        </label>
                        <label className="text-xs text-slate-500">
                          Min %
                          <input
                            type="number"
                            value={minPct}
                            onChange={(e) => setMinPct(e.target.value)}
                            placeholder="0"
                            className="mt-1 block w-20 rounded border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
                          />
                        </label>
                        <label className="text-xs text-slate-500">
                          Max %
                          <input
                            type="number"
                            value={maxPct}
                            onChange={(e) => setMaxPct(e.target.value)}
                            placeholder="100"
                            className="mt-1 block w-20 rounded border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
                          />
                        </label>
                        {(minPct || maxPct) && (
                          <button
                            onClick={() => {
                              setMinPct("");
                              setMaxPct("");
                            }}
                            className="pb-1 text-xs text-slate-400 hover:text-slate-600"
                          >
                            clear
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => downloadSheet("excel")}
                          disabled={!!exporting || detail.resultSheet.length === 0}
                          className="rounded border border-emerald-300 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                        >
                          {exporting === "excel" ? "Preparing…" : "Download Excel"}
                        </button>
                        <button
                          onClick={() => downloadSheet("pdf")}
                          disabled={!!exporting || detail.resultSheet.length === 0}
                          className="rounded border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          {exporting === "pdf" ? "Preparing…" : "Download PDF"}
                        </button>
                      </div>
                      <button
                        onClick={() => window.print()}
                        className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Print Result Sheet
                      </button>
                    </div>

                    <style>{`
                      @media print {
                        body * { visibility: hidden; }
                        #printable-result-sheet, #printable-result-sheet * { visibility: visible; }
                        #printable-result-sheet { position: absolute; top: 0; left: 0; width: 100%; }
                      }
                    `}</style>
                    <PrintableResultSheet detail={detail} />
                    <div id="result-sheet-print" className="mt-3 overflow-x-auto rounded border border-slate-200">
                      <h2 className="hidden bg-white px-4 py-3 text-lg font-semibold text-slate-800 print:block">
                        {detail.test.name} — Result Sheet
                      </h2>
                      {(() => {
                        const lo = minPct === "" ? -Infinity : Number(minPct);
                        const hi = maxPct === "" ? Infinity : Number(maxPct);
                        const rows = detail.resultSheet.filter((r) => r.percent >= lo && r.percent <= hi);
                        const subjectCols = detail.subjects.map((s) => s.name);

                        if (resultView === "cwl") {
                          return (
                            <table className="w-full min-w-[720px] text-sm">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                                  <th rowSpan={2} className="px-4 py-2 align-bottom font-medium">Rank</th>
                                  <th rowSpan={2} className="px-4 py-2 align-bottom font-medium">Student</th>
                                  <th rowSpan={2} className="px-4 py-2 align-bottom font-medium text-right">
                                    Total score
                                  </th>
                                  {subjectCols.map((s) => (
                                    <th key={s} colSpan={5} className="border-l border-slate-200 px-2 py-1 text-center font-medium text-blue-600">
                                      {s}
                                    </th>
                                  ))}
                                </tr>
                                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-400">
                                  {subjectCols.map((s) => (
                                    <Fragment key={s}>
                                      <th className="border-l border-slate-200 px-2 py-1 font-medium">Score</th>
                                      <th className="px-2 py-1 font-medium text-red-500">Rank</th>
                                      <th className="px-2 py-1 font-medium">C</th>
                                      <th className="px-2 py-1 font-medium">W</th>
                                      <th className="px-2 py-1 font-medium">L</th>
                                    </Fragment>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {rows.length === 0 ? (
                                  <tr>
                                    <td colSpan={3 + subjectCols.length * 5} className="px-4 py-8 text-center text-slate-400">
                                      No students in this range.
                                    </td>
                                  </tr>
                                ) : (
                                  rows.map((r) => (
                                    <tr key={r.userId} className="border-b border-slate-100 hover:bg-slate-50">
                                      <td className="px-4 py-2 text-slate-400">{r.rank}</td>
                                      <td className="whitespace-nowrap px-4 py-2 font-medium">
                                        <a
                                          href={`/cmds/tests/${selected}/report?userId=${encodeURIComponent(r.userId)}`}
                                          title="Open this student's full report on this test"
                                          className="text-blue-600 hover:underline print:pointer-events-none print:text-slate-700"
                                        >
                                          {r.name}
                                        </a>
                                        <button
                                          onClick={() => openStudent(r.userId)}
                                          className="ml-1.5 text-[11px] text-slate-400 hover:text-blue-600 print:hidden"
                                        >
                                          Quick view
                                        </button>
                                        {r.memberId && <span className="ml-1 text-xs text-slate-400">({r.memberId})</span>}
                                      </td>
                                      <td className="px-4 py-2 text-right font-medium text-slate-700">{r.score}</td>
                                      {subjectCols.map((s) => {
                                        const sub = r.subjects.find((x) => x.name === s);
                                        return (
                                          <Fragment key={s}>
                                            <td className="border-l border-slate-100 px-2 py-2 text-center font-medium text-slate-700">
                                              {sub?.score ?? 0}
                                            </td>
                                            <td className="px-2 py-2 text-center font-semibold text-red-500">
                                              {sub?.rank ?? "—"}
                                            </td>
                                            <td className="px-2 py-2 text-center text-emerald-600">
                                              {sub?.correct ?? 0}
                                            </td>
                                            <td className="px-2 py-2 text-center text-red-500">
                                              {sub?.wrong ?? 0}
                                            </td>
                                            <td className="px-2 py-2 text-center text-slate-400">
                                              {sub?.left ?? 0}
                                            </td>
                                          </Fragment>
                                        );
                                      })}
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          );
                        }

                        return (
                          <table className="w-full min-w-[720px] text-sm">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                                <th className="px-4 py-2 font-medium">Rank</th>
                                <th className="px-4 py-2 font-medium">Student</th>
                                <th className="px-4 py-2 font-medium">ID</th>
                                <th className="px-4 py-2 font-medium">Time taken</th>
                                {subjectCols.map((s) => (
                                  <th key={s} className="px-4 py-2 text-right font-medium text-blue-600">
                                    {s}
                                  </th>
                                ))}
                                <th className="px-4 py-2 text-right font-medium">Total score</th>
                                <th className="px-4 py-2 font-medium">%</th>
                                <th className="px-4 py-2 font-medium">Attempts</th>
                                <th className="px-4 py-2 font-medium">Last attempt</th>
                                {isAdmin && <th className="px-4 py-2 font-medium print:hidden" />}
                              </tr>
                            </thead>
                            <tbody>
                              {rows.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={8 + subjectCols.length + (isAdmin ? 1 : 0)}
                                    className="px-4 py-8 text-center text-slate-400"
                                  >
                                    No students in this range.
                                  </td>
                                </tr>
                              ) : (
                                rows.map((r) => (
                                  <tr key={r.userId} className="border-b border-slate-100 hover:bg-slate-50">
                                    <td className="px-4 py-2 text-slate-400">
                                      {r.rank} <span className="text-slate-300">/ {r.totalStudents}</span>
                                    </td>
                                    <td className="whitespace-nowrap px-4 py-2 font-medium">
                                      <a
                                        href={`/cmds/tests/${selected}/report?userId=${encodeURIComponent(r.userId)}`}
                                        title="Open this student's full report on this test"
                                        className="text-blue-600 hover:underline print:pointer-events-none print:text-slate-700"
                                      >
                                        {r.name}
                                      </a>
                                      <button
                                        onClick={() => openStudent(r.userId)}
                                        className="ml-1.5 text-[11px] text-slate-400 hover:text-blue-600 print:hidden"
                                      >
                                        Quick view
                                      </button>
                                    </td>
                                    <td className="px-4 py-2 text-slate-500">{r.memberId || "—"}</td>
                                    <td className="px-4 py-2 text-slate-500">{r.timeSec ? fmtTime(r.timeSec) : "—"}</td>
                                    {subjectCols.map((s) => {
                                      const sub = r.subjects.find((x) => x.name === s);
                                      return (
                                        <td key={s} className="px-4 py-2 text-right text-slate-600">
                                          {sub ? sub.score : "—"}
                                          {sub?.rank != null && (
                                            <span className="ml-1 text-xs font-semibold text-red-500" title={`Rank in ${s}`}>
                                              #{sub.rank}
                                            </span>
                                          )}
                                        </td>
                                      );
                                    })}
                                    <td className="px-4 py-2 text-right text-slate-700">
                                      {r.score}
                                      <span className="text-slate-400"> / {detail.test.totalMarks}</span>
                                    </td>
                                    <td className="px-4 py-2 text-slate-500">{r.percent}%</td>
                                    <td className="px-4 py-2 text-slate-500">{r.attempts}</td>
                                    <td className="px-4 py-2 text-slate-400">
                                      {r.lastAt ? new Date(r.lastAt).toLocaleString() : "—"}
                                    </td>
                                    {isAdmin && (
                                      <td className="px-4 py-2 print:hidden">
                                        <button
                                          disabled={busy}
                                          onClick={() => attemptAction("reset", r.userId, r.name)}
                                          className="rounded px-2 py-1 text-xs text-red-500 hover:bg-red-50 disabled:opacity-50"
                                          title="Delete this student's attempts so they can retake"
                                        >
                                          Reset
                                        </button>
                                      </td>
                                    )}
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {tab === "monitor" && (
                  <div className="mt-5">
                    <div className="flex items-center justify-between">
                      <p className="text-sm text-slate-500">
                        Students with a paused / in-progress attempt on this test.
                      </p>
                      <button
                        onClick={() => selected && loadMonitor(selected)}
                        className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="mt-3 overflow-hidden rounded border border-slate-200">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                            <th className="px-4 py-2 font-medium">Student</th>
                            <th className="px-4 py-2 font-medium">ID</th>
                            <th className="px-4 py-2 font-medium">Answered</th>
                            <th className="px-4 py-2 font-medium">Time left</th>
                            <th className="px-4 py-2 font-medium">Last activity</th>
                            {isAdmin && <th className="px-4 py-2 font-medium" />}
                          </tr>
                        </thead>
                        <tbody>
                          {inProgress.length === 0 ? (
                            <tr>
                              <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-400">
                                No students in progress.
                              </td>
                            </tr>
                          ) : (
                            inProgress.map((s) => (
                              <tr key={s.userId} className="border-b border-slate-100">
                                <td className="px-4 py-2 font-medium text-slate-700">{s.name}</td>
                                <td className="px-4 py-2 text-slate-500">{s.memberId || "—"}</td>
                                <td className="px-4 py-2 text-slate-500">{s.answered}</td>
                                <td className="px-4 py-2 text-slate-500">
                                  {s.remaining != null ? `${Math.round(s.remaining / 60)} min` : "—"}
                                </td>
                                <td className="px-4 py-2 text-slate-400">
                                  {s.updatedAt ? new Date(s.updatedAt).toLocaleString() : "—"}
                                </td>
                                {isAdmin && (
                                  <td className="px-4 py-2">
                                    <div className="flex gap-2">
                                      <button
                                        disabled={busy}
                                        onClick={() => attemptAction("end", s.userId, s.name)}
                                        className="rounded px-2 py-1 text-xs text-amber-600 hover:bg-amber-50 disabled:opacity-50"
                                        title="End / clear this in-progress attempt"
                                      >
                                        End
                                      </button>
                                      <button
                                        disabled={busy}
                                        onClick={() => attemptAction("reset", s.userId, s.name)}
                                        className="rounded px-2 py-1 text-xs text-red-500 hover:bg-red-50 disabled:opacity-50"
                                        title="Reset all attempts so they can retake"
                                      >
                                        Reset
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      {studentsFor && (
        <QuestionStudentsModal
          question={studentsFor.question}
          kind={studentsFor.kind}
          onClose={() => setStudentsFor(null)}
        />
      )}
      {solutionFor && <SolutionModal question={solutionFor} onClose={() => setSolutionFor(null)} />}
      {studentOpen && (
        <StudentDetailModal
          testId={selected || ""}
          loading={studentLoading}
          student={studentDetail}
          totalMarks={detail?.test.totalMarks || 0}
          onClose={() => setStudentOpen(false)}
        />
      )}
    </CmdsShell>
  );
}

// Per-student drill-down (legacy: score, right/wrong breakdown, question-by-
// question, rank) — rank here is institute-scoped, not "All India": legacy's
// real AIR is a genuine cross-institute aggregation only available for tests
// shared platform-wide via CMDS to multiple institutes, which doesn't apply
// to institute-authored tests. See app/api/cmds/tests/analytics/route.ts.
// Shareable report for parents: this test, or all the student's tests
// (progress report), as PDF / Excel / Word — lib/parentReport.
function ParentReportButtons({ userId, testId }: { userId: string; testId: string }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function run(scope: "test" | "all", kind: "pdf" | "excel" | "word") {
    setBusy(scope + kind);
    setErr("");
    try {
      const qs = new URLSearchParams({ userId });
      if (scope === "test") qs.set("testId", testId);
      const d = await (await fetch(`/api/cmds/tests/analytics/student?${qs}`)).json();
      if (d.error) throw new Error(d.error);
      const { downloadParentReport } = await import("@/lib/parentReport");
      await downloadParentReport(d, scope, kind);
    } catch (e: any) {
      setErr(e?.message || "Couldn't make the report");
    } finally {
      setBusy("");
    }
  }
  const btn = (scope: "test" | "all", kind: "pdf" | "excel" | "word", label: string) => (
    <button
      onClick={() => run(scope, kind)}
      disabled={!!busy}
      className="rounded border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
    >
      {busy === scope + kind ? "Preparing…" : label}
    </button>
  );
  return (
    <div className="mt-4 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="text-sm font-medium text-slate-700">Report for parents</div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="w-24">This test:</span>
        {btn("test", "pdf", "PDF")}
        {btn("test", "excel", "Excel")}
        {btn("test", "word", "Word")}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="w-24">All tests:</span>
        {btn("all", "pdf", "PDF")}
        {btn("all", "excel", "Excel")}
        {btn("all", "word", "Word")}
      </div>
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
    </div>
  );
}

function StudentDetailModal({
  testId,
  loading,
  student,
  totalMarks,
  onClose,
}: {
  testId: string;
  loading: boolean;
  student: StudentDetail | null;
  totalMarks: number;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading…</div>
        ) : !student ? (
          <div className="py-16 text-center text-sm text-slate-400">Couldn't load this student's attempt.</div>
        ) : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-800">{student.name}</h3>
                <p className="text-xs text-slate-400">{student.memberId}</p>
              </div>
              <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded border border-slate-200 p-3 text-center">
                <div className="text-xs text-slate-400">Score</div>
                <div className="mt-1 text-lg font-semibold text-slate-800">
                  {student.score}
                  <span className="text-sm font-normal text-slate-400">/{totalMarks}</span>
                </div>
              </div>
              <div className="rounded border border-slate-200 p-3 text-center">
                <div className="text-xs text-slate-400">Percent</div>
                <div className="mt-1 text-lg font-semibold text-slate-800">{student.percent}%</div>
              </div>
              <div className="rounded border border-slate-200 p-3 text-center">
                <div className="text-xs text-slate-400">Rank</div>
                <div className="mt-1 text-lg font-semibold text-slate-800">
                  {student.rank}
                  <span className="text-sm font-normal text-slate-400">/{student.totalStudents}</span>
                </div>
              </div>
            </div>

            <ParentReportButtons userId={student.userId} testId={testId} />
            <p className="mt-1 text-center text-[11px] text-slate-400">Rank within this institute's test-takers.</p>
            <div className="mt-2 flex justify-center gap-4">
              <a
                href={`/cmds/tests/${testId}/report?userId=${encodeURIComponent(student.userId)}`}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                Full report on this test →
              </a>
              <a
                href={`/cmds/students/analytics?userId=${encodeURIComponent(student.userId)}`}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                All tests →
              </a>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-center text-xs">
              <div>
                <span className="font-semibold text-emerald-600">
                  {student.questions.filter((q) => q.verdict === "CORRECT").length}
                </span>{" "}
                <span className="text-slate-400">correct</span>
              </div>
              <div>
                <span className="font-semibold text-red-500">
                  {student.questions.filter((q) => q.verdict === "INCORRECT").length}
                </span>{" "}
                <span className="text-slate-400">incorrect</span>
              </div>
              <div>
                <span className="font-semibold text-amber-600">
                  {student.questions.filter((q) => q.verdict === "PARTIAL").length}
                </span>{" "}
                <span className="text-slate-400">partial</span>
              </div>
            </div>

            <div className="mt-4 overflow-hidden rounded border border-slate-200">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-1.5 font-medium">Q</th>
                    <th className="px-3 py-1.5 font-medium">Result</th>
                    <th className="px-3 py-1.5 font-medium">Marks</th>
                    <th className="px-3 py-1.5 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody>
                  {student.questions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-slate-400">
                        No question data for this attempt.
                      </td>
                    </tr>
                  ) : (
                    student.questions.map((q) => (
                      <tr key={q.qId} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-1.5 font-medium text-slate-700">{q.label}</td>
                        <td className="px-3 py-1.5">
                          <span
                            className={
                              q.verdict === "CORRECT"
                                ? "text-emerald-600"
                                : q.verdict === "PARTIAL"
                                ? "text-amber-600"
                                : q.verdict === "UNGRADED"
                                ? "text-slate-400"
                                : "text-red-500"
                            }
                          >
                            {q.verdict.charAt(0) + q.verdict.slice(1).toLowerCase()}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-slate-500">
                          {q.marks ? `+${q.marks.positive} / -${q.marks.negative}` : "—"}
                        </td>
                        <td className="px-3 py-1.5 text-slate-500">{fmtTime(q.timeSec)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-5 flex justify-end">
              <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Who got a specific question right/wrong, with time taken on that question —
// legacy's "click the count, see the list + time taken" drill-down.
function QuestionStudentsModal({
  question,
  kind,
  onClose,
}: {
  question: PerQuestion;
  kind: "correct" | "wrong";
  onClose: () => void;
}) {
  const students = kind === "correct" ? question.correctStudents : question.wrongStudents;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
        <h3 className="text-lg font-semibold text-slate-800">
          {question.label} — {kind === "correct" ? "Answered correctly" : "Answered incorrectly"}
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          {students.length} student{students.length === 1 ? "" : "s"}
          {kind === "correct" ? "" : " answered incorrectly or partially"}.
        </p>
        <div className="mt-4 max-h-72 overflow-y-auto rounded border border-slate-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-1.5 font-medium">Student</th>
                <th className="px-3 py-1.5 font-medium text-right">Time taken</th>
              </tr>
            </thead>
            <tbody>
              {[...students]
                .sort((a, b) => a.timeSec - b.timeSec)
                .map((s) => (
                  <tr key={s.userId} className="border-b border-slate-50 last:border-0">
                    <td className="px-3 py-2">
                      <div className="text-slate-700">{s.name}</div>
                      {s.memberId && <div className="text-xs text-slate-400">{s.memberId}</div>}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-500">{fmtTime(s.timeSec)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <div className="mt-5 flex justify-end">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// Admin-only solution view — question content + options with the correct
// one(s) highlighted, plus this question's own stats for context. Same data
// students see post-submission via /api/tests/[id]/review, just reachable
// from the analytics screen instead of requiring the admin to take the test.
function SolutionModal({ question: q, onClose }: { question: PerQuestion; onClose: () => void }) {
  const correctSet = new Set(q.correctIndexes.map(String));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between">
          <h3 className="text-lg font-semibold text-slate-800">{q.label} — Solution</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-2 text-center text-xs">
          <div>
            <div className="font-semibold text-slate-700">{q.attempts}</div>
            <div className="text-slate-400">attempted</div>
          </div>
          <div>
            <div className="font-semibold text-emerald-600">{q.correct}</div>
            <div className="text-slate-400">correct</div>
          </div>
          <div>
            <div className="font-semibold text-red-500">{q.incorrect}</div>
            <div className="text-slate-400">incorrect</div>
          </div>
          <div>
            <div className="font-semibold text-slate-400">{q.notAttempted}</div>
            <div className="text-slate-400">skipped</div>
          </div>
          <div>
            <div className="font-semibold text-slate-700">{fmtTime(q.avgTimeSec)}</div>
            <div className="text-slate-400">avg time</div>
          </div>
        </div>

        <div className="mt-4 text-sm text-slate-800">
          {q.content ? <MathText>{q.content}</MathText> : <span className="text-slate-400">No content found.</span>}
        </div>

        <div className="mt-4 space-y-2">
          {q.options.map((opt, i) => {
            const isCorrect = correctSet.has(String(i));
            return (
              <div
                key={i}
                className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                  isCorrect ? "border-emerald-300 bg-emerald-50" : "border-slate-200"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isCorrect ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {LETTERS[i] || i + 1}
                </span>
                <span className="text-slate-700">
                  <MathText>{opt}</MathText>
                </span>
                {isCorrect && <span className="ml-auto shrink-0 text-xs font-medium text-emerald-600">Correct</span>}
              </div>
            );
          })}
          {q.options.length === 0 && (
            <p className="text-sm text-slate-400">No options found for this question.</p>
          )}
        </div>

        <div className="mt-5 flex justify-end">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function fmtDateTime(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// Legacy's "Print Result Sheet" report — a self-contained formatted sheet
// (max marks per subject, class highest/average, per-subject rank, contact
// number, start/end time) rendered off-screen and shown only under
// @media print (see the sibling <style> block's #printable-result-sheet
// selector), independent of whatever view (Overall/CWL) is on screen.
function PrintableResultSheet({ detail }: { detail: Detail }) {
  return (
    <div id="printable-result-sheet" className="hidden print:block" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
      <PrintWatermark src={detail.test.watermarkUrl || detail.test.logoUrl} />
      {detail.test.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={detail.test.logoUrl} alt="" className="mx-auto mb-2 max-h-16 object-contain" />
      )}
      <h1 className="text-center text-lg font-bold text-slate-900">{detail.test.name}</h1>
      <div className="mt-2 text-center text-xs text-slate-700">
        <p>
          Maximum Marks : {detail.test.totalMarks}
          {detail.subjects.length > 0 && (
            <>
              {" "}
              ({" "}
              {detail.subjects.map((s, i) => (
                <span key={s.name}>
                  {i > 0 ? " " : ""}
                  {s.name} : {s.totalMarks}
                </span>
              ))}
              {" )"}
            </>
          )}
        </p>
        <p>Class Highest : {detail.overall.highScore}</p>
        <p>Class Average : {detail.overall.avgScore}</p>
        <p>Rank Vs Roll Number Each subject marks and total marks</p>
      </div>
      <table className="mt-3 w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-800 text-white">
            <th className="border border-slate-400 px-2 py-1 text-left">ID NO</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Name</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Contact Number</th>
            {detail.subjects.map((s) => (
              <th key={s.name} colSpan={2} className="border border-slate-400 px-2 py-1 text-center">
                {s.name}
              </th>
            ))}
            <th className="border border-slate-400 px-2 py-1 text-center">OVERALL</th>
            <th className="border border-slate-400 px-2 py-1 text-center">Rank</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Start Time</th>
            <th className="border border-slate-400 px-2 py-1 text-left">End Time</th>
          </tr>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-0.5" colSpan={3} />
            {detail.subjects.map((s) => (
              <Fragment key={s.name}>
                <th className="border border-slate-300 px-2 py-0.5 text-center font-normal">Score</th>
                <th className="border border-slate-300 px-2 py-0.5 text-center font-normal">Rank</th>
              </Fragment>
            ))}
            <th className="border border-slate-300 px-2 py-0.5" colSpan={4} />
          </tr>
        </thead>
        <tbody>
          {detail.resultSheet.map((r) => (
            <tr key={r.userId}>
              <td className="border border-slate-300 px-2 py-1">{r.memberId || "—"}</td>
              <td className="border border-slate-300 px-2 py-1">{r.name}</td>
              <td className="border border-slate-300 px-2 py-1">{r.contactNumber || "—"}</td>
              {detail.subjects.map((s) => {
                const sub = r.subjects.find((x) => x.name === s.name);
                return (
                  <Fragment key={s.name}>
                    <td className="border border-slate-300 px-2 py-1 text-center">{sub ? sub.score : "—"}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{sub?.rank ?? "—"}</td>
                  </Fragment>
                );
              })}
              <td className="border border-slate-300 px-2 py-1 text-center">{r.score}</td>
              <td className="border border-slate-300 px-2 py-1 text-center">{r.rank}</td>
              <td className="border border-slate-300 px-2 py-1">{fmtDateTime(r.startAt)}</td>
              <td className="border border-slate-300 px-2 py-1">{fmtDateTime(r.endAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-2xl font-light text-slate-800">{value}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Overview
// Overall Performance, laid out per the data-viz method: one hero figure (the
// class average %), a KPI row, the score spread, the marks distribution,
// top performers as a meter list, and subject averages. One data hue
// (#257de0) everywhere — every chart here is a single series; hairline
// recessive grid; values in text inks; hover on every mark; nothing gated
// behind hover (every number is also printed or in the Result Sheet).
const VIZ = {
  series: "#257de0",
  seriesSoft: "#cce3fd", // sequential step 100: score-range band
  grid: "#e7e7e7",
  axis: "#c2c2c2",
  ink: "#191919",
  ink2: "#666666",
};

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function OverviewPanel({ detail, onSeeAll }: { detail: Detail; onSeeAll: () => void }) {
  const o = detail.overall;
  const total = detail.test.totalMarks || 0;
  const scores = detail.resultSheet.map((r) => r.score);
  // Subject averages: mean subject score over the class, against the subject's marks.
  const subjects = detail.subjects
    .map((s) => {
      const vals = detail.resultSheet
        .map((r) => r.subjects.find((x) => x.name === s.name)?.score)
        .filter((v): v is number => typeof v === "number");
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const high = vals.length ? Math.max(...vals) : 0;
      return { name: s.name, total: s.totalMarks, avg, high, pct: s.totalMarks ? (avg / s.totalMarks) * 100 : 0 };
    })
    .filter((s) => s.total > 0);

  if (detail.resultSheet.length === 0)
    return <p className="mt-10 text-center text-sm text-slate-400">No finished attempts yet.</p>;

  return (
    <div className="mt-5 space-y-5">
      {/* Hero + KPI row */}
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm text-slate-500">Class average</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="text-5xl font-semibold tracking-tight text-slate-900">{fmtNum(o.avgPercent)}%</span>
            <span className="text-sm text-slate-500">
              {fmtNum(o.avgScore)} of {total} marks
            </span>
          </div>
          <ScoreRange low={o.lowScore} high={o.highScore} avg={o.avgScore} total={total} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <KpiTile label="Students" value={String(o.students)} sub={o.attempts !== o.students ? `${o.attempts} attempts` : "1 attempt each"} />
          <KpiTile label="Average time" value={fmtTime(o.avgTimeSec)} sub={detail.test.durationMin ? `of ${detail.test.durationMin} min` : ""} />
          <KpiTile label="Highest" value={fmtNum(o.highScore)} sub={total ? `${fmtNum((o.highScore / total) * 100)}% of ${total}` : ""} />
          <KpiTile label="Lowest" value={fmtNum(o.lowScore)} sub={total ? `${fmtNum((o.lowScore / total) * 100)}% of ${total}` : ""} />
        </div>
      </div>

      {/* Distribution + top performers */}
      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <MarksDistribution scores={scores} avg={o.avgScore} />
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-800">Top performers</h3>
            <button onClick={onSeeAll} className="text-xs font-medium text-blue-600 hover:underline">
              All {detail.resultSheet.length} students →
            </button>
          </div>
          <ol className="mt-4 space-y-3.5">
            {detail.topPerformers.map((p, i) => (
              <li key={i}>
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="w-5 shrink-0 text-right text-xs font-semibold text-slate-400">{i + 1}</span>
                  <span className="min-w-0 truncate font-medium text-slate-800">{p.name}</span>
                  {p.memberId && <span className="hidden text-xs text-slate-400 sm:inline">{p.memberId}</span>}
                  <span className="ml-auto shrink-0 tabular-nums text-slate-800">
                    {fmtNum(p.score)}
                    <span className="ml-1.5 text-xs text-slate-500">{fmtNum(p.percent)}%</span>
                  </span>
                </div>
                <Meter pct={p.percent} className="ml-7 mt-1.5" />
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* Subject averages */}
      {subjects.length > 1 && (
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-800">Subject averages</h3>
          <p className="mt-0.5 text-xs text-slate-500">Class average in each subject, with the highest score.</p>
          <ul className="mt-4 grid gap-x-8 gap-y-4 md:grid-cols-2">
            {subjects.map((s) => (
              <li key={s.name}>
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="font-medium text-slate-800">{s.name}</span>
                  <span className="ml-auto tabular-nums text-slate-800">{fmtNum(Math.round(s.pct * 10) / 10)}%</span>
                </div>
                <Meter pct={s.pct} marker={s.total ? (s.high / s.total) * 100 : undefined} className="mt-1.5" />
                <div className="mt-1 text-xs text-slate-500">
                  avg {fmtNum(Math.round(s.avg * 10) / 10)} / {s.total} · highest {fmtNum(s.high)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function KpiTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-0.5 text-2xl font-semibold text-slate-900">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

// Meter: the fill on a lighter step of the same hue; optional tick (e.g. highest).
function Meter({ pct, marker, className = "" }: { pct: number; marker?: number; className?: string }) {
  const w = Math.max(0, Math.min(100, pct));
  return (
    <div className={`relative h-2 rounded-full ${className}`} style={{ background: VIZ.seriesSoft }}>
      <div className="h-2 rounded-full" style={{ width: `${w}%`, background: VIZ.series }} />
      {marker !== undefined && (
        <div
          className="absolute -top-1 h-4 w-0.5 rounded"
          style={{ left: `calc(${Math.max(0, Math.min(100, marker))}% - 1px)`, background: VIZ.ink }}
          title="Highest"
        />
      )}
    </div>
  );
}

// Score spread on the 0–total scale: lowest→highest band, the average marked.
function ScoreRange({ low, high, avg, total }: { low: number; high: number; avg: number; total: number }) {
  if (!total) return null;
  const at = (v: number) => `${Math.max(0, Math.min(100, (v / total) * 100))}%`;
  return (
    <div className="mt-6">
      <div className="mb-2 flex justify-between text-xs text-slate-500">
        <span>Score spread</span>
        <span>
          lowest {fmtNum(low)} · highest {fmtNum(high)}
        </span>
      </div>
      <div className="relative h-8">
        <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2" style={{ background: VIZ.axis }} />
        <div
          className="absolute top-1/2 h-3 -translate-y-1/2 rounded-full"
          style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})`, background: VIZ.seriesSoft }}
          title={`Scores ranged from ${fmtNum(low)} to ${fmtNum(high)}`}
        />
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
          style={{ left: at(avg), background: VIZ.series }}
          title={`Average ${fmtNum(avg)}`}
        />
      </div>
      <div className="relative h-4 text-[11px] tabular-nums text-slate-500">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2 font-medium text-slate-700" style={{ left: at(avg) }}>
          avg {fmtNum(avg)}
        </span>
        <span className="absolute right-0">{total}</span>
      </div>
    </div>
  );
}

// "Attempts Marks Distribution": the class's marks in 5 equal ranges (lowest to
// highest score); each column is the % of students in that range. Thin columns
// (24px), 4px rounded caps, hairline grid, value on the cap, hover tooltip.
function MarksDistribution({ scores, avg }: { scores: number[]; avg: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (scores.length === 0) return null;
  const lo = Math.floor(Math.min(...scores));
  const hi = Math.ceil(Math.max(...scores));
  const step = Math.max(1, Math.ceil((hi - lo + 1) / 5));
  const bins = Array.from({ length: 5 }, (_, i) => ({ from: lo + i * step, to: lo + (i + 1) * step - 1, n: 0 }));
  for (const sc of scores) bins[Math.min(4, Math.floor((sc - lo) / step))].n++;
  const pcts = bins.map((b) => Math.round((b.n / scores.length) * 1000) / 10);
  const top = Math.min(100, Math.max(20, Math.ceil(Math.max(...pcts) / 20) * 20));
  const W = 460, H = 290, L = 34, R = 8, T = 16, B = 34;
  const band = (W - L - R) / bins.length;
  const bw = 24;
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const ticks = Array.from({ length: top / 20 + 1 }, (_, i) => i * 20);
  const avgBin = bins.findIndex((b) => avg >= b.from && avg <= b.to + 0.999);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-slate-800">Marks distribution</h3>
        <span className="text-xs text-slate-500">% of students in each marks range</span>
      </div>
      <div className="relative mt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Marks distribution">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? VIZ.axis : VIZ.grid} strokeWidth="1" />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill={VIZ.ink2} style={{ fontVariantNumeric: "tabular-nums" }}>
                {v}%
              </text>
            </g>
          ))}
          {bins.map((b, i) => {
            const cx = L + band * i + band / 2;
            const h = Math.max(0, y(0) - y(pcts[i]));
            const r = Math.min(4, h);
            const x0 = cx - bw / 2;
            const top0 = y(pcts[i]);
            // rounded data-end, square at the baseline
            const d = h
              ? `M${x0},${y(0)} V${top0 + r} Q${x0},${top0} ${x0 + r},${top0} H${x0 + bw - r} Q${x0 + bw},${top0} ${x0 + bw},${top0 + r} V${y(0)} Z`
              : "";
            return (
              <g
                key={i}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                tabIndex={0}
                className="outline-none"
              >
                <rect x={cx - band / 2} y={T} width={band} height={H - T - B} fill="transparent" />
                {d && <path d={d} fill={VIZ.series} opacity={hover === null || hover === i ? 1 : 0.55} />}
                <text x={cx} y={top0 - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill={VIZ.ink}>
                  {pcts[i]}%
                </text>
                <text x={cx} y={H - B + 16} textAnchor="middle" fontSize="11" fill={VIZ.ink2}>
                  {b.from}–{b.to}
                </text>
                {i === avgBin && (
                  <text x={cx} y={H - 4} textAnchor="middle" fontSize="10" fill={VIZ.ink2}>
                    ▲ class average
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
            style={{ left: `${((L + band * hover + band / 2) / W) * 100}%`, top: 0 }}
          >
            <div className="text-sm font-semibold">
              {bins[hover].n} student{bins[hover].n === 1 ? "" : "s"} · {pcts[hover]}%
            </div>
            <div className="text-slate-300">
              scored {bins[hover].from} to {bins[hover].to}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Question Analytics card: the question as printed, with how the class did on
// it — correct / incorrect / partial counts (click one for the students and
// their time on it), average time, and the solution.
function QuestionAnalyticsCard({
  q,
  onStudents,
  onSolution,
  onGrace,
}: {
  q: PerQuestion;
  onStudents: (kind: "correct" | "wrong") => void;
  onSolution: () => void;
  onGrace: () => void;
}) {
  const total = q.correct + q.incorrect + q.partial + q.ungraded + q.notAttempted || 1;
  const seg = (n: number, c: string) => (n > 0 ? <div className={c} style={{ width: `${(n / total) * 100}%` }} /> : null);
  // The question takes the card's full width: it is often a picture of the
  // paper, and in a narrow column its text shrank to about 9px.
  return (
    <div className="rounded-lg border border-slate-200 p-4" data-paper-scope>
      <div className="min-w-0">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="text-sm font-semibold text-slate-700">{q.label}.</span>
          <span>
            {q.section ? `${q.section} · ` : ""}
            {q.type}
          </span>
        </div>
        <div className="paper-box mt-1">
          {q.content ? <MathText className="paper-q">{q.content}</MathText> : <span className="text-sm text-slate-400">Question text not available.</span>}
        </div>
        {q.options.length > 0 && (
          <div className="mt-2 space-y-1">
            {q.options.map((opt, i) => (
              <div
                key={i}
                className={`flex gap-2 rounded px-2 py-0.5 ${q.correctIndexes.includes(String(i)) ? "bg-emerald-50 ring-1 ring-emerald-200" : ""}`}
              >
                <span className="text-sm text-slate-400">({String.fromCharCode(97 + i)})</span>
                <MathText className="paper-opt [&_img]:mix-blend-multiply">{opt}</MathText>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-3 border-t border-slate-100 pt-3">
        <div className="flex h-3 overflow-hidden rounded bg-slate-100">
          {seg(q.correct, "bg-emerald-500")}
          {seg(q.incorrect, "bg-red-500")}
          {seg(q.partial, "bg-amber-400")}
          {seg(q.notAttempted + q.ungraded, "bg-slate-300")}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 text-xs">
          <button
            onClick={() => onStudents("correct")}
            disabled={q.correctStudents.length === 0}
            className="text-emerald-600 hover:underline disabled:no-underline"
            title="See who answered correctly, with time taken"
          >
            {q.correct} correct
          </button>
          <button
            onClick={() => onStudents("wrong")}
            disabled={q.wrongStudents.length === 0}
            className="text-red-500 hover:underline disabled:no-underline"
            title="See who answered incorrectly, with time taken"
          >
            {q.incorrect} incorrect
          </button>
          <span className="text-amber-600">{q.partial} partial</span>
          <span className="text-slate-400">{q.notAttempted} left</span>
        </div>
        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
          <span>
            {q.correctPercent}% correct · avg {fmtTime(q.avgTimeSec)}
          </span>
          <span className="flex items-center gap-3">
            <button
              onClick={onGrace}
              className={q.grace ? "rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-200" : "text-amber-700 hover:underline"}
              title="Give full marks to everyone who attempted this question"
            >
              {q.grace ? "✓ Grace given · undo" : "Give grace marks"}
            </button>
            <button onClick={onSolution} className="text-blue-600 hover:underline">
              Solution
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
