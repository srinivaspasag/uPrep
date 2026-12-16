"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";

type Item = { id: string; at: number; userId: string; name: string; memberId: string; question: string; reason: string; times: number };
type Stu = { userId: string; times: number; name: string; memberId: string };

const when = (t: number) =>
  new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });

export default function AiraAlertsPage() {
  const [d, setD] = useState<{ items: Item[]; students: Stu[]; total: number } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/cmds/aira-alerts")
      .then((r) => r.json().then((j) => (r.ok ? setD(j) : setErr(j.error || "Failed"))))
      .catch(() => setErr("Network error"));
  }, []);
  return (
    <CmdsShell>
      <div className="mx-auto max-w-5xl p-6">
        <div className="mb-1 flex items-center justify-between">
          <h1 className="text-xl font-semibold text-slate-800">Aira alerts — non-study questions</h1>
          <Link href="/cmds/doubts/ai-review" className="text-sm text-blue-600 hover:underline">← Aira answers to check</Link>
        </div>
        <p className="mb-4 text-sm text-slate-500">
          Every time a student asks Aira something that is not an NCERT / JEE / NEET study question, Aira refuses, the student sees a
          warning, and it is listed here.
        </p>
        {err && <div className="rounded bg-red-50 p-3 text-sm text-red-700">{err}</div>}
        {!d && !err && <div className="text-sm text-slate-500">Loading…</div>}
        {d && d.total === 0 && <div className="rounded-lg bg-white p-6 text-sm text-slate-500 ring-1 ring-black/10">No alerts yet.</div>}
        {d && d.total > 0 && (
          <>
            <div className="mb-4 flex flex-wrap gap-2" data-testid="alert-students">
              {d.students.map((s) => (
                <span key={s.userId} className={`rounded-full px-3 py-1 text-xs font-medium ${s.times >= 3 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>
                  {s.name || s.memberId} · {s.times} time{s.times > 1 ? "s" : ""}
                </span>
              ))}
            </div>
            <table className="w-full rounded-lg bg-white text-sm ring-1 ring-black/10">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">What they asked</th>
                  <th className="px-3 py-2">Times</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((i) => (
                  <tr key={i.id} className="border-b border-slate-100 align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{when(i.at)}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{i.name}</div>
                      <div className="text-xs text-slate-400">{i.memberId}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {i.question}
                      {i.reason && <div className="mt-0.5 text-xs text-slate-400">{i.reason}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${i.times >= 3 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{i.times}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </CmdsShell>
  );
}
