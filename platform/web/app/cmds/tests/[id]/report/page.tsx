"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import CmdsShell from "@/components/CmdsShell";
import TestReportView, { fmtDuration } from "@/components/TestReport";
import type { TestReport } from "@/lib/testReport";

// Student-Wise Analytics for one test: /cmds/tests/<testId>/report?userId=<id>
// (opened from Test Analytics' Result Sheet and from Student Analytics).
export default function StudentTestReportPage({ params }: { params: { id: string } }) {
  const userId = useSearchParams().get("userId") || "";
  const [report, setReport] = useState<TestReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!userId) return setError("No student selected.");
    fetch(`/api/cmds/tests/${params.id}/report?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setReport(d)))
      .catch(() => setError("Could not load the report."));
  }, [params.id, userId]);

  return (
    <CmdsShell>
      <div className="mx-auto max-w-[1100px] px-8 py-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm print:hidden">
          <Link href={`/cmds/tests/analytics?testId=${params.id}`} className="text-blue-600 hover:underline">
            ← Test Analytics
          </Link>
          <Link href={`/cmds/students/analytics?userId=${encodeURIComponent(userId)}`} className="text-blue-600 hover:underline">
            All tests of this student →
          </Link>
        </div>
        {error ? (
          <p className="mt-10 text-center text-slate-500">{error}</p>
        ) : !report ? (
          <p className="mt-10 text-center text-slate-400">Loading…</p>
        ) : (
          <>
            <div className="mb-5 mt-3 flex flex-wrap items-end justify-between gap-2 print:hidden">
              <div>
                <h1 className="text-2xl font-light text-slate-700">{report.student.name}</h1>
                <p className="text-sm text-slate-500">
                  {report.student.memberId ? `${report.student.memberId} · ` : ""}
                  {report.test.name}
                </p>
              </div>
              <p className="text-sm text-slate-500">
                {report.overall.attempts > 1 ? `Best of ${report.overall.attempts} attempts · ` : ""}
                {report.test.totalMarks} marks · {report.test.totalQuestions} questions
                {report.test.durationMin ? ` · ${fmtDuration(report.test.durationMin * 60)}` : ""}
              </p>
            </div>
            <TestReportView report={report} />
          </>
        )}
      </div>
    </CmdsShell>
  );
}
