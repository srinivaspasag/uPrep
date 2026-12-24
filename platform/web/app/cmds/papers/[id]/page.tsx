"use client";

import PrintWatermark from "@/components/PrintWatermark";
import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import MathText from "@/components/MathText";
import type { Paper, PaperQuestion } from "@/lib/testPaper";
import { answerLabel, MODE_LABEL, optionLabel, type PaperMode } from "@/lib/paperExport";

// Download a test: question paper, answer key, solutions or all three — as
// PDF (this page → Print → Save as PDF), Word or Excel (lib/paperExport).
const MODES: PaperMode[] = ["question", "key", "solution", "all"];

function Question({ q, withAnswer, withSolution }: { q: PaperQuestion; withAnswer: boolean; withSolution: boolean }) {
  return (
    <li className="break-inside-avoid text-[15px] leading-relaxed">
      {q.paragraph && <MathText className="mb-1 block text-slate-600">{q.paragraph}</MathText>}
      <div className="flex gap-2">
        <span className="font-semibold">{q.n}.</span>
        <div className="min-w-0 flex-1">
          <MathText>{q.content}</MathText>
          {q.options.length > 0 && (
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 pl-1">
              {q.options.map((o, oi) => {
                const isKey = withAnswer && q.answer.includes(String(oi));
                return (
                  <div key={oi} className={`flex gap-1 ${isKey ? "font-semibold text-emerald-700" : ""}`}>
                    <span>{optionLabel(oi)}</span>
                    <MathText>{o}</MathText>
                    {isKey ? " ✓" : ""}
                  </div>
                );
              })}
            </div>
          )}
          {withAnswer && (
            <div className="mt-2 rounded bg-slate-50 p-2 text-sm print:bg-white print:p-0">
              <span className="font-semibold text-emerald-700">Answer: {answerLabel(q)}</span>
              {withSolution && q.solution && (
                <div className="mt-1 text-slate-700">
                  <span className="font-semibold">Solution: </span>
                  <MathText>{q.solution}</MathText>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function PaperPart({ paper, withAnswer, withSolution }: { paper: Paper; withAnswer: boolean; withSolution: boolean }) {
  return (
    <>
      {paper.sections.map((s, si) => (
        <div key={si} className="mt-6">
          <h2 className="mb-3 border-b border-slate-300 pb-1 text-sm font-bold uppercase tracking-wide text-slate-600">{s.name}</h2>
          <ol className="space-y-5">
            {s.questions.map((q) => (
              <Question key={q.id} q={q} withAnswer={withAnswer} withSolution={withSolution} />
            ))}
          </ol>
        </div>
      ))}
    </>
  );
}

function KeyPart({ paper }: { paper: Paper }) {
  return (
    <>
      {paper.sections.map((s, si) => (
        <div key={si} className="mt-6 break-inside-avoid">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-slate-600">{s.name}</h2>
          <div className="grid grid-cols-5 border-l border-t border-slate-300 text-sm" data-testid="key-table">
            {s.questions.map((q) => (
              <div key={q.id} className="flex border-b border-r border-slate-300">
                <span className="w-12 shrink-0 bg-slate-100 px-2 py-1 text-center font-semibold">{q.n}</span>
                <span className="flex-1 px-2 py-1 text-center">{answerLabel(q)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function PaperInner({ id }: { id: string }) {
  const params = useSearchParams();
  const m = params.get("mode");
  const mode: PaperMode = m === "solution" || m === "key" || m === "all" ? m : "question";
  const [paper, setPaper] = useState<Paper | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<"" | "word" | "excel">("");

  useEffect(() => {
    fetch(`/api/cmds/papers/${id}`)
      .then((r) => r.json())
      .then((d) => (d.error ? setErr(d.error) : setPaper(d)))
      .catch(() => setErr("Failed to load paper"));
  }, [id]);

  async function download(kind: "word" | "excel") {
    if (!paper) return;
    setBusy(kind);
    try {
      const x = await import("@/lib/paperExport");
      await (kind === "word" ? x.downloadWord(paper, mode) : x.downloadExcel(paper, mode));
    } catch (e: any) {
      setErr(`Couldn't make the file: ${e?.message || e}`);
    } finally {
      setBusy("");
    }
  }

  if (err) return <div className="p-10 text-center text-red-600">{err}</div>;
  if (!paper) return <div className="p-10 text-center text-slate-400">Loading…</div>;

  const btn = "rounded-md px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50";
  return (
    <div className="mx-auto max-w-3xl bg-white p-10 text-slate-800 print:max-w-none print:p-0">
      <PrintWatermark src={paper.org.watermarkUrl || paper.org.logoUrl} />
      <div className="mb-6 space-y-3 print:hidden" data-testid="paper-controls">
        <div className="flex flex-wrap gap-2 text-sm">
          {MODES.map((x) => (
            <a
              key={x}
              href={`?mode=${x}`}
              className={`rounded-md border px-3 py-1.5 ${mode === x ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}
            >
              {MODE_LABEL[x]}
            </a>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-slate-500">Download “{MODE_LABEL[mode]}” as</span>
          <button onClick={() => window.print()} className={`${btn} bg-slate-800 hover:bg-slate-700`}>
            PDF
          </button>
          <button onClick={() => download("word")} disabled={!!busy} className={`${btn} bg-blue-600 hover:bg-blue-700`}>
            {busy === "word" ? "Making Word…" : "Word"}
          </button>
          <button onClick={() => download("excel")} disabled={!!busy} className={`${btn} bg-emerald-600 hover:bg-emerald-700`}>
            {busy === "excel" ? "Making Excel…" : "Excel"}
          </button>
        </div>
        <p className="text-xs text-slate-400">PDF: in the print window choose “Save as PDF”. Word keeps equations editable; Excel has an Answer Key sheet.</p>
      </div>

      <div className="border-b-2 border-slate-800 pb-3 text-center">
        {paper.org.name && <div className="text-sm font-semibold uppercase tracking-wide text-slate-600">{paper.org.name}</div>}
        <h1 className="text-xl font-bold">{paper.test.name}</h1>
        <div className="mt-1 text-sm text-slate-500">
          {MODE_LABEL[mode]} · {paper.test.durationMin ? `Time: ${paper.test.durationMin} min · ` : ""}Questions: {paper.test.totalQuestions} · Total Marks:{" "}
          {paper.test.totalMarks}
        </div>
      </div>

      {mode === "question" && <PaperPart paper={paper} withAnswer={false} withSolution={false} />}
      {mode === "key" && <KeyPart paper={paper} />}
      {mode === "solution" && <PaperPart paper={paper} withAnswer withSolution />}
      {mode === "all" && (
        <>
          <PaperPart paper={paper} withAnswer={false} withSolution={false} />
          <h2 className="mt-10 break-before-page text-center text-lg font-bold">Answer Key</h2>
          <KeyPart paper={paper} />
          <h2 className="mt-10 break-before-page text-center text-lg font-bold">Solutions</h2>
          <PaperPart paper={paper} withAnswer withSolution />
        </>
      )}
    </div>
  );
}

export default function PaperPage({ params }: { params: { id: string } }) {
  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <Suspense fallback={<div className="p-10 text-center text-slate-400">Loading…</div>}>
        <PaperInner id={params.id} />
      </Suspense>
    </div>
  );
}
