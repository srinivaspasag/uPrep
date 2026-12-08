"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import LmsShell from "@/components/LmsShell";
import TestLink from "@/components/TestLink";

type Missed = { testId: string; testName: string; practiceName?: string; startAt: number | null; endAt: number; durationMin: number | null; lastPractice?: { score: number; total: number; at: number; tries: number } | null };

// The "Practice Test" folder: tests whose time is over that the student never took
// (absent). The real test is closed for them; here it is "Practice-<name>" — they can
// practise it and see their own score, which never reaches the scoreboard, the
// averages or any report. The soft copy (questions, answers, solutions) is there to read.
export default function MissedTestsFolder() {
  const [items, setItems] = useState<Missed[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/learn/missed")
      .then((r) => r.json())
      .then((d) => setItems(d.items || []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <LmsShell active="courses">
      <div className="flex flex-wrap items-center gap-1 text-sm text-[#3E4A63]">
        <Link href="/learn/courses" className="hover:text-amber-700">Digital Library</Link>
        <span className="text-[#D9D6C9]">/</span>
        <span className="font-medium text-[#16233D]">Practice Test</span>
      </div>
      <h1 className="mt-3 font-serif text-2xl font-semibold text-[#16233D]">📁 Practice Test</h1>
      <p className="mt-1 max-w-xl text-sm text-[#3E4A63]">
        Tests you missed. The real test is over, so here it is a practice test — you can practise it and see your own
        score. Practice scores do <b>not</b> count in the scoreboard, your average or any report.
      </p>
      <div className="mt-6">
        {loading ? (
          <div className="py-16 text-center text-[#8890A1]">Loading…</div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D9D6C9] bg-white py-16 text-center text-[#8890A1]">
            No practice tests right now — you haven&apos;t missed any test. 🎉
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((t) => (
              <div key={t.testId} className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/40 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">📝 {t.practiceName || `Practice-${t.testName}`}</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700">Practice</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    The real test was held until {new Date(t.endAt).toLocaleString()}
                    {t.durationMin ? ` · ${t.durationMin} min` : ""}
                  </div>
                  {t.lastPractice && (
                    <div className="mt-1 text-xs font-medium text-emerald-700" data-testid="last-practice">
                      Your last practice score: {t.lastPractice.score} / {t.lastPractice.total} · {t.lastPractice.tries} time{t.lastPractice.tries === 1 ? "" : "s"} (not counted in the scoreboard)
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <TestLink href={`/practice/${t.testId}`} className="rounded-md bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700">
                    {t.lastPractice ? "Practise again" : "Practice"}
                  </TestLink>
                  <TestLink href={`/softcopy/${t.testId}`} className="rounded-md px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-300 hover:bg-white">
                    Questions &amp; solutions
                  </TestLink>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </LmsShell>
  );
}
