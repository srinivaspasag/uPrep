"use client";

import { useState } from "react";
import { useTestCategories } from "@/components/TestCategoryPicker";

// Admin's "Plan a test" form: test name, category, due date and one row per
// subject — who prepares it and how many questions. Used for new and edit.
export type PlanInput = {
  name: string;
  category: string;
  dueDate: string;
  testDate?: string;
  testTime?: string;
  parts: { id?: string; subject: string; facultyId: string; target: number | string; topicsText?: string }[];
};
export type Staff = { id: string; name: string; profile: string };

export default function PrepPlanForm({
  initial,
  staff,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: PlanInput;
  staff: Staff[];
  submitLabel: string;
  onSubmit: (p: PlanInput) => Promise<string | void>; // returns an error message
  onCancel: () => void;
}) {
  const [categories] = useTestCategories();
  const [p, setP] = useState<PlanInput>(
    initial || { name: "", category: "", dueDate: "", testDate: "", testTime: "", parts: [{ subject: "", facultyId: "", target: 15 }] }
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const setPart = (i: number, patch: Partial<PlanInput["parts"][number]>) =>
    setP((x) => ({ ...x, parts: x.parts.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const topicSum = (t?: string) => String(t || "").split(/[,\n]/).reduce((s, x) => s + (Number((x.match(/(\d+)\s*$/) || [])[1]) || 0), 0);
  const total = p.parts.reduce((s, r) => s + (topicSum(r.topicsText) || Number(r.target) || 0), 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    // "Fluids:5, Optics:10" -> topics; the subject's count becomes their total
    const parts = p.parts.map((r) => {
      const topics = String(r.topicsText || "")
        .split(/[,\n]/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => {
          const m = x.match(/^(.*?)[\s]*[:=\-]\s*(\d+)$/) || x.match(/^(.*?)\s+(\d+)$/);
          return m ? { name: m[1].trim(), target: Number(m[2]) } : { name: x, target: Number(r.target) || 5 };
        });
      return { ...r, topics };
    });
    const m = await onSubmit({ ...p, parts } as any);
    setBusy(false);
    if (m) setErr(m);
  }

  const input = "rounded border border-slate-300 px-2 py-1.5 text-sm";
  return (
    <form onSubmit={save} className="rounded-xl bg-white p-5 ring-1 ring-black/5" data-testid="prep-form">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <label className="text-sm text-slate-600">
          Test name
          <input className={`${input} uppercase mt-1 w-full`} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="e.g. WT-09 PHY & MATHS (05.12.26)" required />
        </label>
        <label className="text-sm text-slate-600">
          Test Category
          <select className={`${input} mt-1 w-full`} value={p.category} onChange={(e) => setP({ ...p, category: e.target.value })}>
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} – {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-600">
          Questions needed by
          <input type="date" className={`${input} mt-1 w-full`} value={p.dueDate} onChange={(e) => setP({ ...p, dueDate: e.target.value })} />
        </label>
        <label className="text-sm text-slate-600">
          Test date
          <input type="date" className={`${input} mt-1 w-full`} value={p.testDate || ""} onChange={(e) => setP({ ...p, testDate: e.target.value })} />
        </label>
        <label className="text-sm text-slate-600">
          Test time
          <input type="time" className={`${input} mt-1 w-full`} value={p.testTime || ""} onChange={(e) => setP({ ...p, testTime: e.target.value })} />
        </label>
      </div>

      <table className="mt-4 w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase text-slate-400">
            <th className="py-1 font-medium">Subject</th>
            <th className="py-1 font-medium">Faculty</th>
            <th className="py-1 font-medium">Questions</th>
            <th className="py-1 font-medium">Topics (optional)</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {p.parts.map((r, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <input className={`${input} uppercase w-full`} value={r.subject} onChange={(e) => setPart(i, { subject: e.target.value })} placeholder="Physics" aria-label={`Subject ${i + 1}`} />
              </td>
              <td className="py-1 pr-2">
                <select className={`${input} w-full`} value={r.facultyId} onChange={(e) => setPart(i, { facultyId: e.target.value })} aria-label={`Faculty ${i + 1}`}>
                  <option value="">Choose…</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.profile === "MANAGER" ? " (admin)" : ""}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-1 pr-2">
                <input type="number" min={1} max={500} className={`${input} w-24`} value={topicSum(r.topicsText) || r.target} disabled={!!topicSum(r.topicsText)} title={topicSum(r.topicsText) ? "Total of the topics" : ""} onChange={(e) => setPart(i, { target: e.target.value })} aria-label={`Questions ${i + 1}`} />
              </td>
              <td className="py-1 pr-2">
                <input className={`${input} uppercase w-full`} value={r.topicsText || ""} onChange={(e) => setPart(i, { topicsText: e.target.value })} placeholder="Fluids:5, Optics:10" aria-label={`Topics ${i + 1}`} />
              </td>
              <td className="py-1 text-right">
                {p.parts.length > 1 && (
                  <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setP({ ...p, parts: p.parts.filter((_, j) => j !== i) })}>
                    Remove
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-center justify-between text-sm">
        <button type="button" className="text-blue-600 hover:underline" onClick={() => setP({ ...p, parts: [...p.parts, { subject: "", facultyId: "", target: 15 }] })}>
          + Add subject
        </button>
        <span className="text-slate-500">Total: {total} questions</span>
      </div>
      {staff.length <= 1 && (
        <p className="mt-2 text-xs text-amber-700">No faculty IDs yet — add them in Tools → People Management → “+ Add Teacher”.</p>
      )}
      {err && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button disabled={busy} className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Saving…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="rounded px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
      </div>
    </form>
  );
}
