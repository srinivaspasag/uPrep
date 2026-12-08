"use client";

import { randomAccessPassword } from "@/lib/accessPassword";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CmdsShell from "@/components/CmdsShell";
import { getSession } from "@/lib/session";
import MathText from "@/components/MathText";

type Question = {
  id: string;
  text: string;
  type: string;
  difficulty: string | null;
  published: boolean;
  completed: boolean;
  status: string;
  hasKey: boolean;
  options: number;
  chapter: string | null;
};
type Test = {
  id: string;
  name: string;
  type: string;
  qusCount: number;
  totalMarks: number;
  durationMin: number;
  published: boolean;
  completed: boolean;
};
type ModuleItem = {
  id: string;
  name: string;
  contentCount: number;
  published: boolean;
  completed: boolean;
};

type Tab = "questions" | "tests" | "modules";
type BoardNode = { id: string; name: string };

function Pill({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
      }`}
    >
      {ok ? yes : no}
    </span>
  );
}

export default function QuestionBankPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("questions");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [tests, setTests] = useState<Test[]>([]);
  const [modules, setModules] = useState<ModuleItem[]>([]);
  // Real total, independent of the listing cap below — the tab badge used to
  // show questions.length, which is just the capped page of results (200 for
  // "All Subjects"), so a bank with 13,700+ questions displayed "(200)" no
  // matter how many actually existed.
  const [totalQuestionCount, setTotalQuestionCount] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // published flag of every question seen on any page, so ticks survive
  // paging (a test used to be capped at the 50 questions of one page)
  const [pubById, setPubById] = useState<Map<string, boolean>>(new Map());
  const [selectingAll, setSelectingAll] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState("");
  const [testModalOpen, setTestModalOpen] = useState(false);
  const [testName, setTestName] = useState("");
  const [testDuration, setTestDuration] = useState(30);
  const [testPassword, setTestPassword] = useState("");
  const [testPositive, setTestPositive] = useState(4);
  const [testNegative, setTestNegative] = useState(1);
  const [creatingTest, setCreatingTest] = useState(false);

  // Board Tree browse/filter rail — questions get tagged to a chapter (or
  // concept) at authoring time via BoardPicker; this is where that tagging
  // actually becomes useful for finding them again.
  const [subjects, setSubjects] = useState<BoardNode[]>([]);
  const [expandedSubject, setExpandedSubject] = useState<string | null>(null);
  const [chaptersBySubject, setChaptersBySubject] = useState<Record<string, BoardNode[]>>({});
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [filterBoardIds, setFilterBoardIds] = useState<string[] | null>(null);
  const [filterLabel, setFilterLabel] = useState("All Subjects");

  useEffect(() => {
    fetch("/api/cmds/tools/boards")
      .then((r) => r.json())
      .then((d) => setSubjects(d.nodes || []))
      .catch(() => {});
  }, []);

  async function toggleSubject(s: BoardNode) {
    if (expandedSubject === s.id) {
      setExpandedSubject(null);
      return;
    }
    setExpandedSubject(s.id);
    if (!chaptersBySubject[s.id]) {
      setLoadingChapters(true);
      try {
        const d = await fetch(`/api/cmds/tools/boards?parentId=${s.id}`).then((r) => r.json());
        setChaptersBySubject((prev) => ({ ...prev, [s.id]: d.nodes || [] }));
      } finally {
        setLoadingChapters(false);
      }
    }
  }

  // Bug found live: clicking a subject's name (as opposed to first expanding
  // it via the ▸ caret) filtered by ONLY the subject's own board id, since
  // chaptersBySubject[s.id] hadn't been fetched yet — but questions are
  // always tagged at chapter (or deeper, concept) level via BoardPicker, so
  // that filter matched nothing and showed "0 questions" even when real
  // tagged questions existed. This always walks the full subtree (chapters,
  // and their own children) before filtering, and caches chapters fetched
  // this way so re-expanding doesn't refetch.
  async function subtreeIds(nodeId: string): Promise<string[]> {
    let chapters = chaptersBySubject[nodeId];
    if (!chapters) {
      chapters = await fetch(`/api/cmds/tools/boards?parentId=${nodeId}`)
        .then((r) => r.json())
        .then((d) => d.nodes || [])
        .catch(() => []);
      setChaptersBySubject((prev) => ({ ...prev, [nodeId]: chapters! }));
    }
    if (chapters.length === 0) return [];
    const deeper = await Promise.all(chapters.map((c) => subtreeIds(c.id)));
    return [...chapters.map((c) => c.id), ...deeper.flat()];
  }

  async function filterBySubject(s: BoardNode) {
    setFilterLabel(s.name);
    const ids = await subtreeIds(s.id);
    setFilterBoardIds([s.id, ...ids]);
    setPage(1);
  }
  async function filterByChapter(c: BoardNode) {
    setFilterLabel(c.name);
    const ids = await subtreeIds(c.id);
    setFilterBoardIds([c.id, ...ids]);
    setPage(1);
  }
  function clearFilter() {
    setFilterBoardIds(null);
    setFilterLabel("All Subjects");
    setPage(1);
  }

  async function load() {
    setLoading(true);
    try {
      const boardQs = filterBoardIds && filterBoardIds.length ? `boardIds=${filterBoardIds.join(",")}` : "";
      const pageQs = `page=${page}&pageSize=${PAGE_SIZE}`;
      const qs = `?${[boardQs, pageQs].filter(Boolean).join("&")}`;
      const [r, countRes] = await Promise.all([
        fetch(`/api/cmds/resources${qs}`),
        fetch(`/api/cmds/resources?kind=question&count=1${boardQs ? `&${boardQs}` : ""}`),
      ]);
      const d = await r.json();
      if (d.error) setError(d.error);
      setQuestions(d.questions || []);
      setPubById((prev) => {
        const n = new Map(prev);
        for (const q of d.questions || []) n.set(q.id, !!q.published);
        return n;
      });
      setTests(d.tests || []);
      setModules(d.modules || []);
      const countData = await countRes.json().catch(() => null);
      setTotalQuestionCount(typeof countData?.count === "number" ? countData.count : (d.questions || []).length);
    } catch {
      setError("Failed to load CMDS resources");
    } finally {
      setLoading(false);
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const publishableIds = useMemo(
    () => questions.filter((q) => !q.published && q.hasKey).map((q) => q.id),
    [questions]
  );

  function toggleSelectAll() {
    setSelected((prev) =>
      prev.size >= publishableIds.length && publishableIds.length > 0
        ? new Set()
        : new Set(publishableIds)
    );
  }

  async function publishSelected() {
    if (selected.size === 0) return;
    setPublishing(true);
    setNotice("");
    setError("");
    try {
      const r = await fetch("/api/cmds/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: Array.from(selected), userId: getSession()?.id }),
      });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(d.error || "Publish failed");
      } else {
        setNotice(`Published ${d.published} of ${d.total} question(s). They're now gradable in the learn app.`);
        await load();
      }
    } catch {
      setError("Publish failed");
    } finally {
      setPublishing(false);
    }
  }

  // Only published questions can go into a test — /api/cmds/tests validates
  // against the published `questions` collection, not drafts. A selection
  // may still contain drafts (the row checkbox no longer locks those out),
  // so this is what "Create Test" actually sends.
  // ids, in the order the questions were added (ObjectIds sort by creation)
  // — an imported paper keeps Q1, Q2, … instead of the bank's newest-first
  const selectedPublished = useMemo(
    () => Array.from(selected).filter((id) => pubById.get(id)).sort(),
    [pubById, selected]
  );

  // Tick every published question in the current filter, across all pages.
  async function selectAllPublished() {
    setSelectingAll(true);
    try {
      const boardQs = filterBoardIds && filterBoardIds.length ? `&boardIds=${filterBoardIds.join(",")}` : "";
      const pages = Math.max(1, Math.ceil((totalQuestionCount || 0) / 200));
      const ids: string[] = [];
      const pub = new Map(pubById);
      for (let pg = 1; pg <= pages; pg++) {
        const d = await (await fetch(`/api/cmds/resources?page=${pg}&pageSize=200${boardQs}`)).json();
        for (const q of d.questions || []) {
          pub.set(q.id, !!q.published);
          if (q.published) ids.push(q.id);
        }
      }
      setPubById(pub);
      setSelected(new Set(ids));
    } finally {
      setSelectingAll(false);
    }
  }

  async function createTestFromSelected() {
    const name = testName.trim();
    if (!name || selectedPublished.length === 0) return;
    setCreatingTest(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch("/api/cmds/tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          userId: getSession()?.id,
          durationMin: testDuration,
          password: testPassword.trim(),
          positive: testPositive,
          negative: testNegative,
          questionIds: selectedPublished,
        }),
      });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(d.error || "Failed to create test");
        return;
      }
      setTestModalOpen(false);
      setTestName("");
      setSelected(new Set());
      router.push(`/cmds/tests/${d.id}/edit`);
    } catch {
      setError("Failed to create test");
    } finally {
      setCreatingTest(false);
    }
  }

  async function deleteQuestion(q: Question) {
    if (!window.confirm(`Delete "${q.text || "this question"}"? This can't be undone from the UI.`)) return;
    setError("");
    setNotice("");
    try {
      const r = await fetch(`/api/cmds/questions?id=${encodeURIComponent(q.id)}`, { method: "DELETE" });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(d.error || "Delete failed");
      } else {
        await load();
      }
    } catch {
      setError("Delete failed");
    }
  }

  async function unpublishQuestion(q: Question) {
    if (
      !window.confirm(
        `Unpublish "${q.text || "this question"}"? It goes back to draft and won't be gradable for new tests, unless it's already in use by an existing test.`
      )
    )
      return;
    setError("");
    setNotice("");
    try {
      const r = await fetch(`/api/cmds/questions/${encodeURIComponent(q.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unpublish" }),
      });
      const d = await r.json();
      if (!r.ok || d.error) {
        setError(d.error || "Failed to unpublish");
      } else {
        await load();
      }
    } catch {
      setError("Failed to unpublish");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterBoardIds, page]);
  // a different subject/chapter filter starts a fresh selection; paging keeps it
  useEffect(() => setSelected(new Set()), [filterBoardIds]);

  const counts = useMemo(
    () => ({
      questions: totalQuestionCount ?? questions.length,
      tests: tests.length,
      modules: modules.length,
    }),
    [questions, totalQuestionCount, tests, modules]
  );

  return (
    <CmdsShell active="resources">
      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-800">Content Resources</h1>
            <p className="mt-1 text-slate-500">
              Author questions and tests, then publish them to the learning library.
            </p>
          </div>
          <div className="flex gap-2">
            <Link
              href="/cmds/questions/new"
              className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              + Add Question
            </Link>
            <Link
              href="/cmds/questions/import"
              className="rounded-md border border-blue-600 px-4 py-2 text-sm font-medium text-blue-600 hover:bg-blue-50"
            >
              ⇧ Bulk Import
            </Link>
            <Link
              href="/cmds/assignments/new"
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              + Assignment
            </Link>
            <button
              onClick={load}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-6 flex gap-1 border-b border-slate-200">
          {(["questions", "tests", "modules"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium capitalize -mb-px border-b-2 ${
                tab === t
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              {t} <span className="text-slate-400">({counts[t]})</span>
            </button>
          ))}
        </div>

        {loading && <div className="mt-8 text-slate-500">Loading…</div>}
        {error && !loading && (
          <div className="mt-6 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}
        {notice && !loading && (
          <div className="mt-6 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-200">
            {notice}
          </div>
        )}

        <div className="mt-6 flex gap-6">
          {tab === "questions" && (
            <aside className="w-56 shrink-0">
              <div className="rounded-xl bg-white p-4 ring-1 ring-black/5">
                <h3 className="text-sm font-semibold text-slate-700">Board Tree</h3>
                <button
                  onClick={clearFilter}
                  className={`mt-2 block w-full rounded px-2 py-1 text-left text-sm ${
                    !filterBoardIds ? "bg-blue-50 font-medium text-blue-700" : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  All Subjects
                </button>
                <div className="mt-1 space-y-0.5">
                  {subjects.map((s) => (
                    <div key={s.id}>
                      <div className="flex items-center">
                        <button
                          onClick={() => toggleSubject(s)}
                          className="px-1 text-xs text-slate-400 hover:text-slate-600"
                        >
                          {expandedSubject === s.id ? "▾" : "▸"}
                        </button>
                        <button
                          onClick={() => filterBySubject(s)}
                          title={s.name}
                          className={`flex-1 truncate rounded px-1 py-1 text-left text-sm ${
                            filterLabel === s.name
                              ? "bg-blue-50 font-medium text-blue-700"
                              : "text-slate-700 hover:bg-slate-50"
                          }`}
                        >
                          {s.name}
                        </button>
                      </div>
                      {expandedSubject === s.id && (
                        <div className="ml-4 space-y-0.5">
                          {loadingChapters && !chaptersBySubject[s.id] && (
                            <div className="px-2 py-1 text-xs text-slate-400">Loading…</div>
                          )}
                          {(chaptersBySubject[s.id] || []).map((c) => (
                            <button
                              key={c.id}
                              onClick={() => filterByChapter(c)}
                              title={c.name}
                              className={`block w-full truncate rounded px-2 py-1 text-left text-xs ${
                                filterLabel === c.name
                                  ? "bg-blue-50 font-medium text-blue-700"
                                  : "text-slate-500 hover:bg-slate-50"
                              }`}
                            >
                              {c.name}
                            </button>
                          ))}
                          {chaptersBySubject[s.id] && chaptersBySubject[s.id].length === 0 && (
                            <div className="px-2 py-1 text-xs text-slate-300">No chapters</div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          )}

          <div className="min-w-0 flex-1">
        {!loading && tab === "questions" && (
          <>
            {filterBoardIds && (
              <div className="flex items-center justify-between rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-600">
                <span>
                  Filtered by <span className="font-medium text-slate-800">{filterLabel}</span> —{" "}
                  {(totalQuestionCount ?? questions.length).toLocaleString()} question
                  {(totalQuestionCount ?? questions.length) === 1 ? "" : "s"}
                </span>
                <button onClick={clearFilter} className="text-blue-600 hover:underline">
                  Clear
                </button>
              </div>
            )}
            {totalQuestionCount !== null && totalQuestionCount > 0 && (
              <div className="mt-4 text-sm">
                <button onClick={selectAllPublished} disabled={selectingAll} className="text-blue-600 hover:underline disabled:opacity-50">
                  {selectingAll ? "Selecting…" : `Select all published questions in this list (all ${totalQuestionCount}, every page)`}
                </button>
                <span className="ml-2 text-xs text-slate-400">Ticks are kept when you move between pages.</span>
              </div>
            )}
            {selected.size > 0 && (
              <div className="mt-6 flex items-center justify-between rounded-lg bg-blue-50 px-4 py-3 ring-1 ring-blue-200">
                <span className="text-sm text-blue-800">
                  {selected.size} selected
                  {selectedPublished.length > 0 && selectedPublished.length < selected.size && (
                    <span className="text-blue-500"> ({selectedPublished.length} published)</span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  {publishableIds.some((id) => selected.has(id)) && (
                    <button
                      onClick={publishSelected}
                      disabled={publishing}
                      className="rounded-md border border-blue-300 bg-white px-4 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-60"
                    >
                      {publishing ? "Publishing…" : "Publish selected"}
                    </button>
                  )}
                  <button
                    onClick={() => setTestModalOpen(true)}
                    disabled={selectedPublished.length === 0}
                    title={
                      selectedPublished.length === 0
                        ? "Select at least one published question — drafts must be published first"
                        : `Create a test from ${selectedPublished.length} question(s)`
                    }
                    className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    Create Test ({selectedPublished.length})
                  </button>
                </div>
              </div>
            )}
            <div className="mt-6 overflow-hidden rounded-xl bg-white ring-1 ring-black/5">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium w-10">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-blue-600"
                        checked={publishableIds.length > 0 && selected.size >= publishableIds.length}
                        disabled={publishableIds.length === 0}
                        onChange={toggleSelectAll}
                        title="Select all publishable"
                      />
                    </th>
                    <th className="px-4 py-3 font-medium">Question</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 font-medium">Answer key</th>
                    <th className="px-4 py-3 font-medium">Published</th>
                    <th className="px-4 py-3 font-medium w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {questions.map((q) => {
                    return (
                      <tr key={q.id} className="group hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-blue-600"
                            checked={selected.has(q.id)}
                            onChange={() => toggleSelect(q.id)}
                            title={
                              q.published
                                ? "Select for a test"
                                : q.hasKey
                                ? "Select to publish, or add to a test after publishing"
                                : "Add an answer key first"
                            }
                          />
                        </td>
                        <td className="px-4 py-3 text-slate-800">
                          <Link
                            href={`/cmds/questions/${q.id}/edit`}
                            className="block hover:text-blue-700"
                            title="Open this question"
                          >
                            {q.text ? (
                              <MathText>{q.text}</MathText>
                            ) : (
                              <span className="text-slate-400">(no text)</span>
                            )}
                          </Link>
                          <div className="text-xs text-slate-400">
                            {q.options} options · {q.difficulty || "—"}
                            {q.chapter && (
                              <>
                                {" "}
                                · <span className="text-slate-500">{q.chapter}</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{q.type}</td>
                        <td className="px-4 py-3">
                          <Pill ok={q.hasKey} yes="Set" no="Missing" />
                        </td>
                        <td className="px-4 py-3">
                          <Pill ok={q.published} yes="Published" no="Draft" />
                        </td>
                        <td className="px-4 py-3">
                          {/* Bug found live: these were opacity-0 until hover,
                              easy to miss entirely — same fix as the
                              Academic Structure Edit/Remove buttons. */}
                          <div className="flex items-center gap-3">
                            <Link
                              href={`/cmds/questions/${q.id}/edit`}
                              className="text-slate-400 hover:text-blue-500"
                              title="Edit question"
                            >
                              ✎
                            </Link>
                            {q.published && (
                              <button
                                onClick={() => unpublishQuestion(q)}
                                className="text-xs font-medium text-amber-600 hover:underline"
                                title="Revert to draft — blocked if it's still in use by a test"
                              >
                                Unpublish
                              </button>
                            )}
                            {q.published ? (
                              <span
                                className="text-slate-300"
                                title="Published questions can't be deleted directly — unpublish first"
                              >
                                🔒
                              </span>
                            ) : (
                              <button
                                onClick={() => deleteQuestion(q)}
                                className="text-slate-400 hover:text-red-500"
                                title="Delete question"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {questions.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No questions yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalQuestionCount !== null && totalQuestionCount > PAGE_SIZE && (
              <QuestionPageControls
                page={page}
                totalPages={Math.ceil(totalQuestionCount / PAGE_SIZE)}
                onPage={setPage}
              />
            )}
          </>
        )}

        {!loading && tab === "tests" && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tests.map((t) => (
              <div key={t.id} className="rounded-xl bg-white p-5 ring-1 ring-black/5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                    {t.type}
                  </span>
                  <Pill ok={t.published} yes="Published" no="Draft" />
                </div>
                <div className="mt-3 font-semibold text-slate-800">{t.name}</div>
                <div className="mt-3 flex gap-4 text-sm text-slate-500">
                  <span>❓ {t.qusCount} q</span>
                  <span>⏱ {t.durationMin} min</span>
                  <span>🎯 {t.totalMarks}</span>
                </div>
                <div className="mt-4 flex gap-2">
                  <Link
                    href={`/cmds/tests/${t.id}/edit`}
                    className="inline-block rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
                  >
                    Edit →
                  </Link>
                  <Link
                    href={`/cmds/papers/${t.id}`}
                    className="inline-block rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
                  >
                    Download
                  </Link>
                </div>
              </div>
            ))}
            {tests.length === 0 && (
              <div className="col-span-full rounded-xl bg-white p-8 text-center ring-1 ring-black/5">
                <div className="text-slate-400">No tests yet.</div>
                <Link
                  href="/cmds/tests/new"
                  className="mt-3 inline-block rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
                >
                  + Create your first test
                </Link>
              </div>
            )}
          </div>
        )}

        {!loading && tab === "modules" && (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((m) => (
              <div key={m.id} className="rounded-xl bg-white p-5 ring-1 ring-black/5">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                    MODULE
                  </span>
                  <Pill ok={m.published} yes="Published" no="Draft" />
                </div>
                <div className="mt-3 font-semibold text-slate-800">{m.name}</div>
                <div className="mt-3 text-sm text-slate-500">📚 {m.contentCount} items</div>
              </div>
            ))}
            {modules.length === 0 && (
              <div className="col-span-full rounded-xl bg-white p-8 text-center text-slate-400 ring-1 ring-black/5">
                No modules yet.
              </div>
            )}
          </div>
        )}
          </div>
        </div>
      </main>

      {testModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-base font-semibold text-slate-800">
              Create Test from {selectedPublished.length} Question{selectedPublished.length === 1 ? "" : "s"}
            </h2>
            <div className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col text-xs text-slate-500">
                Test name
                <input
                  autoFocus
                  value={testName}
                  onChange={(e) => setTestName(e.target.value)}
                  placeholder="e.g. Chemical Coordination — Quick Test"
                  className="mt-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500"
                />
              </label>
              <label className="flex flex-col text-xs text-slate-500">
                Access password <span className="text-red-600">*</span>
                <span className="mt-1 flex gap-2">
                  <input
                    value={testPassword}
                    onChange={(e) => setTestPassword(e.target.value)}
                    placeholder="Required — students enter it to open the test"
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500"
                  />
                  <button type="button" onClick={() => setTestPassword(randomAccessPassword())} className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">
                    Generate
                  </button>
                </span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col text-xs text-slate-500">
                  Duration (min)
                  <input
                    type="number"
                    min={1}
                    value={testDuration}
                    onChange={(e) => setTestDuration(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500"
                  />
                </label>
                <label className="flex flex-col text-xs text-slate-500">
                  Marks +
                  <input
                    type="number"
                    min={0}
                    value={testPositive}
                    onChange={(e) => setTestPositive(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500"
                  />
                </label>
                <label className="flex flex-col text-xs text-slate-500">
                  Marks −
                  <input
                    type="number"
                    min={0}
                    value={testNegative}
                    onChange={(e) => setTestNegative(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-blue-500"
                  />
                </label>
              </div>
              {selected.size > selectedPublished.length && (
                <p className="text-xs text-amber-600">
                  {selected.size - selectedPublished.length} of your selected question(s) aren't published yet and
                  won't be included — publish them first if you want them in this test too.
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setTestModalOpen(false)}
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={createTestFromSelected}
                disabled={creatingTest || !testName.trim() || !testPassword.trim()}
                className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {creatingTest ? "Creating…" : "Create Test"}
              </button>
            </div>
          </div>
        </div>
      )}
    </CmdsShell>
  );
}

// A bank can run into the thousands, so unlike a short list this never
// renders every page number — just Prev/Next, a "Page X of Y" readout, and
// a jump-to-page box for getting across a few hundred pages quickly.
function QuestionPageControls({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (p: number) => void;
}) {
  const [jump, setJump] = useState("");
  function submitJump(e: FormEvent) {
    e.preventDefault();
    const n = Number(jump);
    if (n >= 1 && n <= totalPages) onPage(Math.round(n));
    setJump("");
  }
  return (
    <div className="mt-4 flex items-center justify-center gap-3">
      <button
        onClick={() => onPage(Math.max(1, page - 1))}
        disabled={page === 1}
        className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-30"
      >
        ← Prev
      </button>
      <span className="text-sm text-slate-500">
        Page {page.toLocaleString()} of {totalPages.toLocaleString()}
      </span>
      <button
        onClick={() => onPage(Math.min(totalPages, page + 1))}
        disabled={page === totalPages}
        className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-30"
      >
        Next →
      </button>
      <form onSubmit={submitJump} className="flex items-center gap-1">
        <input
          value={jump}
          onChange={(e) => setJump(e.target.value)}
          placeholder="Go to…"
          className="w-16 rounded border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        <button type="submit" className="rounded border border-slate-300 px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-50">
          Go
        </button>
      </form>
    </div>
  );
}
