"use client";

import { useMemo, useState } from "react";
import MathText from "@/components/MathText";
import PaperScale from "@/components/PaperScale";
import BigTextButton from "@/components/BigTextButton";
import type { ReportQuestion, TestReport, Verdict } from "@/lib/testReport";

// One student's report on one test (lib/testReport). Used by the institute
// (Test Analytics -> Result Sheet -> student) and by the student on their
// own result page, so both always see the same thing.

export function fmtDuration(sec: number): string {
  if (!sec) return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h ? `${h} hr` : "", m ? `${m} mins` : "", !h && s ? `${s} secs` : ""].filter(Boolean).join(" ") || `${s} secs`;
}

function fmtQTime(sec: number): string {
  if (!sec) return "—";
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")} mins`;
}

const fmtDate = (ms: number) =>
  ms ? new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

const letter = (i: number) => String.fromCharCode(97 + i);

const VERDICT_STYLE: Record<Verdict, { box: string; label: string }> = {
  CORRECT: { box: "bg-emerald-500 text-white border-emerald-500", label: "Correct" },
  INCORRECT: { box: "bg-red-500 text-white border-red-500", label: "Incorrect" },
  PARTIAL: { box: "bg-amber-400 text-white border-amber-400", label: "Partially correct" },
  UNANSWERED: { box: "bg-white text-slate-600 border-slate-300", label: "Left" },
  UNGRADED: { box: "bg-slate-400 text-white border-slate-400", label: "Pending review" },
};

// Correct / partial / incorrect / left as one horizontal bar.
function StackBar({
  correct,
  partial,
  wrong,
  left,
  numbers = false,
  height = "h-3",
}: {
  correct: number;
  partial: number;
  wrong: number;
  left: number;
  numbers?: boolean;
  height?: string;
}) {
  const total = correct + partial + wrong + left || 1;
  const parts = [
    { n: correct, c: "bg-emerald-500" },
    { n: partial, c: "bg-amber-400" },
    { n: wrong, c: "bg-red-500" },
    { n: left, c: "bg-slate-300" },
  ].filter((p) => p.n > 0);
  return (
    <div className={`flex w-full overflow-hidden rounded bg-slate-100 ${height}`}>
      {parts.map((p, i) => (
        <div
          key={i}
          className={`${p.c} flex items-center justify-center text-[11px] font-semibold text-white print:[-webkit-print-color-adjust:exact]`}
          style={{ width: `${(p.n / total) * 100}%` }}
        >
          {numbers ? p.n : ""}
        </div>
      ))}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-slate-500">
      {[
        ["bg-emerald-500", "Correct"],
        ["bg-amber-400", "Partially correct"],
        ["bg-red-500", "Incorrect"],
        ["bg-slate-300", "Left"],
      ].map(([c, l]) => (
        <span key={l} className="flex items-center gap-1.5">
          <span className={`h-3 w-3 rounded-sm ${c}`} />
          {l}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Performance

export function ReportPerformance({ report }: { report: TestReport }) {
  const o = report.overall;
  const bySection = useMemo(() => {
    const m = new Map<string, TestReport["topics"]>();
    for (const t of report.topics) m.set(t.section, [...(m.get(t.section) || []), t]);
    return Array.from(m.entries());
  }, [report.topics]);

  return (
    <div className="space-y-6 text-left">
      <div className="rounded-lg border border-slate-200 p-5">
        <div className="text-center text-xs text-slate-500">
          Test performance of <span className="font-medium text-slate-700">{report.student.name}</span>
        </div>
        <div className="mt-4 grid items-center gap-6 sm:grid-cols-[auto_1fr_auto]">
          <div className="mx-auto flex h-24 w-24 flex-col items-center justify-center rounded-full bg-amber-100 text-amber-800">
            <span className="text-xs">Rank</span>
            <span className="text-xl font-semibold">
              {o.rank}
              <span className="text-sm font-normal">/{o.totalStudents}</span>
            </span>
          </div>
          <div>
            <div className="text-xs text-slate-500">Score</div>
            <div className="flex items-center gap-3">
              <span className="text-3xl font-semibold text-blue-600">
                {o.score}
                <span className="text-lg text-slate-400">/{o.totalMarks}</span>
              </span>
              <div className="h-3 flex-1 overflow-hidden rounded bg-slate-100">
                <div className="h-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, o.percent))}%` }} />
              </div>
              <span className="text-sm text-slate-600">{o.percent}%</span>
            </div>
          </div>
          <div className="text-center sm:text-right">
            <div className="text-xs text-slate-500">Time taken</div>
            <div className="text-lg font-semibold text-blue-600">{fmtDuration(o.timeSec)}</div>
          </div>
        </div>
        <div className="mt-5">
          <div className="mb-1.5 text-sm font-medium text-slate-600">Questions</div>
          <StackBar correct={o.correct} partial={o.partial} wrong={o.wrong} left={o.left} height="h-4" />
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
            <span>
              Correct <b className="text-emerald-600">{o.correct}</b>
            </span>
            <span>
              Partially correct <b className="text-amber-600">{o.partial}</b>
            </span>
            <span>
              Incorrect <b className="text-red-600">{o.wrong}</b>
            </span>
            <span>
              Left <b className="text-slate-700">{o.left}</b>
            </span>
            {o.ungraded > 0 && (
              <span>
                Pending review <b className="text-slate-700">{o.ungraded}</b>
              </span>
            )}
            <span>
              Total questions <b className="text-slate-700">{report.test.totalQuestions}</b>
            </span>
            <span>
              Accuracy <b className="text-slate-700">{o.accuracy}%</b>
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 p-5">
        <h3 className="text-center font-semibold text-slate-700">Subject Level Analytics</h3>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Subject</th>
                <th className="px-3 py-2 font-medium">Score</th>
                <th className="w-1/5 px-3 py-2 font-medium" />
                <th className="px-3 py-2 font-medium">Questions</th>
                <th className="px-3 py-2 text-right font-medium">Rank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.sections.map((s) => (
                <tr key={s.name}>
                  <td className="py-2.5 pr-3 font-medium text-slate-700">{s.name}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-blue-600">
                    <b>{s.score}</b>/{s.totalMarks}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 flex-1 overflow-hidden rounded bg-slate-100">
                        <div className="h-full bg-emerald-500" style={{ width: `${Math.max(0, Math.min(100, s.percent))}%` }} />
                      </div>
                      <span className="w-12 text-right text-xs text-slate-500">{s.percent}%</span>
                    </div>
                  </td>
                  <td className="w-2/5 px-3 py-2.5">
                    <StackBar correct={s.correct} partial={s.partial} wrong={s.wrong} left={s.left} />
                    <div className="mt-1 text-[11px] text-slate-400">
                      {s.correct} correct · {s.wrong + s.partial} incorrect · {s.left} left
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-600">
                    {s.rank}/{o.totalStudents}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3">
          <Legend />
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 p-5">
        <h3 className="text-center font-semibold text-slate-700">Topic Level Analytics</h3>
        {report.topics.every((t) => t.name === "Other") && (
          <p className="mx-auto mt-2 max-w-xl text-center text-xs text-slate-500">
            This test&apos;s questions aren&apos;t tagged to chapters yet, so topics can&apos;t be shown. Tag the
            questions to chapters (Question Bank, or when importing) and topic-wise scores appear here.
          </p>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-xs text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-3 text-left font-medium">Topic</th>
                <th className="px-3 py-2 text-right font-medium">Score</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 text-right font-medium">Correct</th>
                <th className="px-3 py-2 text-right font-medium">Incorrect</th>
                <th className="px-3 py-2 text-right font-medium">Left</th>
              </tr>
            </thead>
            {bySection.map(([section, topics]) => (
              <tbody key={section} className="divide-y divide-slate-100">
                <tr>
                  <td colSpan={6} className="pb-1 pt-4 font-semibold text-blue-600">
                    {section}
                  </td>
                </tr>
                {topics.map((t) => (
                  <tr key={t.name}>
                    <td className="py-2 pl-4 pr-3 text-slate-700">{t.name === "Other" ? "Not tagged to a chapter" : t.name}</td>
                    <td className="px-3 py-2 text-right font-medium text-blue-600">{t.score}</td>
                    <td className="px-3 py-2 text-right text-slate-600">{t.total}</td>
                    <td className="px-3 py-2 text-right text-emerald-600">{t.correct}</td>
                    <td className="px-3 py-2 text-right text-red-600">{t.wrong}</td>
                    <td className="px-3 py-2 text-right text-slate-500">{t.left}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- Answers

function answerText(q: ReportQuestion, values: string[]): string {
  if (values.length === 0) return "—";
  if (q.type === "NUMERIC" || q.options.length === 0) return values.join(" or ");
  return values.map((v) => (/^\d+$/.test(v) ? `(${letter(Number(v))})` : v)).join(", ");
}

export function ReportAnswers({ report }: { report: TestReport }) {
  const [view, setView] = useState<"grid" | "question">("grid");
  const [section, setSection] = useState<string>("all");
  const [openSolution, setOpenSolution] = useState<Record<string, boolean>>({});
  const sections = useMemo(() => Array.from(new Set(report.questions.map((q) => q.section))), [report.questions]);
  const shown = section === "all" ? report.questions : report.questions.filter((q) => q.section === section);

  function jump(q: ReportQuestion) {
    setSection(q.section);
    setView("question");
    setTimeout(() => document.getElementById(`rq-${q.num}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  return (
    <div className="text-left">
      <div className="flex justify-center">
        <div className="inline-flex overflow-hidden rounded-md border border-slate-300 text-sm">
          {(["grid", "question"] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`px-4 py-1.5 ${view === v ? "bg-slate-800 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
            >
              {v === "grid" ? "▦ Grid View" : "☰ Question View"}
            </button>
          ))}
        </div>
      </div>

      {view === "grid" ? (
        <div className="mt-5">
          <div className="flex flex-wrap justify-center gap-4 text-xs text-slate-600">
            {(["CORRECT", "INCORRECT", "UNANSWERED", "PARTIAL", "UNGRADED"] as Verdict[])
              .filter((v) => v !== "UNGRADED" || report.questions.some((q) => q.verdict === v))
              .map((v) => (
                <span key={v} className="flex items-center gap-1.5">
                  <span className={`h-4 w-4 rounded-sm border ${VERDICT_STYLE[v].box}`} />
                  {VERDICT_STYLE[v].label}
                </span>
              ))}
          </div>
          {sections.map((s) => (
            <div key={s} className="mt-5">
              <h4 className="mb-2 text-sm font-semibold text-slate-700">{s}</h4>
              <div className="flex flex-wrap gap-2">
                {report.questions
                  .filter((q) => q.section === s)
                  .map((q) => (
                    <button
                      key={q.num}
                      onClick={() => jump(q)}
                      title={`Q${q.num}: ${VERDICT_STYLE[q.verdict].label}${q.marks ? ` (${q.marks > 0 ? "+" : ""}${q.marks})` : ""}`}
                      className={`h-9 min-w-[2.75rem] rounded border px-1.5 text-xs font-medium hover:opacity-80 ${VERDICT_STYLE[q.verdict].box}`}
                    >
                      Q{q.num}
                    </button>
                  ))}
              </div>
            </div>
          ))}
          <p className="mt-4 text-center text-xs text-slate-400">Click a question to see it with the answer and solution.</p>
        </div>
      ) : (
        <div className="mt-5">
          <div className="mb-3 flex items-center gap-2 text-sm">
            <span className="text-slate-500">Subject</span>
            <select
              value={section}
              onChange={(e) => setSection(e.target.value)}
              className="rounded-md border border-slate-300 px-2 py-1 text-sm"
            >
              <option value="all">All subjects</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <BigTextButton className="ml-auto" />
          </div>
          {/* One card per question, the question at full width: beside answer
              columns, paper pictures shrank to about 6pt on tablets. */}
          <PaperScale />
          <div className="space-y-3 text-sm">
            {shown.map((q) => (
              <div key={q.num} id={`rq-${q.num}`} data-paper-scope className="rounded-lg border border-slate-200 p-2 sm:p-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-semibold text-slate-700">Q{q.num}.</span>
                        <span>
                          {q.type} · +{q.positive}
                          {q.negative ? ` / −${q.negative}` : ""}
                        </span>
                      </div>
                      {q.content ? (
                        <div className="paper-box mt-1">
                          <MathText className="paper-q">{q.content}</MathText>
                        </div>
                      ) : (
                        <p className="mt-1 text-slate-400">Question text not available.</p>
                      )}
                      {q.options.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {q.options.map((opt, i) => {
                            const isRight = q.correct.includes(String(i));
                            const isMine = q.chosen.includes(String(i));
                            return (
                              <div
                                key={i}
                                className={`flex gap-2 rounded px-2 py-1 ${
                                  isRight ? "bg-emerald-50 ring-1 ring-emerald-300" : isMine ? "bg-red-50 ring-1 ring-red-300" : ""
                                }`}
                              >
                                <span className="text-slate-500">({letter(i)})</span>
                                <MathText className="paper-opt [&_img]:mix-blend-multiply">{opt}</MathText>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="mt-2 flex items-center justify-between">
                        <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                          {q.section}
                          {q.topic !== "Other" ? ` · ${q.topic}` : ""}
                        </span>
                        <button
                          onClick={() => setOpenSolution((m) => ({ ...m, [q.num]: !m[q.num] }))}
                          className="text-xs text-blue-600 hover:underline"
                        >
                          {openSolution[q.num] ? "Hide solution" : "Solution"}
                        </button>
                      </div>
                      {openSolution[q.num] && (
                        <div className="mt-2 rounded border border-slate-200 bg-slate-50 p-3">
                          {q.solution ? (
                            <MathText className="paper-q">{q.solution}</MathText>
                          ) : (
                            <p className="text-xs text-slate-500">
                              No worked solution added. Correct answer: <b>{answerText(q, q.correct)}</b>
                            </p>
                          )}
                        </div>
                      )}
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-center">
                  <div>
                    <div className="text-xs text-slate-500">Answer</div>
                      <span
                        className={`font-semibold ${
                          q.verdict === "CORRECT"
                            ? "text-emerald-600"
                            : q.verdict === "INCORRECT"
                            ? "text-red-600"
                            : q.verdict === "PARTIAL"
                            ? "text-amber-600"
                            : "text-slate-400"
                        }`}
                      >
                        {q.verdict === "CORRECT" ? "✓ " : q.verdict === "INCORRECT" ? "✕ " : ""}
                        {q.verdict === "UNANSWERED" ? "Left" : answerText(q, q.chosen)}
                      </span>
                      {q.marks !== 0 && (
                        <div className={`text-xs ${q.marks > 0 ? "text-emerald-600" : "text-red-600"}`}>
                          {q.marks > 0 ? `+${q.marks}` : q.marks}
                        </div>
                      )}
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Correct answer</div>
                    <div className="font-medium text-slate-700">{answerText(q, q.correct)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Time taken</div>
                    <div className="text-slate-600">{fmtQTime(q.timeSec)}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Print sheet

export function ReportSheet({ report }: { report: TestReport }) {
  const o = report.overall;
  return (
    <div className="text-left">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #student-result-sheet, #student-result-sheet * { visibility: visible; }
          #student-result-sheet { position: absolute; top: 0; left: 0; width: 100%; }
          #student-result-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <div className="mb-3 flex justify-end print:hidden">
        <button
          onClick={() => window.print()}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          🖨 Print result sheet
        </button>
      </div>
      <div id="student-result-sheet" className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">{report.test.name}</h2>
            <p className="mt-1 text-sm text-slate-500">
              Date : {fmtDate(o.endAt)} | Time Taken : {fmtDuration(o.timeSec)}
            </p>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold text-slate-800">{report.student.name}</div>
            <div className="text-sm text-slate-500">{report.student.memberId}</div>
          </div>
        </div>

        <h3 className="mt-6 font-semibold text-slate-700">Overall Summary</h3>
        <table className="mt-2 w-full border border-slate-300 text-center text-sm">
          <thead className="bg-slate-700 text-white">
            <tr>
              {["Rank", "Score", "Attempted", "Accuracy", "Percentage"].map((h) => (
                <th key={h} className="border border-slate-500 px-3 py-2 font-semibold uppercase tracking-wide">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="text-slate-800">
              <td className="border border-slate-300 px-3 pt-2.5">
                {o.rank} / {o.totalStudents}
              </td>
              <td className="border border-slate-300 px-3 pt-2.5">
                <b>{o.score}</b> / {o.totalMarks}
              </td>
              <td className="border border-slate-300 px-3 pt-2.5">
                <b>{o.attempted}</b> / {report.test.totalQuestions}
              </td>
              <td className="border border-slate-300 px-3 pt-2.5">{o.accuracy}%</td>
              <td className="border border-slate-300 px-3 pt-2.5">{o.percent}</td>
            </tr>
            <tr className="text-left text-[11px] text-slate-500">
              <td className="border border-slate-300 px-3 pb-1.5">Class average : {o.classAvg}</td>
              <td className="border border-slate-300 px-3 pb-1.5">Topper : {o.topper.score}</td>
              <td className="border border-slate-300 px-3 pb-1.5">Topper : {o.topper.attempted}</td>
              <td className="border border-slate-300 px-3 pb-1.5">Topper : {o.topper.accuracy}%</td>
              <td className="border border-slate-300 px-3 pb-1.5">Topper : {o.topper.percent}</td>
            </tr>
          </tbody>
        </table>

        <h3 className="mt-6 font-semibold text-slate-700">Sectional Summary</h3>
        <div className="mt-2 flex flex-wrap items-center gap-6">
          <table className="min-w-[520px] flex-1 border border-slate-300 text-center text-sm">
            <thead className="bg-slate-700 text-white">
              <tr>
                <th className="border border-slate-500 px-3 py-2 font-semibold">Sections</th>
                <th className="border border-slate-500 px-3 py-2 font-semibold">Score</th>
                <th className="border border-slate-500 px-3 py-2 font-semibold">Rank</th>
                <th className="w-2/5 border border-slate-500 px-3 py-2 font-semibold">Correct / Incorrect / Unattempted</th>
              </tr>
            </thead>
            <tbody>
              {[
                ...report.sections.map((s) => ({ ...s, wrongAll: s.wrong + s.partial, isTotal: false, rankText: `${s.rank}` })),
                {
                  name: "Overall Score",
                  score: o.score,
                  totalMarks: o.totalMarks,
                  correct: o.correct,
                  wrongAll: o.wrong + o.partial,
                  left: o.left,
                  isTotal: true,
                  rankText: `${o.rank}`,
                },
              ].map((s) => (
                <tr key={s.name} className={s.isTotal ? "bg-blue-50 font-semibold" : ""}>
                  <td className="border border-slate-300 px-3 py-2 text-slate-700">{s.name}</td>
                  <td className="border border-slate-300 px-3 py-2">
                    <b>{s.score}</b> / {s.totalMarks}
                  </td>
                  <td className="border border-slate-300 px-3 py-2">{s.rankText}</td>
                  <td className="border border-slate-300 p-0">
                    <StackBar correct={s.correct} partial={0} wrong={s.wrongAll} left={s.left} numbers height="h-9" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-sm text-slate-600">
            <div className="font-semibold text-slate-700">Total Questions : {report.test.totalQuestions}</div>
            {[
              ["bg-emerald-500", "Correct"],
              ["bg-red-500", "Incorrect"],
              ["bg-slate-300", "Unattempted"],
            ].map(([c, l]) => (
              <div key={l} className="mt-1.5 flex items-center gap-2">
                <span className={`h-4 w-4 rounded-sm ${c} [-webkit-print-color-adjust:exact]`} />
                {l}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// Tabs for a page that shows the whole report on its own.
export default function TestReportView({ report }: { report: TestReport }) {
  const [tab, setTab] = useState<"performance" | "answers" | "sheet">("performance");
  return (
    <div>
      <div className="mb-5 flex gap-6 border-b border-slate-200 text-sm print:hidden">
        {(
          [
            ["performance", "Performance"],
            ["answers", "Answers"],
            ["sheet", "Result Sheet"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 pb-2 ${
              tab === k ? "border-blue-600 font-medium text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === "performance" && <ReportPerformance report={report} />}
      {tab === "answers" && <ReportAnswers report={report} />}
      {tab === "sheet" && <ReportSheet report={report} />}
    </div>
  );
}
