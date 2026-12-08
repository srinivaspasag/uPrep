"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/session";
import MathText from "@/components/MathText";

// Soft copy for a test the student missed: questions, correct answers and
// solutions — to read for practice. Nothing here can be answered or submitted.
type Q = { n: number; id: string; type: string; paragraph: string; content: string; options: string[]; answer: string[]; solution: string };
type Sec = { name: string; questions: Q[] };

export default function SoftCopyPage() {
  const params = useParams();
  const router = useRouter();
  const id = String(params.id);
  const [name, setName] = useState("");
  const [secs, setSecs] = useState<Sec[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/login");
      return;
    }
    fetch(`/api/tests/${id}/softcopy`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) return setErr(d.error);
        setName(d.test?.name || "Test");
        setSecs(d.sections || []);
      })
      .catch(() => setErr("Couldn't load this test."))
      .finally(() => setBusy(false));
  }, [id, router]);

  const letter = (i: number) => String.fromCharCode(65 + i);
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/learn/tests" className="text-sm text-blue-600 hover:underline">← Back to Tests</Link>
      <div className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200" data-testid="softcopy-banner">
        <b>Soft copy — view only.</b> This test is over. You can read the questions, answers and solutions for
        practice. It can&apos;t be attempted and doesn&apos;t count in any marks or rank.
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-800">{name || "Soft copy"}</h1>
        {secs.length > 0 && (
          <button onClick={() => window.print()} className="shrink-0 rounded-md px-3 py-1.5 text-sm text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50 print:hidden">
            Print / Save as PDF
          </button>
        )}
      </div>
      {busy && !err && <p className="mt-6 text-slate-400">Loading…</p>}
      {err && <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-red-700">{err}</p>}

      {secs.map((s) => (
        <section key={s.name} className="mt-6">
          {secs.length > 1 && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{s.name}</h2>}
          <div className="space-y-5">
            {s.questions.map((q) => {
              const numeric = q.options.length === 0;
              return (
                <div key={q.id} className="rounded-lg bg-white p-4 ring-1 ring-black/10 print:break-inside-avoid" data-testid="sc-question">
                  {q.paragraph && <MathText className="mb-2 text-sm text-slate-600">{q.paragraph}</MathText>}
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 text-sm font-semibold text-slate-500">{q.n}.</span>
                    <MathText className="paper-q">{q.content}</MathText>
                  </div>
                  {numeric ? (
                    <p className="mt-3 rounded-md border border-emerald-400 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                      <b>Answer:</b> {q.answer.join(", ") || "—"}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {q.options.map((o, oi) => {
                        const isKey = q.answer.includes(String(oi));
                        return (
                          <div key={oi} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${isKey ? "border-emerald-400 bg-emerald-50" : "border-slate-200"}`}>
                            <span className="font-semibold text-slate-500">{letter(oi)}.</span>
                            <MathText className="flex-1">{o}</MathText>
                            {isKey && <span className="shrink-0 text-xs font-semibold text-emerald-700">✓ Correct</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {q.solution.trim() && (
                    <div className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Solution</div>
                      <MathText>{q.solution}</MathText>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
