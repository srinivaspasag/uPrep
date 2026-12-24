"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Edit Test page: every answer-key change made to this test's questions —
// who, when, old key -> new key, how many students' marks moved.
export type KeyLogItem = { id: string; testId: string; testName: string; qNo: number; section: string; source: "edit" | "grace"; graceOn?: boolean; oldKey: string; newKey: string; by: string; changed: number; students: number; at: number };
export const fmtWhen = (t: number) => new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const what = (i: KeyLogItem) => (i.source === "grace" ? (i.graceOn ? "Grace marks given" : "Grace marks removed") : `${i.oldKey} → ${i.newKey}`);

export default function KeyLogPanel({ testId }: { testId: string }) {
  const [items, setItems] = useState<KeyLogItem[] | null>(null);
  useEffect(() => {
    fetch(`/api/cmds/keylog?testId=${testId}`)
      .then((r) => r.json())
      .then((d) => setItems(d.items || []))
      .catch(() => setItems([]));
  }, [testId]);
  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-black/5" data-testid="keylog-panel">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-slate-700">Key change log</h2>
        <Link href="/cmds/tests/keylog" className="text-sm text-blue-600 hover:underline">
          Weekly / monthly log →
        </Link>
      </div>
      {items === null ? (
        <p className="mt-2 text-sm text-slate-400">Loading…</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">No answer-key changes recorded for this test.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase text-slate-400">
              <th className="py-1 font-medium">When</th>
              <th className="py-1 font-medium">Q</th>
              <th className="py-1 font-medium">Change</th>
              <th className="py-1 font-medium">By</th>
              <th className="py-1 text-right font-medium">Students affected</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id} className="border-t border-slate-100">
                <td className="py-1.5 text-slate-500">{fmtWhen(i.at)}</td>
                <td className="py-1.5">{i.qNo}{i.section ? <span className="ml-1 text-xs text-slate-400">({i.section})</span> : null}</td>
                <td className="py-1.5 font-medium text-slate-700">{what(i)}</td>
                <td className="py-1.5 text-slate-600">{i.by}</td>
                <td className="py-1.5 text-right">{i.students}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
