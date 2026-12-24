"use client";

import { useEffect, useMemo, useState } from "react";
import CmdsShell from "@/components/CmdsShell";
import { getSession } from "@/lib/session";
import { isAdminProfile } from "@/lib/roles";
import { useTestCategories } from "@/components/TestCategoryPicker";
import { CATEGORY_LABEL, STUDENT_CATEGORIES } from "@/lib/studentCategory";

// Performance analysis — daily / weekly / monthly: tests held, Top 20 /
// Bottom 20, category-wise cut-offs (General / BC / OBC / SC / ST) and every
// student's standing. Data: /api/cmds/performance (lib/performance).

type Kind = "day" | "week" | "month";
type Student = {
  userId: string;
  name: string;
  memberId: string;
  category: string;
  testsTaken: number;
  avgPercent: number;
  totalScore: number;
  totalMarks: number;
  best: number;
  cutoff: number;
  margin: number;
  status: "ABOVE" | "BELOW";
  rank: number;
  tests: { name: string; score: number; total: number; percent: number; rank: number; outOf: number }[];
};
type Data = {
  period: { label: string; prev: string; next: string; date: string };
  cutoffs: Record<string, number>;
  summary: { testsHeld: number; appeared: number; absent: number; avgPercent: number; highest: number; above: number };
  tests: { testId: string; name: string; type: string; date: number; totalMarks: number; appeared: number; avgPercent: number; highest: number }[];
  byCategory: { category: string; cutoff: number; students: number; above: number; below: number; avgPercent: number; topper: { name: string; avgPercent: number } | null }[];
  students: Student[];
  absent: { userId: string; name: string; memberId: string; category: string }[];
  error?: string;
};

const catLabel = (c: string) => (c && c !== "NOT_SET" ? CATEGORY_LABEL[c] || c : "Not set");
const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export default function PerformancePage() {
  // read after mount — the session lives in the browser only
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => setIsAdmin(isAdminProfile(getSession()?.profile)), []);
  const [kind, setKind] = useState<Kind>("week");
  const [date, setDate] = useState(today());
  const [programId, setProgramId] = useState("");
  const [testType, setTestType] = useState("");
  const [programs, setPrograms] = useState<{ id: string; name: string }[]>([]);
  const [testCats] = useTestCategories();
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [standing, setStanding] = useState("");
  const [cutoffOpen, setCutoffOpen] = useState(false);
  const [catsOpen, setCatsOpen] = useState(false);
  const [showAbsent, setShowAbsent] = useState(false);
  const [openStudent, setOpenStudent] = useState<Student | null>(null);

  useEffect(() => {
    fetch("/api/cmds/programs")
      .then((r) => r.json())
      .then((d) => setPrograms(d.programs || []))
      .catch(() => {});
  }, []);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ kind, date });
      if (programId) qs.set("programId", programId);
      if (testType) qs.set("testType", testType);
      const d = await (await fetch(`/api/cmds/performance?${qs}`)).json();
      setData(d);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, date, programId, testType]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.students || []).filter(
      (s) =>
        (!q || s.name.toLowerCase().includes(q) || s.memberId.toLowerCase().includes(q)) &&
        (!catFilter || (catFilter === "NOT_SET" ? !s.category : s.category === catFilter)) &&
        (!standing || s.status === standing)
    );
  }, [data, search, catFilter, standing]);
  const all = data?.students || [];
  const top20 = all.slice(0, 20);
  const bottom20 = all.length > 20 ? all.slice(-20).reverse() : [...all].reverse();

  async function downloadExcel() {
    if (!data) return;
    const ExcelJS: any = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const { loadLogo, excelBanner } = await import("@/lib/resultSheetExport");
    const orgInfo = await fetch("/api/orgs/mine").then((r) => r.json()).catch(() => ({}));
    const logo = await loadLogo(orgInfo?.logoUrl || "");
    const sheet = (name: string) => {
      const w = wb.addWorksheet(name);
      excelBanner(wb, w, logo);
      return w;
    };
    const head = (ws: any, cols: string[]) => {
      ws.addRow(cols).eachCell((c: any) => {
        c.font = { bold: true, color: { argb: "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } };
      });
    };
    const title = `Performance — ${data.period.label}`;
    const sRow = (s: Student) => [s.rank, s.name, s.memberId, catLabel(s.category), s.testsTaken, s.avgPercent, s.best, s.cutoff, s.margin, s.status === "ABOVE" ? "Above cut-off" : "Below cut-off"];
    const sCols = ["Rank", "Name", "Roll No.", "Category", "Tests taken", "Average %", "Best %", "Cut-off %", "Margin", "Standing"];
    const sum = sheet("Summary");
    sum.addRow([title]).font = { bold: true, size: 13 };
    sum.addRow([]);
    for (const [k, v] of [
      ["Tests held", data.summary.testsHeld],
      ["Students appeared", data.summary.appeared],
      ["Did not appear", data.summary.absent],
      ["Average %", data.summary.avgPercent],
      ["Highest average %", data.summary.highest],
      ["Above their category cut-off", data.summary.above],
    ])
      sum.addRow([k, v]);
    sum.addRow([]);
    head(sum, ["Category", "Cut-off %", "Students", "Above", "Below", "Average %", "Topper"]);
    for (const c of data.byCategory) sum.addRow([catLabel(c.category), c.cutoff, c.students, c.above, c.below, c.avgPercent, c.topper ? `${c.topper.name} (${c.topper.avgPercent}%)` : ""]);
    sum.addRow([]);
    head(sum, ["Date", "Test", "Type", "Out of", "Appeared", "Average %", "Highest"]);
    for (const t of data.tests) sum.addRow([new Date(t.date).toLocaleDateString("en-IN"), t.name, t.type, t.totalMarks, t.appeared, t.avgPercent, t.highest]);
    for (const [name, rows] of [
      ["Top 20", top20],
      ["Bottom 20", bottom20],
      ["All students", all],
    ] as const) {
      const ws = sheet(name);
      head(ws, sCols);
      rows.forEach((s) => ws.addRow(sRow(s)));
      ws.columns.forEach((c: any, i: number) => (c.width = i === 1 ? 28 : 13));
    }
    const ab = sheet("Did not appear");
    head(ab, ["Name", "Roll No.", "Category"]);
    data.absent.forEach((s) => ab.addRow([s.name, s.memberId, catLabel(s.category)]));
    sum.columns.forEach((c: any, i: number) => (c.width = i === 1 ? 34 : 16));
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    a.download = `${title.replace(/[\\/:*?"<>|]+/g, " ")}.xlsx`;
    a.click();
  }

  return (
    <CmdsShell>
      <div className="mx-auto max-w-[1200px] px-6 py-6 print:px-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-light text-slate-700">Performance Analysis</h1>
          <div className="flex gap-2 print:hidden">
            <button onClick={downloadExcel} disabled={!data?.students.length} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50">
              Download Excel
            </button>
            <button onClick={() => window.print()} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">
              Print / PDF
            </button>
          </div>
        </div>

        {/* period + filters */}
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-white p-3 ring-1 ring-black/5 print:hidden">
          <div className="flex overflow-hidden rounded-md border border-slate-300 text-sm">
            {(["day", "week", "month"] as Kind[]).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                className={`px-3 py-1.5 ${kind === k ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {k === "day" ? "Daily" : k === "week" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 text-sm">
            <button onClick={() => data && setDate(data.period.prev)} className="rounded px-2 py-1 hover:bg-slate-100" title="Previous">
              ◀
            </button>
            <span className="min-w-[180px] text-center font-medium text-slate-700">{data?.period.label || "…"}</span>
            <button onClick={() => data && setDate(data.period.next)} className="rounded px-2 py-1 hover:bg-slate-100" title="Next">
              ▶
            </button>
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="ml-1 rounded border border-slate-300 px-2 py-1 text-sm" />
          </div>
          <select value={programId} onChange={(e) => setProgramId(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">All programs</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={testType} onChange={(e) => setTestType(e.target.value)} className="rounded border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">All test types</option>
            {testCats.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
          {isAdmin && (
            <div className="ml-auto flex gap-2 text-sm">
              <button onClick={() => setCutoffOpen(true)} className="text-blue-600 hover:underline">
                Set cut-offs
              </button>
              <button onClick={() => setCatsOpen(true)} className="text-blue-600 hover:underline">
                Set student categories
              </button>
            </div>
          )}
        </div>

        <h2 className="mt-4 hidden text-lg font-semibold print:block">Performance — {data?.period.label}</h2>

        {loading && !data ? (
          <div className="py-20 text-center text-sm text-slate-400">Loading…</div>
        ) : !data || data.error ? (
          <div className="py-20 text-center text-sm text-red-500">{data?.error || "Couldn't load."}</div>
        ) : (
          <div className={loading ? "opacity-60" : ""}>
            {/* summary */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-6">
              {[
                ["Tests held", data.summary.testsHeld],
                ["Appeared", data.summary.appeared],
                ["Did not appear", data.summary.absent],
                ["Average", `${data.summary.avgPercent}%`],
                ["Highest average", `${data.summary.highest}%`],
                ["Above cut-off", `${data.summary.above} / ${data.summary.appeared}`],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg bg-white p-3 text-center ring-1 ring-black/5">
                  <div className="text-xs text-slate-400">{k}</div>
                  <div className="mt-1 text-xl font-semibold text-slate-800">{v}</div>
                </div>
              ))}
            </div>

            {data.summary.testsHeld === 0 ? (
              <div className="mt-6 rounded-lg bg-white py-14 text-center text-sm text-slate-400 ring-1 ring-black/5">
                No tests were taken in this {kind === "day" ? "day" : kind}. Use ◀ ▶ to look at another one.
              </div>
            ) : (
              <>
                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  {/* category cut-offs */}
                  <section className="rounded-lg bg-white p-4 ring-1 ring-black/5">
                    <h3 className="text-sm font-semibold text-slate-700">Category-wise cut-off</h3>
                    <table className="mt-2 w-full text-sm">
                      <thead className="text-left text-xs text-slate-400">
                        <tr>
                          <th className="py-1">Category</th>
                          <th>Cut-off</th>
                          <th>Students</th>
                          <th>Above</th>
                          <th>Below</th>
                          <th>Avg %</th>
                          <th>Topper</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.byCategory
                          .filter((c) => c.category !== "NOT_SET" || c.students > 0)
                          .map((c) => (
                            <tr key={c.category} className="border-t border-slate-100">
                              <td className="py-1.5 font-medium text-slate-700">{catLabel(c.category)}</td>
                              <td>{c.category === "NOT_SET" ? <span className="text-xs text-slate-400">General&apos;s {c.cutoff}%</span> : `${c.cutoff}%`}</td>
                              <td>{c.students}</td>
                              <td className="text-emerald-600">{c.above}</td>
                              <td className="text-red-500">{c.below}</td>
                              <td>{c.students ? `${c.avgPercent}%` : "—"}</td>
                              <td className="truncate text-xs text-slate-500">{c.topper ? `${c.topper.name} (${c.topper.avgPercent}%)` : "—"}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {data.byCategory.find((c) => c.category === "NOT_SET")?.students ? (
                      <p className="mt-2 text-xs text-amber-600">
                        Some students have no category yet — they are checked against the General cut-off.{" "}
                        {isAdmin ? "Use “Set student categories”." : "Ask the admin to set them."}
                      </p>
                    ) : null}
                  </section>

                  {/* tests held */}
                  <section className="rounded-lg bg-white p-4 ring-1 ring-black/5">
                    <h3 className="text-sm font-semibold text-slate-700">Tests in this period</h3>
                    <table className="mt-2 w-full text-sm">
                      <thead className="text-left text-xs text-slate-400">
                        <tr>
                          <th className="py-1">Date</th>
                          <th>Test</th>
                          <th>Appeared</th>
                          <th>Avg %</th>
                          <th>Highest</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.tests.map((t) => (
                          <tr key={t.testId} className="border-t border-slate-100">
                            <td className="py-1.5 text-xs text-slate-500">{new Date(t.date).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</td>
                            <td className="text-slate-700">
                              {t.name} {t.type && <span className="ml-1 rounded bg-indigo-50 px-1 text-[11px] text-indigo-700">{t.type}</span>}
                            </td>
                            <td>{t.appeared}</td>
                            <td>{t.avgPercent}%</td>
                            <td>
                              {t.highest}/{t.totalMarks}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </div>

                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  <RankTable title={`Top ${Math.min(20, all.length)}`} tone="good" rows={top20} onOpen={setOpenStudent} />
                  <RankTable title={`Bottom ${Math.min(20, all.length)}`} tone="bad" rows={bottom20} onOpen={setOpenStudent} />
                </div>

                {/* all students */}
                <section className="mt-5 rounded-lg bg-white p-4 ring-1 ring-black/5">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-sm font-semibold text-slate-700">Every student&apos;s standing ({list.length})</h3>
                    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name / roll no." className="rounded border border-slate-300 px-2 py-1 text-sm print:hidden" />
                    <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm print:hidden">
                      <option value="">All categories</option>
                      {STUDENT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {CATEGORY_LABEL[c]}
                        </option>
                      ))}
                      <option value="NOT_SET">Not set</option>
                    </select>
                    <select value={standing} onChange={(e) => setStanding(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm print:hidden">
                      <option value="">Above &amp; below</option>
                      <option value="ABOVE">Above cut-off</option>
                      <option value="BELOW">Below cut-off</option>
                    </select>
                  </div>
                  <StudentTable rows={list} onOpen={setOpenStudent} />
                  {data.absent.length > 0 && (
                    <div className="mt-3 text-sm">
                      <button onClick={() => setShowAbsent((v) => !v)} className="text-slate-500 hover:underline print:hidden">
                        {showAbsent ? "Hide" : "Show"} {data.absent.length} student{data.absent.length === 1 ? "" : "s"} who took no test in this period
                      </button>
                      {showAbsent && (
                        <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-600">
                          {data.absent.map((s) => (
                            <span key={s.userId} className="rounded bg-slate-100 px-2 py-0.5">
                              {s.name} · {s.memberId}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>

      {openStudent && <StudentModal s={openStudent} onClose={() => setOpenStudent(null)} />}
      {cutoffOpen && data && (
        <CutoffModal
          cutoffs={data.cutoffs}
          onClose={() => setCutoffOpen(false)}
          onSaved={() => {
            setCutoffOpen(false);
            load();
          }}
        />
      )}
      {catsOpen && (
        <CategoriesModal
          onClose={() => setCatsOpen(false)}
          onSaved={() => {
            load();
          }}
        />
      )}
    </CmdsShell>
  );
}

function Standing({ s }: { s: Student }) {
  return s.status === "ABOVE" ? (
    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-700">+{s.margin} above</span>
  ) : (
    <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-medium text-red-600">{s.margin} below</span>
  );
}

function RankTable({ title, tone, rows, onOpen }: { title: string; tone: "good" | "bad"; rows: Student[]; onOpen: (s: Student) => void }) {
  return (
    <section className="rounded-lg bg-white p-4 ring-1 ring-black/5">
      <h3 className={`text-sm font-semibold ${tone === "good" ? "text-emerald-700" : "text-red-600"}`}>{title} students</h3>
      <StudentTable rows={rows} onOpen={onOpen} compact />
    </section>
  );
}

function StudentTable({ rows, onOpen, compact }: { rows: Student[]; onOpen: (s: Student) => void; compact?: boolean }) {
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-400">
          <tr>
            <th className="py-1">Rank</th>
            <th>Name</th>
            {!compact && <th>Roll No.</th>}
            <th>Category</th>
            <th>Tests</th>
            <th>Avg %</th>
            {!compact && <th>Best %</th>}
            <th>Cut-off</th>
            <th>Standing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.userId} className="border-t border-slate-100">
              <td className="py-1.5 text-slate-500">{s.rank}</td>
              <td>
                <button onClick={() => onOpen(s)} className="text-left text-blue-700 hover:underline">
                  {s.name}
                </button>
                {compact && <div className="text-[11px] text-slate-400">{s.memberId}</div>}
              </td>
              {!compact && <td className="text-slate-500">{s.memberId}</td>}
              <td className="text-slate-600">{catLabel(s.category)}</td>
              <td>{s.testsTaken}</td>
              <td className="font-medium">{s.avgPercent}%</td>
              {!compact && <td>{s.best}%</td>}
              <td className="text-slate-500">{s.cutoff}%</td>
              <td>
                <Standing s={s} />
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={9} className="py-6 text-center text-slate-400">
                No students.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StudentModal({ s, onClose }: { s: Student; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-800">{s.name}</h3>
            <p className="text-xs text-slate-400">
              {s.memberId} · {catLabel(s.category)} · rank {s.rank}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Average <b>{s.avgPercent}%</b> over {s.testsTaken} test{s.testsTaken === 1 ? "" : "s"} — cut-off for {catLabel(s.category || "GENERAL")} is {s.cutoff}% →{" "}
          <Standing s={s} />
        </p>
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-slate-400">
            <tr>
              <th className="py-1">Test</th>
              <th>Score</th>
              <th>%</th>
              <th>Rank</th>
            </tr>
          </thead>
          <tbody>
            {s.tests.map((t, i) => (
              <tr key={i} className="border-t border-slate-100">
                <td className="py-1.5">{t.name}</td>
                <td>
                  {t.score}/{t.total}
                </td>
                <td>{t.percent}%</td>
                <td>
                  {t.rank}/{t.outOf}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-slate-400">For a report to send to parents: Test Analytics → a test → Result sheet → this student.</p>
      </div>
    </div>
  );
}

function CutoffModal({ cutoffs, onClose, onSaved }: { cutoffs: Record<string, number>; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(STUDENT_CATEGORIES.map((c) => [c, String(cutoffs[c] ?? "")])));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/cmds/performance/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cutoffs: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)])) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d.error || "Couldn't save");
    onSaved();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-lg bg-white p-5 shadow-xl">
        <h3 className="text-lg font-semibold text-slate-800">Cut-off by category</h3>
        <p className="mt-1 text-xs text-slate-500">% of total marks. A student is above the cut-off when their average % in the period reaches their category&apos;s cut-off.</p>
        <div className="mt-3 space-y-2">
          {STUDENT_CATEGORIES.map((c) => (
            <label key={c} className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-700">{CATEGORY_LABEL[c]}</span>
              <span className="flex items-center gap-1">
                <input type="number" min={0} max={100} step={0.5} value={v[c]} onChange={(e) => setV((p) => ({ ...p, [c]: e.target.value }))} className="w-20 rounded border border-slate-300 px-2 py-1 text-right" />%
              </span>
            </label>
          ))}
        </div>
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Paste two columns from Excel (Roll No, Category) to set existing students'
// categories in one go.
function CategoriesModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ updated: number; notFound: string[]; badCategory: string[] } | null>(null);
  const [err, setErr] = useState("");
  const rows = text
    .split(/\r?\n/)
    .map((l) => l.split(/\t|,|;/).map((x) => x.trim()))
    .filter((c) => c[0] && c[1] && !/roll|member|id/i.test(c[0]));
  async function save() {
    setBusy(true);
    setErr("");
    const r = await fetch("/api/cmds/tools/people/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: rows.map((c) => ({ memberId: c[0], category: c[c.length - 1] })) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d.error || "Couldn't save");
    setRes(d);
    onSaved();
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
        <h3 className="text-lg font-semibold text-slate-800">Set student categories</h3>
        <p className="mt-1 text-xs text-slate-500">
          Copy two columns from Excel — <b>Roll No.</b> and <b>Category</b> (General / BC / OBC / SC / ST; OC, MBC etc. are understood) — and paste them here.
        </p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} placeholder={"2611050\tBC\n2611046\tGeneral\n2026059\tSC"} className="mt-3 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
        <p className="text-xs text-slate-400">{rows.length} row(s) read</p>
        {res && (
          <div className="mt-2 rounded bg-slate-50 p-2 text-xs text-slate-600">
            Updated {res.updated} student(s).
            {res.notFound.length > 0 && <div className="text-amber-700">Roll no. not found: {res.notFound.join(", ")}</div>}
            {res.badCategory.length > 0 && <div className="text-amber-700">Category not understood: {res.badCategory.join(", ")}</div>}
          </div>
        )}
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100">
            Close
          </button>
          <button onClick={save} disabled={busy || rows.length === 0} className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? "Saving…" : `Save ${rows.length}`}
          </button>
        </div>
      </div>
    </div>
  );
}
