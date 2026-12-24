"use client";

import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, type UprepSession } from "@/lib/session";
import MathText from "@/components/MathText";
import BoardPicker from "@/components/BoardPicker";
import CmdsShell from "@/components/CmdsShell";
import PictureButton, { pastePicture } from "@/components/PictureButton";
import {
  LETTERS,
  parseAnswerKey,
  parseAnswerKeySections,
  parseNumericKey,
  parseSolutions,
  sectionInfo,
  splitOptions,
  splitQuestionBlocks,
} from "@/lib/questionImport";
import { PDF_TEST_KEY, readPdfTestSettings, type PdfTestSettings } from "@/lib/pdfTest";
import ChapterSelect, { useChapterSource, useLoadChapters } from "@/components/ChapterSelect";
import { subjectFromText } from "@/lib/sectionText";

// Bulk-import many single-correct MCQs at once from a pasted question bank +
// answer key (the common coaching-institute PDF/Word format: "1] question
// text a) opt b) opt c) opt d) opt" plus a separate answer key like
// "1]c" / "1] c"). Rather than inventing a new bulk-insert backend, this
// reuses the exact same POST /api/cmds/questions single-question endpoint
// the manual "+ Add Question" form uses — one call per parsed row — so
// validation/authorship/storage shape stays identical either way.
//
// PDF/Word text extraction is unreliable for symbols and layout (fractions,
// square roots etc. often come through garbled), so this only accepts
// pasted text, not raw file upload, and always shows an editable review
// step before anything is written.

type ParsedRow = {
  num: number;
  content: string;
  options: string[];
  correctLetter: string; // "a" | "b" | "c" | "d" | ""
  solution: string;
  // Answer printed with the solution, when it disagrees with the key file.
  keyConflict: string;
  parseOk: boolean;
  raw: string;
  // Exact-picture import (PDF): "whole" = options printed inside the question
  // picture, "numerical" = no options (numerical-answer question).
  layout?: "options" | "whole" | "numerical";
  numericAnswer?: string; // numerical-answer questions: the correct value
  // Subject/section heading the question was printed under, e.g.
  // "PHYSICS - SECTION A" — shown in review, saved as subject + tag.
  section?: string;
  subject?: string; // from the paper's subject heading (PHYSICS / CHEMISTRY / …)
  chapterId?: string; // chapter picked for this question in review (overrides "tag all")
};

// Consecutive questions with the same subject heading become one section.
function sectionsFor(ids: string[], subjects: string[], fallback: string) {
  if (!subjects.some(Boolean)) return [{ name: fallback || "General", questionIds: ids }];
  const out: { name: string; questionIds: string[] }[] = [];
  ids.forEach((id, i) => {
    const name = subjects[i] || out[out.length - 1]?.name || fallback || "General";
    if (out.length && out[out.length - 1].name === name) out[out.length - 1].questionIds.push(id);
    else out.push({ name, questionIds: [id] });
  });
  return out;
}

// A field holding nothing but pictures ("![option 1](/uploads/x.png)"): shown
// as the picture itself, with the raw text only behind "Edit".
const PICTURE_ONLY = /^\s*(!\[[^\]\n]*\]\([^)\s]+\)\s*)+$/;
const rowLabel = (r: { num: number; section?: string }) => {
  const info = sectionInfo(r.section);
  return info ? `${info.label} · Q${r.num}` : `Q${r.num}`;
};

// Answer-key lookup for parsed questions. When question numbers restart in
// each section (two "Q1"s), the key is read section by section too and
// matched by position; otherwise by number as before.
function answerLookup(keyText: string, list: { num: number; section?: string }[]): (i: number) => string {
  const flat = parseAnswerKey(keyText);
  if (new Set(list.map((q) => q.num)).size === list.length) return (i) => flat[list[i].num] || "";
  const perSection = parseAnswerKeySections(keyText);
  const order: string[] = [];
  const ord = list.map((q) => {
    const k = q.section || "";
    if (!order.includes(k)) order.push(k);
    return order.indexOf(k);
  });
  return (i) => (perSection[ord[i]] || {})[list[i].num] || "";
}

// From POST /api/cmds/questions/cut (lib/pdfPictures).
type PicQuestion = {
  num: number;
  content: string;
  options: string[] | null;
  layout: "options" | "whole" | "numerical";
  note: string;
  section?: string;
  subject?: string;
};
type PicSolution = { num: number; content: string; key: string };

export default function BulkImportQuestionsPage() {
  const router = useRouter();
  const [session, setSession] = useState<UprepSession | null>(null);
  const [questionsText, setQuestionsText] = useState("");
  const [answerKeyText, setAnswerKeyText] = useState("");
  const [solutionsText, setSolutionsText] = useState("");
  const [boardIds, setBoardIds] = useState<string[]>([]);
  const [difficulty, setDifficulty] = useState("MODERATE");
  const [rows, setRows] = useState<ParsedRow[] | null>(null);
  // picture-only fields opened for text editing, keyed "row:field"
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [step, setStep] = useState<"input" | "review" | "done">("input");
  // Per-question chapter tagging in review (topic-wise analytics need it).
  const chapterSrc = useChapterSource(step === "review");
  // Create Test → "From a question paper (PDF)": every question is ticked;
  // the ticked ones become the test (lib/pdfTest).
  const [forTest, setForTest] = useState<PdfTestSettings | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set()); // by card position (numbers can restart per section)
  const [marks, setMarks] = useState({ positive: 4, negative: 1 });
  const [subjectName, setSubjectName] = useState("");
  // The subject a question's chapters come from: its paper heading, else the
  // subject picked in "Tag all imported questions".
  const rowSubject = (r: ParsedRow) => r.subject || sectionInfo(r.section)?.subject || subjectName || "";
  useLoadChapters(chapterSrc, (rows || []).map(rowSubject));
  const setSectionChapter = (section: string | undefined, chapterId: string) =>
    setRows((prev) => (prev ? prev.map((x) => ((x.section || "") === (section || "") ? { ...x, chapterId } : x)) : prev));
  const [createdTest, setCreatedTest] = useState<{ id: string; name: string; count: number } | null>(null);
  // Question Preparation: ?prep=<plan>.<part> — imported questions count
  // toward that faculty's part of the plan.
  const [prepRef, setPrepRef] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("forTest")) setForTest(readPdfTestSettings());
    setPrepRef(new URLSearchParams(window.location.search).get("prep") || "");
  }, []);
  const toggleInclude = (num: number) =>
    setExcluded((prev) => {
      const n = new Set(prev);
      if (n.has(num)) n.delete(num);
      else n.add(num);
      return n;
    });
  const [importing, setImporting] = useState(false);
  const [missingPopup, setMissingPopup] = useState(false);
  const [result, setResult] = useState<{ done: number; failed: number; errors: string[] } | null>(null);
  const [extracting, setExtracting] = useState<"questions" | "answers" | "solutions" | null>(null);
  const [extractError, setExtractError] = useState("");
  const [extractNote, setExtractNote] = useState<{ target: "questions" | "answers" | "solutions"; text: string; ok: boolean } | null>(
    null
  );
  // Exact pictures cut from the uploaded PDFs; when set they replace the
  // text boxes as the source for the review step.
  const [picQuestions, setPicQuestions] = useState<{ file: string; list: PicQuestion[]; warnings: string[]; missing: number[] } | null>(null);
  const [picSolutions, setPicSolutions] = useState<{ file: string; list: PicSolution[] } | null>(null);

  async function cutFile(file: File, target: "questions" | "solutions") {
    setExtracting(target);
    setExtractError("");
    setExtractNote(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("kind", target);
      const r = await fetch("/api/cmds/questions/cut", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok || d.error) {
        setExtractError(d.error || "Failed to read the PDF");
        return;
      }
      if (target === "questions") {
        const list: PicQuestion[] = d.questions || [];
        setPicQuestions({ file: file.name, list, warnings: d.warnings || [], missing: d.missing || [] });
        const whole = list.filter((q) => q.layout === "whole").length;
        const numerical = list.filter((q) => q.layout === "numerical").length;
        setExtractNote({
          target,
          ok: !(d.missing || []).length && !(d.warnings || []).some((w: string) => /check this question/.test(w)),
          text:
            `${list.length} questions cut from the PDF exactly as printed (equations, diagrams and tables included).` +
            (whole ? ` ${whole} kept as one picture with the options inside it.` : "") +
            (numerical ? ` ${numerical} numerical-answer (no options).` : "") +
            ((d.missing || []).length ? ` Question number(s) ${d.missing.join(", ")} not found — check the PDF.` : ""),
        });
      } else {
        const list: PicSolution[] = d.solutions || [];
        setPicSolutions({ file: file.name, list });
        setExtractNote({
          target,
          ok: true,
          text: `${list.length} solutions cut from the PDF exactly as printed; ${list.filter((x) => x.key).length} show their answer.`,
        });
      }
    } catch {
      setExtractError("Failed to read the PDF");
    } finally {
      setExtracting(null);
    }
  }

  async function extractFile(file: File, target: "questions" | "answers" | "solutions") {
    setExtracting(target);
    setExtractError("");
    setExtractNote(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch("/api/cmds/questions/extract", { method: "POST", body: form });
      const d = await r.json();
      if (!r.ok || d.error) {
        setExtractError(d.error || "Failed to read file");
        return;
      }
      if (target === "questions") setQuestionsText(d.text || "");
      else if (target === "solutions") setSolutionsText(d.text || "");
      else setAnswerKeyText(d.text || "");
      if (target === "questions" && d.pictures > 0) {
        setExtractNote({
          target,
          text: `${d.pictures} picture${d.pictures === 1 ? "" : "s"} (tables/diagrams) found in the PDF and placed in their questions — check them in the review step.${d.warning ? " Equations may still need checking." : ""}`,
          ok: true,
        });
      } else if (d.method === "vision") {
        setExtractNote({ target, text: "Transcribed with AI vision — equations should read correctly.", ok: true });
      } else if (d.warning) {
        setExtractNote({ target, text: d.warning, ok: false });
      }
    } catch {
      setExtractError("Failed to read file");
    } finally {
      setExtracting(null);
    }
  }

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/login");
      return;
    }
    setSession(s);
  }, [router]);

  function runParse() {
    setEditing({});
    if (picQuestions) {
      const keyOf = answerLookup(answerKeyText, picQuestions.list);
      const numericKey = parseNumericKey(answerKeyText);
      const sols = new Map((picSolutions?.list || []).map((x) => [x.num, x]));
      const textSols = !picSolutions && solutionsText.trim() ? parseSolutions(solutionsText) : {};
      setRows(
        picQuestions.list.map((q, qi) => {
          const sol = sols.get(q.num);
          const tsol = (textSols as any)[q.num] as { text: string; key: string } | undefined;
          const solKey = sol?.key || tsol?.key || "";
          const fromKey = keyOf(qi);
          return {
            num: q.num,
            section: q.section,
            content: q.content,
            // options printed inside the question picture: the student picks
            // the printed number
            options: q.layout === "numerical" ? [] : q.options || ["(1)", "(2)", "(3)", "(4)"],
            correctLetter: q.layout === "numerical" ? "" : fromKey || solKey,
            numericAnswer: q.layout === "numerical" ? numericKey[q.num] || "" : undefined,
            solution: sol?.content || tsol?.text || "",
            keyConflict: q.layout !== "numerical" && fromKey && solKey && solKey !== fromKey ? solKey : "",
            parseOk: true,
            raw: "",
            layout: q.layout,
            subject: q.subject || "",
          };
        })
      );
      setStep("review");
      return;
    }
    const blocks = splitQuestionBlocks(questionsText);
    const keyOfBlock = answerLookup(answerKeyText, blocks);
    const sols = solutionsText.trim() ? parseSolutions(solutionsText) : {};
    const parsed: ParsedRow[] = blocks.map((b, bi) => {
      const split = splitOptions(b.text);
      const sol = sols[b.num];
      const fromKey = keyOfBlock(bi);
      return {
        num: b.num,
        section: b.section,
        content: split?.question || b.text,
        options: split?.options || ["", "", "", ""],
        // Key file first; the answer printed with the solution fills gaps.
        correctLetter: fromKey || sol?.key || "",
        solution: sol?.text || "",
        keyConflict: fromKey && sol?.key && sol.key !== fromKey ? sol.key : "",
        parseOk: !!split,
        raw: b.text,
      };
    });
    setRows(parsed);
    setStep("review");
  }

  function updateRow(i: number, patch: Partial<ParsedRow>) {
    setRows((prev) => (prev ? prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) : prev));
  }
  function updateOption(i: number, oi: number, val: string) {
    setRows((prev) =>
      prev
        ? prev.map((r, idx) => (idx === i ? { ...r, options: r.options.map((o, k) => (k === oi ? val : o)) } : r))
        : prev
    );
  }
  function removeRow(i: number) {
    setRows((prev) => (prev ? prev.filter((_, idx) => idx !== i) : prev));
  }

  // A question needs its answer to be saved: the option letter, or the number for numerical-answer ones.
  const hasAnswer = (r: ParsedRow) => (r.layout === "numerical" ? /^-?\d+(\.\d+)?$/.test((r.numericAnswer || "").trim()) : LETTERS.indexOf((r.correctLetter || "").toLowerCase()) !== -1);
  const missingCount = rows ? (forTest ? rows.filter((_, k) => !excluded.has(k)) : rows).filter((r) => !hasAnswer(r)).length : 0;

  async function importAll() {
    if (!rows || !session) return;
    setImporting(true);
    let done = 0;
    const errors: string[] = [];
    const ids: string[] = [];
    const subjOf: string[] = []; // subject of each imported question, in order
    const todo = forTest ? rows.filter((_, k) => !excluded.has(k)) : rows;
    for (const r of todo) {
      const correctIdx = LETTERS.indexOf(r.correctLetter.toLowerCase());
      const info = sectionInfo(r.section);
      // saved with the question: subject + a section tag, so the bank can be
      // filtered and tests built section by section
      const sectionFields = info
        ? { subject: info.subject || undefined, tags: [info.section && info.label].filter(Boolean) as string[] }
        : {};
      const tag = rowLabel(r);
      const subj = r.subject || info?.subject || subjectName || "";
      if (r.layout === "numerical") {
        const v = (r.numericAnswer || "").trim();
        if (!/^-?\d+(\.\d+)?$/.test(v)) {
          errors.push(`${tag}: numerical-answer question with no numeric answer — skipped`);
          continue;
        }
        try {
          const res = await fetch("/api/cmds/questions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: session.id,
              content: r.content,
              type: "NUMERIC",
              numericAnswers: [v],
              solution: r.solution.trim() || undefined,
              difficulty,
              boardIds: r.chapterId ? [r.chapterId] : boardIds.length ? boardIds : undefined,
              ...sectionFields,
              subject: subj || undefined,
              prep: prepRef || undefined,
            }),
          });
          const d = await res.json();
          if (!res.ok || d.error) errors.push(`${tag}: ${d.error || "failed"}`);
          else {
            done++;
            if (d.id) (ids.push(d.id), subjOf.push(subj));
          }
        } catch {
          errors.push(`${tag}: network error`);
        }
        continue;
      }
      if (!r.content.trim()) {
        errors.push(`${tag}: empty question text — skipped`);
        continue;
      }
      if (r.options.some((o) => !o.trim())) {
        errors.push(`${tag}: an option is empty — skipped`);
        continue;
      }
      if (correctIdx === -1) {
        errors.push(`${tag}: no correct answer selected — skipped`);
        continue;
      }
      try {
        const res = await fetch("/api/cmds/questions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: session.id,
            content: r.content,
            type: "SCQ",
            options: r.options,
            correct: [correctIdx],
            solution: r.solution.trim() || undefined,
            difficulty,
            boardIds: r.chapterId ? [r.chapterId] : boardIds.length ? boardIds : undefined,
            ...sectionFields,
            subject: subj || undefined,
            prep: prepRef || undefined,
          }),
        });
        const d = await res.json();
        if (!res.ok || d.error) errors.push(`${tag}: ${d.error || "failed"}`);
        else {
          done++;
          if (d.id) (ids.push(d.id), subjOf.push(subj));
        }
      } catch {
        errors.push(`${tag}: network error`);
      }
    }
    if (forTest && ids.length) {
      // publish the imported questions into the gradable library, then make
      // the test from them — in the paper's order
      try {
        const pub = await fetch("/api/cmds/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids, userId: session.id }),
        }).then((r) => r.json());
        if (pub.error) throw new Error(pub.error);
        const t = await fetch("/api/cmds/tests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: forTest.name,
            code: forTest.code,
            category: forTest.category,
            durationMin: forTest.durationMin,
            password: forTest.password,
            resultVisibility: forTest.resultVisibility,
            enablePartialMarks: forTest.enablePartialMarks,
            enableSectionLocking: forTest.enableSectionLocking,
            autoResumeTest: forTest.autoResumeTest,
            folderId: forTest.folderId || undefined,
            userId: session.id,
            // one section per subject, as headed on the paper (Physics,
            // Chemistry, …); a paper without subject headings → one section
            // no subject headings and no subject chosen: the test's name
            // ("DT-44 PHY …") names the section instead of "General"
            sections: sectionsFor(ids, subjOf, subjectName || subjectFromText(forTest.name)).map((x) => ({ ...x, positive: marks.positive, negative: marks.negative })),
          }),
        }).then((r) => r.json());
        if (t.error || !t.id) throw new Error(t.error || "the test wasn't created");
        setCreatedTest({ id: t.id, name: forTest.name, count: ids.length });
        sessionStorage.removeItem(PDF_TEST_KEY);
      } catch (e: any) {
        errors.push(`Questions were imported, but the test couldn't be created: ${e?.message || e}. Create it from Create Test → Pick questions manually.`);
      }
    }
    setResult({ done, failed: todo.length - done, errors });
    setImporting(false);
    setStep("done");
  }

  return (
    <CmdsShell active="resources">
    <main className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">{forTest ? "Create Test from a Question Paper" : "Bulk Import Questions"}</h1>
          <p className="mt-1 text-slate-500">
            Upload or paste a numbered question paper (options a) b) c) d), (1)…(4) or 1)…4) — two-column PDFs are
            fine) and its answer key — review the parsed result, then import in one go.
          </p>
        </div>
        <Link href="/cmds/questions" className="text-sm text-blue-600 hover:underline">
          ← Question Bank
        </Link>
      </div>

      {forTest && step !== "done" && (
        <div className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
          Creating test <span className="font-semibold">{forTest.name}</span> ({forTest.durationMin} min). Upload the
          faculty-verified question paper with its answer key (and solutions). In the next step every question is
          ticked — untick only the ones to leave out.
        </div>
      )}

      {step === "input" && (
        <div className="mt-6 space-y-5">
          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <label className="block text-sm font-medium text-slate-700">
              Tag all imported questions to a chapter (recommended)
            </label>
            <BoardPicker selected={boardIds} onChange={setBoardIds} onSubjectChange={setSubjectName} />
          </div>

          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <label className="block text-sm font-medium text-slate-700">Difficulty (applied to the whole batch)</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="mt-2 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700"
            >
              <option value="EASY">Easy</option>
              <option value="MODERATE">Medium</option>
              <option value="TOUGH">Hard</option>
            </select>
          </div>

          {extractError && (
            <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
              {extractError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-700">Questions</label>
                <label className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100">
                  {extracting === "questions" ? "Reading…" : "Upload file (.pdf/.docx/.txt)"}
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f && /\.pdf$/i.test(f.name)) cutFile(f, "questions");
                      else if (f) {
                        setPicQuestions(null);
                        extractFile(f, "questions");
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {extractNote && extractNote.target === "questions" ? (
                <p className={`mt-1 text-xs ${extractNote.ok ? "text-emerald-600" : "text-amber-600"}`}>
                  {extractNote.text}
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-400">
                  Upload a file or paste directly, e.g. "1] The displacement... a) ... b) ... c) ... d) ..." — math
                  symbols from PDFs can come through garbled, so double-check those in the review step.
                </p>
              )}
              {picQuestions ? (
                <div className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
                  <div className="font-medium">{picQuestions.file}</div>
                  <div className="mt-1 text-xs">
                    {picQuestions.list.length} questions ready as exact pictures. They are shown in full in the review step.
                  </div>
                  {picQuestions.warnings.map((w, i) => (
                    <div key={i} className="mt-1 text-xs text-amber-700">
                      {w}
                    </div>
                  ))}
                  <button onClick={() => setPicQuestions(null)} className="mt-2 text-xs text-slate-500 underline hover:text-red-600">
                    Remove and paste text instead
                  </button>
                </div>
              ) : (
              <textarea
                value={questionsText}
                onChange={(e) => setQuestionsText(e.target.value)}
                rows={16}
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                placeholder={"1] Question text here\na) option 1\nb) option 2\nc) option 3\nd) option 4\n\n2] ..."}
              />
              )}
            </div>
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-700">Answer key / solutions</label>
                <label className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100">
                  {extracting === "answers" ? "Reading…" : "Upload file (.xlsx/.csv/.pdf/.docx/.txt)"}
                  <input
                    type="file"
                    accept=".xlsx,.csv,.pdf,.docx,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) extractFile(f, "answers");
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {extractNote && extractNote.target === "answers" ? (
                <p className={`mt-1 text-xs ${extractNote.ok ? "text-emerald-600" : "text-amber-600"}`}>
                  {extractNote.text}
                </p>
              ) : (
                <p className={`mt-1 text-xs ${answerKeyText.trim() ? "text-slate-400" : "font-medium text-amber-700"}`}>
                  {answerKeyText.trim() ? "" : "Add the answer key here too — a question can't be saved without its answer. "}
                  Upload a file or paste directly, e.g. "1] c Sol: ...", a bare list "1] c", or an Excel key (Q.No | 1-4 or
                  A-D).
                </p>
              )}
              <textarea
                value={answerKeyText}
                onChange={(e) => setAnswerKeyText(e.target.value)}
                rows={16}
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                placeholder={"1] c\n2] d\n3] c ..."}
              />
            </div>
          </div>

          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium text-slate-700">
                Solutions <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <label className="cursor-pointer rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100">
                {extracting === "solutions" ? "Reading…" : "Upload file (.pdf/.docx/.txt)"}
                <input
                  type="file"
                  accept=".pdf,.docx,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && /\.pdf$/i.test(f.name)) cutFile(f, "solutions");
                    else if (f) {
                      setPicSolutions(null);
                      extractFile(f, "solutions");
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Each solution is attached to its question, e.g. "12. [3] explanation…". The answer printed with a solution is
              checked against the answer key, and used if the key is missing.
            </p>
            {picSolutions ? (
              <div className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                <span className="font-medium">{picSolutions.file}</span> — {picSolutions.list.length} solutions ready as exact pictures.{" "}
                <button onClick={() => setPicSolutions(null)} className="text-xs text-slate-500 underline hover:text-red-600">
                  Remove
                </button>
              </div>
            ) : (
            <textarea
              value={solutionsText}
              onChange={(e) => setSolutionsText(e.target.value)}
              rows={6}
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              placeholder={"1. [2] Wombat is a marsupial…\n2. [3] …"}
            />
            )}
          </div>

          <button
            onClick={runParse}
            disabled={!questionsText.trim() && !picQuestions}
            className="rounded-md bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            Parse & Review
          </button>
        </div>
      )}

      {step === "review" && rows && (
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between rounded-md bg-blue-50 px-4 py-3 text-sm text-blue-800 ring-1 ring-blue-200">
            <span>
              Parsed {rows.length} question{rows.length === 1 ? "" : "s"} —{" "}
              {rows.filter((r) => !r.parseOk).length > 0 && (
                <span className="font-medium text-amber-700">
                  {rows.filter((r) => !r.parseOk).length} need manual fixing (options not detected).
                </span>
              )}{" "}
              {rows.filter((r) => r.correctLetter || (r.layout === "numerical" && /^-?\d+(\.\d+)?$/.test((r.numericAnswer || "").trim()))).length}/{rows.length} with answers
              {solutionsText.trim() || picSolutions ? `, ${rows.filter((r) => r.solution).length}/${rows.length} with solutions` : ""}.{" "}
              {rows.filter((r) => r.keyConflict).length > 0 && (
                <span className="font-medium text-red-700">
                  {rows.filter((r) => r.keyConflict).length} answer(s) differ between key and solutions.{" "}
                </span>
              )}
              Review everything below before importing.
            </span>
            <button onClick={() => setStep("input")} className="text-blue-700 hover:underline">
              ← Back to paste
            </button>
          </div>

          {missingCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200" data-testid="missing-answers">
              <span>
                <b>{missingCount} of {rows.length} questions have no answer.</b> A question can&apos;t be saved without its answer — upload the answer key, or type the answers below.
              </span>
              <button onClick={() => setStep("input")} className="rounded bg-red-600 px-3 py-1.5 font-medium text-white">
                Add the answer key
              </button>
            </div>
          )}

          {rows.some((r) => r.section) && (
            <div className="flex flex-wrap gap-2 text-xs">
              {Array.from(new Set(rows.map((r) => r.section || ""))).map((sec) => (
                <span key={sec} className="rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700 ring-1 ring-indigo-200">
                  {sectionInfo(sec)?.label || "No section"} · {rows.filter((r) => (r.section || "") === sec).length} questions
                </span>
              ))}
            </div>
          )}

          {forTest && (
            <div className="sticky top-0 z-10 flex flex-wrap items-center gap-4 rounded-md bg-white px-4 py-3 text-sm shadow ring-1 ring-black/5">
              <span className="font-medium text-slate-700">
                {rows.length - excluded.size} of {rows.length} questions ticked for the test
              </span>
              {rows.some((r) => r.subject || r.section) && (
                <span className="text-slate-500" data-testid="section-preview">
                  Sections:{" "}
                  {sectionsFor(
                    rows.filter((_, k) => !excluded.has(k)).map((r) => String(r.num)),
                    rows.filter((_, k) => !excluded.has(k)).map((r) => r.subject || sectionInfo(r.section)?.subject || ""),
                    subjectName
                  )
                    .map((x) => `${x.name} ${x.questionIds.length}`)
                    .join(" · ")}
                </span>
              )}
              <button onClick={() => setExcluded(new Set())} className="text-blue-600 hover:underline">
                Tick all
              </button>
              <button onClick={() => setExcluded(new Set(rows.map((_, k) => k)))} className="text-slate-500 hover:underline">
                Untick all
              </button>
              <span className="ml-auto flex items-center gap-2 text-slate-600">
                Marks: +
                <input
                  type="number"
                  min={1}
                  value={marks.positive}
                  onChange={(e) => setMarks((m) => ({ ...m, positive: Math.max(1, Number(e.target.value) || 1) }))}
                  className="w-14 rounded border border-slate-300 px-2 py-1"
                />
                −
                <input
                  type="number"
                  min={0}
                  value={marks.negative}
                  onChange={(e) => setMarks((m) => ({ ...m, negative: Math.max(0, Number(e.target.value) || 0) }))}
                  className="w-14 rounded border border-slate-300 px-2 py-1"
                />
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 rounded-md bg-indigo-50 px-4 py-2.5 text-sm text-indigo-900 ring-1 ring-indigo-100">
            <span className="font-medium">
              Chapters tagged: {rows.filter((r) => r.chapterId).length} of {rows.length}
            </span>
            <span className="text-indigo-700/80">
              — pick each question&apos;s chapter (top right of every question) so students get topic-wise analysis.
              {chapterSrc.error ? ` (${chapterSrc.error})` : ""}
            </span>
          </div>

          {rows.map((r, i) => (
            <Fragment key={i}>
            {r.section && (i === 0 || rows[i - 1].section !== r.section) && (
              <div className="pt-6">
                <h2 className="border-b-2 border-indigo-200 pb-2 text-center text-lg font-semibold tracking-wide text-indigo-800">
                  {sectionInfo(r.section)?.label}
                </h2>
                <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
                  Set one chapter for all questions in this section:
                  <ChapterSelect
                    groups={chapterSrc.groupsFor(rowSubject(r))}
                    value=""
                    placeholder="Choose chapter…"
                    onChange={(id) => id && setSectionChapter(r.section, id)}
                  />
                </div>
              </div>
            )}
            <div
              className={`rounded-xl bg-white p-5 ring-1 ${r.parseOk ? "ring-black/5" : "ring-2 ring-amber-300"} ${
                forTest && excluded.has(i) ? "opacity-50" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                {forTest ? (
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!excluded.has(i)}
                      onChange={() => toggleInclude(i)}
                      className="h-5 w-5 accent-emerald-600"
                    />
                    <span className="font-semibold text-blue-600">Q{r.num}</span>
                    {excluded.has(i) && <span className="text-xs text-slate-500">left out of the test</span>}
                  </label>
                ) : (
                  <span className="font-semibold text-blue-600">Q{r.num}</span>
                )}
                <div className="flex items-center gap-3">
                  {r.layout === "numerical" ? (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      Numerical-answer question
                    </span>
                  ) : r.layout === "whole" ? (
                    <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-700">
                      Options are inside the question picture — students pick (1)–(4)
                    </span>
                  ) : (
                    !r.parseOk && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                        Options not auto-detected — edit below
                      </span>
                    )
                  )}
                  <ChapterSelect
                    groups={chapterSrc.groupsFor(rowSubject(r))}
                    value={r.chapterId || ""}
                    onChange={(id) => updateRow(i, { chapterId: id || undefined })}
                    className="max-w-[220px]"
                  />
                  <button onClick={() => removeRow(i)} className="text-xs text-slate-400 hover:text-red-500">
                    Remove
                  </button>
                </div>
              </div>

              {PICTURE_ONLY.test(r.content) && !editing[`${i}:q`] ? (
                <div className="mt-2 rounded-md border border-slate-200 bg-white p-2">
                  <MathText>{r.content}</MathText>
                  <button
                    onClick={() => setEditing((e) => ({ ...e, [`${i}:q`]: true }))}
                    className="mt-1 text-xs text-slate-400 hover:text-blue-600"
                  >
                    Edit as text
                  </button>
                </div>
              ) : (
                <>
                  <textarea
                    value={r.content}
                    onChange={(e) => updateRow(i, { content: e.target.value })}
                    onPaste={(e) => pastePicture(e, r.content, (v) => updateRow(i, { content: v }), setExtractError)}
                    rows={2}
                    className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  {(r.content.includes("$") || r.content.includes("![")) && (
                    <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-sm text-slate-700">
                      <MathText>{r.content}</MathText>
                    </div>
                  )}
                </>
              )}
              {/* A question that is already a picture from the PDF doesn't
                  need "Add picture" — it comes back with "Edit as text". */}
              {!(PICTURE_ONLY.test(r.content) && !editing[`${i}:q`]) && (
                <div className="mt-1">
                  <PictureButton fieldRef={{ current: null }} value={r.content} onChange={(v) => updateRow(i, { content: v })} />
                </div>
              )}

              {r.layout === "numerical" && (
                <div className="mt-3 flex items-center gap-2 text-sm">
                  <label className="font-medium text-slate-600">Correct answer (number)</label>
                  <input
                    value={r.numericAnswer || ""}
                    onChange={(e) => updateRow(i, { numericAnswer: e.target.value })}
                    className="w-32 rounded-md border border-slate-300 px-2 py-1 text-sm"
                    placeholder="e.g. 267"
                  />
                  {!/^-?\d+(\.\d+)?$/.test((r.numericAnswer || "").trim()) && (
                    <span className="text-xs text-amber-600">
                      Numerical question (no options): type the answer, or add the answer key above
                      {answerKeyText.trim() ? " — the key had none for this question" : ""}.
                    </span>
                  )}
                </div>
              )}
              <div className="mt-3 space-y-2">
                {r.options.map((opt, oi) => (
                  <div key={oi} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`correct-${i}`}
                      checked={r.correctLetter === LETTERS[oi]}
                      onChange={() => updateRow(i, { correctLetter: LETTERS[oi] })}
                      className="h-4 w-4 accent-emerald-600"
                      title="Mark as correct answer"
                    />
                    <span className="w-5 text-xs font-medium text-slate-400">{LETTERS[oi]})</span>
                    <div className="flex-1">
                      {PICTURE_ONLY.test(opt) && !editing[`${i}:${oi}`] ? (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-2 py-1">
                          <MathText>{opt}</MathText>
                          <button
                            onClick={() => setEditing((e) => ({ ...e, [`${i}:${oi}`]: true }))}
                            className="shrink-0 text-xs text-slate-400 hover:text-blue-600"
                          >
                            Edit
                          </button>
                        </div>
                      ) : (
                        <>
                          <input
                            value={opt}
                            onChange={(e) => updateOption(i, oi, e.target.value)}
                            onPaste={(e) => pastePicture(e, opt, (v) => updateOption(i, oi, v), setExtractError)}
                            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                          {(opt.includes("$") || opt.includes("![")) && (
                            <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-sm text-slate-700">
                              <MathText>{opt}</MathText>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    <PictureButton compact fieldRef={{ current: null }} value={opt} onChange={(v) => updateOption(i, oi, v)} />
                  </div>
                ))}
              </div>
              {r.keyConflict && (
                <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs font-medium text-red-700 ring-1 ring-red-200">
                  Answer key says {r.correctLetter.toUpperCase()}) but the solution sheet says {r.keyConflict.toUpperCase()}) — check
                  which is right and tick it above.
                </p>
              )}
              <div className="mt-3">
                <label className="text-xs font-medium text-slate-500">Solution</label>
                {PICTURE_ONLY.test(r.solution) && !editing[`${i}:s`] ? (
                  <div className="mt-1 rounded-md border border-slate-200 bg-white p-2 text-xs">
                    <MathText>{r.solution}</MathText>
                    <button
                      type="button"
                      onClick={() => setEditing((m) => ({ ...m, [`${i}:s`]: true }))}
                      className="mt-1 text-xs text-slate-400 hover:text-blue-600"
                    >
                      Edit as text
                    </button>
                  </div>
                ) : (
                  <>
                <textarea
                  value={r.solution}
                  onChange={(e) => updateRow(i, { solution: e.target.value })}
                  onPaste={(e) => pastePicture(e, r.solution, (v) => updateRow(i, { solution: v }), setExtractError)}
                  rows={2}
                  placeholder="(no solution)"
                  className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                {r.solution.includes("![") && (
                  <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-xs text-slate-700">
                    <MathText>{r.solution}</MathText>
                  </div>
                )}
                  </>
                )}
              </div>
              {!r.correctLetter && r.layout !== "numerical" && (
                <p className="mt-2 text-xs text-amber-600">
                  No correct answer detected for this question — select one above before importing.
                </p>
              )}
            </div>
            </Fragment>
          ))}

          <div className="flex items-center gap-3">
            <button
              onClick={() => (missingCount > 0 ? setMissingPopup(true) : importAll())}
              disabled={importing || rows.length === 0 || (!!forTest && excluded.size >= rows.length)}
              className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {importing
                ? forTest
                  ? "Creating the test…"
                  : "Importing…"
                : forTest
                ? `Create test with ${rows.length - excluded.size} questions`
                : `Import ${rows.length} question${rows.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      )}

      {missingPopup && rows && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" data-testid="missing-popup">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-800">{missingCount === (forTest ? rows.length - excluded.size : rows.length) ? "No answers found" : "Some questions have no answer"}</h3>
            <p className="mt-2 text-sm text-slate-600">
              {missingCount} of {forTest ? rows.length - excluded.size : rows.length} questions have no answer, and a question can&apos;t be saved without one. They will be skipped.
              Upload the answer key (the &quot;Answer key / solutions&quot; box) or type the answers, then import.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                onClick={() => {
                  setMissingPopup(false);
                  setStep("input");
                }}
                className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white"
                data-testid="popup-add-key"
              >
                Add the answer key
              </button>
              {missingCount < (forTest ? rows.length - excluded.size : rows.length) && (
                <button
                  onClick={() => {
                    setMissingPopup(false);
                    importAll();
                  }}
                  className="rounded px-4 py-2 text-sm text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  Import only those with answers
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <div className="mt-6 rounded-xl bg-white p-8 text-center ring-1 ring-black/5">
          <div className="text-4xl">{result.failed === 0 && (!forTest || createdTest) ? "✅" : "⚠️"}</div>
          <h2 className="mt-3 text-xl font-semibold text-slate-800">
            {createdTest
              ? `Test "${createdTest.name}" created with ${createdTest.count} questions`
              : `Imported ${result.done} of ${result.done + result.failed}`}
          </h2>
          {createdTest && (
            <p className="mt-2 text-sm text-slate-500">
              Next: add it to a section and make it visible to students (Resources → the test&apos;s ⋯ menu), or{" "}
              <Link href={`/cmds/tests/${createdTest.id}/edit`} className="text-blue-600 hover:underline">
                open the test
              </Link>
              .
            </p>
          )}
          {prepRef && (
            <p className="mt-2 text-sm text-slate-500">
              These questions count toward your part of the plan.{" "}
              <Link href={`/cmds/prep/${prepRef.split(".")[0]}`} className="text-blue-600 hover:underline">
                Back to the plan
              </Link>
            </p>
          )}
          {result.errors.length > 0 && (
            <div className="mx-auto mt-4 max-w-md rounded-md bg-red-50 p-3 text-left text-xs text-red-700 ring-1 ring-red-200">
              {result.errors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          )}
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/cmds/questions"
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Go to Question Bank
            </Link>
            <button
              onClick={() => {
                setStep("input");
                setRows(null);
                setResult(null);
                setQuestionsText("");
                setAnswerKeyText("");
              }}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
            >
              Import more
            </button>
          </div>
        </div>
      )}
    </main>
    </CmdsShell>
  );
}
