"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, type UprepSession } from "@/lib/session";
import MathText from "@/components/MathText";
import PictureButton, { pastePicture } from "@/components/PictureButton";
import PictureOnly, { isPictureOnly, useEditing } from "@/components/PictureOnly";
import BoardPicker from "@/components/BoardPicker";
import EquationToolbar from "@/components/EquationToolbar";

type QType = "SCQ" | "MCQ" | "NUMERIC" | "SUBJECTIVE" | "MATRIX" | "PARA";

const TYPES: { k: QType; label: string; hint: string }[] = [
  { k: "SCQ", label: "Single correct", hint: "One right option" },
  { k: "MCQ", label: "Multiple correct", hint: "One or more right options" },
  { k: "NUMERIC", label: "Numeric", hint: "Answer is a number" },
  { k: "SUBJECTIVE", label: "Subjective", hint: "Free text, graded manually" },
  { k: "MATRIX", label: "Matrix match", hint: "Match List A to List B" },
  { k: "PARA", label: "Comprehension", hint: "Passage + single-correct" },
];

const hasOptions = (t: QType) => t === "SCQ" || t === "MCQ" || t === "PARA";

// Shared by both /cmds/questions/new (create, questionId undefined) and
// /cmds/questions/[id]/edit (edit, questionId set) — item #6 on the tracked
// issue list ("Question edit option") found there was no edit path at all,
// only creation. Rather than fork a second ~400-line form that would drift
// out of sync with this one, both routes render this same component.
// Where Save/Cancel return to. Opened from a test's Edit page the editor
// gets ?back=/cmds/tests/<id>/edit so the admin lands back on that test, not
// the whole question bank. CMDS paths only (never an absolute URL).
function backPath(): string {
  if (typeof window === "undefined") return "/cmds/questions";
  const b = new URLSearchParams(window.location.search).get("back") || "";
  return b.startsWith("/cmds/") && !b.startsWith("//") && !b.includes("\\") ? b : "/cmds/questions";
}

export default function QuestionForm({ questionId }: { questionId?: string }) {
  const router = useRouter();
  const isEdit = !!questionId;
  const [back, setBack] = useState("/cmds/questions");
  useEffect(() => setBack(backPath()), []);
  const [session, setSession] = useState<UprepSession | null>(null);
  const [content, setContent] = useState("");
  const [lockedBy, setLockedBy] = useState<string[]>([]);
  const editing = useEditing();
  const [type, setType] = useState<QType>("SCQ");
  const [options, setOptions] = useState<string[]>(["", "", "", ""]);
  const [correct, setCorrect] = useState<number[]>([]);
  // Single-correct question with more than one accepted answer ("B or C").
  const [acceptAny, setAcceptAny] = useState(false);
  const [numeric, setNumeric] = useState("");
  const [paragraph, setParagraph] = useState("");
  const [matrixPairs, setMatrixPairs] = useState("");
  const [solution, setSolution] = useState("");
  const [difficulty, setDifficulty] = useState("EASY");
  const [subject, setSubject] = useState("");
  const [tags, setTags] = useState("");
  const [boardIds, setBoardIds] = useState<string[]>([]);
  const [published, setPublished] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [error, setError] = useState("");
  const questionRef = useRef<HTMLTextAreaElement>(null);
  const solutionRef = useRef<HTMLTextAreaElement>(null);
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [activeOption, setActiveOption] = useState(0);

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/login");
      return;
    }
    setSession(s);
  }, [router]);

  useEffect(() => {
    if (!questionId) return;
    fetch(`/api/cmds/questions/${questionId}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setError(d.error);
          return;
        }
        const q = d.question;
        setType(q.type);
        setContent(q.content || "");
        setParagraph(q.paragraph || "");
        setOptions(q.options && q.options.length ? q.options : ["", "", "", ""]);
        setCorrect(Array.isArray(q.correct) ? q.correct : []);
        setAcceptAny(q.type === "SCQ" && Array.isArray(q.correct) && q.correct.length > 1);
        setNumeric((q.numericAnswers || []).join(", "));
        setMatrixPairs((q.matrixPairs || []).join(", "));
        setSolution(q.solution || "");
        setDifficulty(q.difficulty || "EASY");
        setSubject(q.subject || "");
        setTags((q.tags || []).join(", "));
        setBoardIds(q.boardIds || []);
        setPublished(!!q.published);
        setLockedBy(d.lockedForYou ? d.lockedBy || [] : []);
      })
      .catch(() => setError("Failed to load question"))
      .finally(() => setLoading(false));
  }, [questionId]);

  function setOption(i: number, val: string) {
    setOptions((prev) => prev.map((o, idx) => (idx === i ? val : o)));
  }
  function addOption() {
    setOptions((prev) => [...prev, ""]);
  }
  function removeOption(i: number) {
    setOptions((prev) => prev.filter((_, idx) => idx !== i));
    setCorrect((prev) => prev.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)));
  }
  function toggleCorrect(i: number) {
    if (type === "MCQ" || (type === "SCQ" && acceptAny)) setCorrect((prev) => (prev.includes(i) ? prev.filter((c) => c !== i) : [...prev, i]));
    else setCorrect([i]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!content.trim()) return setError("Enter the question text.");

    const payload: any = {
      userId: session?.id,
      content: content.trim(),
      type,
      difficulty,
      subject: subject.trim(),
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      solution: solution.trim(),
      boardIds,
      prep: !isEdit ? new URLSearchParams(window.location.search).get("prep") || undefined : undefined,
    };

    if (hasOptions(type)) {
      const clean = options.map((o) => o.trim());
      if (clean.filter(Boolean).length < 2) return setError("Add at least 2 options.");
      if (clean.some((o) => !o)) return setError("Fill in every option (or remove blanks).");
      if (correct.length < 1) return setError("Mark the correct answer.");
      payload.options = clean;
      payload.correct = correct;
      if (type === "SCQ" && acceptAny) payload.acceptAny = true;
      if (type === "PARA") payload.paragraph = paragraph.trim();
    } else if (type === "NUMERIC") {
      const nums = numeric.split(",").map((n) => n.trim()).filter(Boolean);
      if (nums.length === 0) return setError("Enter at least one numeric answer.");
      payload.numericAnswers = nums;
    } else if (type === "MATRIX") {
      const clean = options.map((o) => o.trim()).filter(Boolean);
      if (clean.length < 2) return setError("Add the match items.");
      payload.options = clean;
      payload.matrixPairs = matrixPairs.split(",").map((p) => p.trim()).filter(Boolean);
    }

    setSaving(true);
    try {
      const r = await fetch(isEdit ? `/api/cmds/questions/${questionId}` : "/api/cmds/questions", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(d.message || d.error || "Failed to save question.");
        setSaving(false);
        return;
      }
      const n = d.regraded?.students || 0;
      if (n) window.alert(`Saved. Marks updated for ${n} student${n === 1 ? "" : "s"} who had already answered.`);
      router.push(backPath());
    } catch {
      setError("Failed to save question.");
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-400">Loading…</div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 font-bold text-white">
              C
            </div>
            <span className="font-semibold text-slate-800">UPrep CMDS</span>
          </div>
          <Link href={back} className="text-sm text-blue-600 hover:underline">
            {back.startsWith("/cmds/tests/") ? "← Back to test" : back.startsWith("/cmds/prep") ? "← Back to my question work" : "← Questions"}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-semibold text-slate-800">{isEdit ? "Edit Question" : "Add Question"}</h1>
        <p className="mt-1 text-slate-500">
          Supports LaTeX — wrap math in <code className="rounded bg-slate-100 px-1">$...$</code> for
          inline or <code className="rounded bg-slate-100 px-1">$$...$$</code> for block.
        </p>
        {lockedBy.length > 0 && (
          <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
            🔒 This question is in a published test ({lockedBy.join(", ")}), so it can only be changed by the institute
            admin.
          </p>
        )}
        {isEdit && published && lockedBy.length === 0 && (
          <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-700 ring-1 ring-amber-200">
            This question is published — saving changes updates it immediately. If the correct answer changes, marks
            of students who already took a test with it are updated too.
          </p>
        )}

        <form onSubmit={submit} className="mt-6 space-y-6">
          {/* Type selector */}
          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <label className="block text-sm font-medium text-slate-700">Question type</label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TYPES.map((t) => (
                <button
                  key={t.k}
                  type="button"
                  onClick={() => {
                    setType(t.k);
                    setCorrect([]);
                  }}
                  className={`rounded-md border px-3 py-2 text-left text-sm ${
                    type === t.k
                      ? "border-blue-500 bg-blue-50 text-blue-700"
                      : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <div className="font-medium">{t.label}</div>
                  <div className="text-xs text-slate-400">{t.hint}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Passage for comprehension */}
          {type === "PARA" && (
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <label className="block text-sm font-medium text-slate-700">Comprehension passage</label>
              <textarea
                value={paragraph}
                onChange={(e) => setParagraph(e.target.value)}
                rows={4}
                placeholder="Enter the passage students read before answering…"
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Question text + preview */}
          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <label className="block text-sm font-medium text-slate-700">Question</label>
            <div className="flex flex-wrap items-center gap-2">
              <EquationToolbar textareaRef={questionRef} value={content} onChange={setContent} />
              <PictureButton fieldRef={questionRef} value={content} onChange={setContent} />
            </div>
            {isPictureOnly(content) && !editing.isOpen("q") ? (
              <PictureOnly className="mt-2 text-sm" value={content} onEdit={() => editing.openField("q")} />
            ) : (
              <>
            <textarea
              ref={questionRef}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onPaste={(e) => pastePicture(e, content, setContent, setError)}
              rows={3}
              placeholder="e.g. Find $\int_0^1 x^2\,dx$"
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {content.trim() && (
              <div className="mt-2 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
                <span className="text-xs text-slate-400">Preview: </span>
                <MathText>{content}</MathText>
              </div>
            )}
              </>
            )}

            <div className="mt-4 flex flex-wrap gap-6">
              <div>
                <label className="block text-sm font-medium text-slate-700">Difficulty</label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
                >
                  <option value="EASY">Easy</option>
                  <option value="MODERATE">Moderate</option>
                  <option value="TOUGH">Tough</option>
                </select>
              </div>
              <div className="flex-1">
                <label className="block text-sm font-medium text-slate-700">Tags (comma-separated)</label>
                <input
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="calculus, integration"
                  className="mt-2 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
                />
              </div>
            </div>

            <div className="mt-4">
              <BoardPicker selected={boardIds} onChange={setBoardIds} onSubjectChange={setSubject} />
              {subject && (
                <p className="mt-1 text-xs text-slate-400">
                  Subject: <span className="font-medium text-slate-600">{subject}</span> — derived from the
                  chapter(s) tagged above, so it can't get out of sync with the Board Tree.
                </p>
              )}
            </div>
          </div>

          {/* Options (SCQ/MCQ/PARA) */}
          {hasOptions(type) && (
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-700">
                  Options{" "}
                  <span className="text-slate-400">
                    (mark the correct {type === "MCQ" ? "answers" : "answer"})
                  </span>
                </label>
                {type === "SCQ" && (
                  <label className="mr-4 flex items-center gap-1.5 text-xs text-slate-600" title="A student who picks any one of the ticked options gets full marks">
                    <input
                      type="checkbox"
                      checked={acceptAny}
                      onChange={(e) => {
                        setAcceptAny(e.target.checked);
                        if (!e.target.checked) setCorrect((c) => c.slice(0, 1));
                      }}
                    />
                    Accept more than one answer (e.g. B or C)
                  </label>
                )}
                <button type="button" onClick={addOption} className="text-sm text-blue-600 hover:underline">
                  + Add option
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-400">
                Symbols insert into whichever option you clicked into last (Option {activeOption + 1} now).
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <EquationToolbar
                  textareaRef={{ current: optionRefs.current[activeOption] ?? null }}
                  value={options[activeOption] || ""}
                  onChange={(v) => setOption(activeOption, v)}
                />
                <PictureButton
                  fieldRef={{ current: optionRefs.current[activeOption] ?? null }}
                  value={options[activeOption] || ""}
                  onChange={(v) => setOption(activeOption, v)}
                />
                <span className="text-xs text-slate-400">adds to option {activeOption + 1}</span>
              </div>
              <div className="mt-3 space-y-2">
                {options.map((opt, i) => (
                  <div key={i}>
                    <div className="flex items-center gap-3">
                      <input
                        type={type === "MCQ" || (type === "SCQ" && acceptAny) ? "checkbox" : "radio"}
                        name="correct"
                        checked={correct.includes(i)}
                        onChange={() => toggleCorrect(i)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      {isPictureOnly(opt) && !editing.isOpen(`o${i}`) ? (
                        <PictureOnly className="flex-1 text-sm" value={opt} onEdit={() => editing.openField(`o${i}`)} />
                      ) : (
                      <input
                        ref={(el) => {
                          optionRefs.current[i] = el;
                        }}
                        value={opt}
                        onChange={(e) => setOption(i, e.target.value)}
                        onFocus={() => setActiveOption(i)}
                        onPaste={(e) => pastePicture(e, opt, (v) => setOption(i, v), setError)}
                        placeholder={`Option ${i + 1}`}
                        className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      )}
                      {options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeOption(i)}
                          className="text-slate-400 hover:text-red-500"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                    {(opt.includes("$") || opt.includes("![")) && !(isPictureOnly(opt) && !editing.isOpen(`o${i}`)) && (
                      <div className="ml-7 mt-1 rounded bg-slate-50 px-2 py-1 text-sm text-slate-700">
                        <MathText>{opt}</MathText>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Numeric */}
          {type === "NUMERIC" && (
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <label className="block text-sm font-medium text-slate-700">
                Accepted answers <span className="text-slate-400">(comma-separated)</span>
              </label>
              <input
                value={numeric}
                onChange={(e) => setNumeric(e.target.value)}
                placeholder="e.g. 3.14, 3.142"
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Matrix */}
          {type === "MATRIX" && (
            <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
              <label className="block text-sm font-medium text-slate-700">Match items (one per line)</label>
              <textarea
                value={options.join("\n")}
                onChange={(e) => setOptions(e.target.value.split("\n"))}
                rows={4}
                placeholder={"A. Newton\nB. Pascal\n1. Force\n2. Pressure"}
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <label className="mt-3 block text-sm font-medium text-slate-700">
                Correct pairs <span className="text-slate-400">(comma-separated, e.g. A-1, B-2)</span>
              </label>
              <input
                value={matrixPairs}
                onChange={(e) => setMatrixPairs(e.target.value)}
                placeholder="A-1, B-2"
                className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          {type === "SUBJECTIVE" && (
            <div className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-700 ring-1 ring-amber-200">
              Subjective questions are stored for <span className="font-medium">manual grading</span> —
              students submit free text and a teacher scores it.
            </div>
          )}

          {/* Solution editor */}
          <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
            <label className="block text-sm font-medium text-slate-700">
              Solution / explanation <span className="text-slate-400">(shown after attempt)</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <EquationToolbar textareaRef={solutionRef} value={solution} onChange={setSolution} />
              <PictureButton fieldRef={solutionRef} value={solution} onChange={setSolution} />
            </div>
            {isPictureOnly(solution) && !editing.isOpen("s") ? (
              <PictureOnly className="mt-2 text-sm" value={solution} onEdit={() => editing.openField("s")} />
            ) : (
              <>
            <textarea
              ref={solutionRef}
              value={solution}
              onChange={(e) => setSolution(e.target.value)}
              onPaste={(e) => pastePicture(e, solution, setSolution, setError)}
              rows={3}
              placeholder="Explain the working. LaTeX supported."
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {solution.trim() && (
              <div className="mt-2 rounded-md bg-slate-50 p-3 text-sm text-slate-700">
                <span className="text-xs text-slate-400">Preview: </span>
                <MathText>{solution}</MathText>
              </div>
            )}
              </>
            )}
          </div>

          {error && (
            <div className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
              {error}
            </div>
          )}

          <div className="flex gap-3">
            {lockedBy.length === 0 && (
              <button
                type="submit"
                disabled={saving}
                className="rounded-md bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "Saving…" : isEdit ? "Save Changes" : "Save Question"}
              </button>
            )}
            <Link
              href={back}
              className="rounded-md border border-slate-300 px-5 py-2.5 text-sm text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </Link>
          </div>
        </form>
      </main>
    </div>
  );
}
