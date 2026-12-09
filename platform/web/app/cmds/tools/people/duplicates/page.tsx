"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";

type S = { id: string; memberId: string; name: string; email: string; phone: string; active: boolean; programs: string[] };
type G = { matchedBy: string; strong: boolean; value: string; students: S[] };

export default function DuplicateStudentsPage() {
  const [d, setD] = useState<{ groups: G[]; studentsChecked: number } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch("/api/cmds/tools/people/duplicates")
      .then((r) => r.json().then((j) => (r.ok ? setD(j) : setErr(j.error || "Failed"))))
      .catch(() => setErr("Network error"));
  }, []);
  return (
    <CmdsShell>
      <div className="mx-auto max-w-5xl p-6">
        <div className="mb-1 flex items-center justify-between">
          <h1 className="text-xl font-semibold text-slate-800">Possible duplicate students</h1>
          <Link href="/cmds/tools/people" className="text-sm text-blue-600 hover:underline">← People</Link>
        </div>
        <p className="mb-4 text-sm text-slate-500">
          Read-only list. Nothing is merged or deleted. Same phone or email is almost certainly the same person; same
          name only needs checking. To fix one, open the student you want to keep and change their program, and
          deactivate the extra account.
        </p>
        {err && <div className="rounded bg-red-50 p-3 text-sm text-red-700">{err}</div>}
        {!d && !err && <div className="text-sm text-slate-500">Checking…</div>}
        {d && (
          <>
            <div className="mb-3 text-sm text-slate-600">
              {d.groups.length} group(s) found among {d.studentsChecked} students.
            </div>
            {d.groups.map((g, i) => (
              <div key={i} className="mb-3 rounded-lg ring-1 ring-black/10">
                <div className={`px-3 py-1.5 text-xs font-medium ${g.strong ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                  Same {g.matchedBy}: {g.value} — {g.strong ? "very likely the same person" : "check manually"}
                </div>
                <table className="w-full text-sm">
                  <tbody>
                    {g.students.map((s) => (
                      <tr key={s.id} className="border-t border-slate-100">
                        <td className="px-3 py-1.5">{s.name}</td>
                        <td className="px-3 py-1.5 font-mono text-xs">{s.memberId}</td>
                        <td className="px-3 py-1.5 text-xs text-slate-500">{s.email || s.phone}</td>
                        <td className="px-3 py-1.5 text-xs">{s.programs.join(", ") || "No program"}</td>
                        <td className="px-3 py-1.5 text-xs">{s.active ? "Active" : "Deactivated"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </>
        )}
      </div>
    </CmdsShell>
  );
}
