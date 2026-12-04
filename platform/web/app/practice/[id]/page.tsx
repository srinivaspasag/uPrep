"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/session";
import MathText from "@/components/MathText";

// Practice for a missed test (its window closed and the student never took it).
// Nothing here is a real attempt: no timer, no rank, and the answers go to a
// separate practice store (see /api/tests/[id]/practice) — never to the result
// sheet or analytics.
type Q = { id: string; content: string; type: string; options: string[]; board: string };
type Item = { qId: string; verdict: "CORRECT" | "INCORRECT" | "PARTIAL" | "SKIPPED"; given: string[]; key: string[] };
type Res = { score: number; total: number; correct: number; wrong: number; skipped: number; items: Item[] };

const isNumeric = (q: Q) => q.type?.toUpperCase() === "NUMERIC" || q.options.length === 0;
const isMulti = (q: Q) => q.type?.toUpperCase() === "MCQ";

export default function PracticePage() {
  const params = useParams();
  const router = useRouter();
  const id = String(params.id);
  const [name, setName] = useState("");
  const [qs, setQs] = useState<Q[]>([]);
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [res, setRes] = useState<Res | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!getSession()) {
      router.replace("/login");
      return;
    }
    fetch(`/api/tests/${id}/practice`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) return setErr(d.error);
        setName(d.test?.name || "Test");
        setQs(d.questions || []);
      })
      .catch(() => setErr("Couldn't load this test."))
      .finally(() => setBusy(false));
  }, [id, router]);

  const pick = (q: Q, v: string) =>
    setAns((a) => {
      if (isMulti(q)) {
        const cur = a[q.id] || [];
        return { ...a, [q.id]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
      }
      return { ...a, [q.id]: [v] };
    });

  async function check() {
    setBusy(true);
    const r = await fetch(`/api/tests/${id}/practice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: ans }),
    }).then((x) => x.json());
    setBusy(false);
    if (r.error) return setErr(r.error);
    setRes(r);
    window.scrollTo({ top: 0 });
  }

  const byQ = new Map((res?.items || []).map((i) => [i.qId, i]));

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <Link href="/learn/tests" className="text-sm text-blue-600 hover:underline">← Back to Tests</Link>
      <div className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-200">
        <b>Practice only.</b> This test is over. What you do here doesn&apos;t count towards your marks, rank or the
        class result.
      </div>
      <h1 className="mt-4 text-2xl font-semibold text-slate-800">{name || "Practice"}</h1>
      {busy && !qs.length && !err && <p className="mt-6 text-slate-400">Loading…</p>}
      {err && <p className="mt-6 rounded-md bg-red-50 px-4 py-3 text-red-700">{err}</p>}

      {res && (
        <div className="mt-5 rounded-lg bg-white p-5 ring-1 ring-black/10">
          <div className="text-lg font-semibold text-slate-800">
            Practice score: {res.score} / {res.total}
          </div>
          <div className="mt-1 text-sm text-slate-500">
            {res.correct} correct · {res.wrong} wrong · {res.skipped} not answered
          </div>
        </div>
      )}

      <div className="mt-6 space-y-5">
        {qs.map((q, i) => {
          const it = byQ.get(q.id);
          return (
            <div key={q.id} className="rounded-lg bg-white p-4 ring-1 ring-black/10">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 text-sm font-semibold text-slate-500">{i + 1}.</span>
                <MathText className="paper-q">{q.content}</MathText>
              </div>
              {isNumeric(q) ? (
                <input
                  disabled={!!res}
                  value={(ans[q.id] || [""])[0]}
                  onChange={(e) => setAns((a) => ({ ...a, [q.id]: [e.target.value] }))}
                  placeholder="Type your answer"
                  className="mt-3 w-48 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              ) : (
                <div className="mt-3 space-y-2">
                  {q.options.map((o, oi) => {
                    const v = String(oi);
                    const chosen = (ans[q.id] || []).includes(v);
                    const isKey = !!it && it.key.includes(v);
                    return (
                      <label
                        key={oi}
                        className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${
                          isKey ? "border-emerald-400 bg-emerald-50" : chosen && it ? "border-red-300 bg-red-50" : "border-slate-200"
                        }`}
                      >
                        <input
                          type={isMulti(q) ? "checkbox" : "radio"}
                          name={q.id}
                          disabled={!!res}
                          checked={chosen}
                          onChange={() => pick(q, v)}
                          className="mt-1"
                        />
                        <MathText>{o}</MathText>
                      </label>
                    );
                  })}
                </div>
              )}
              {it && (
                <p className={`mt-2 text-xs font-medium ${it.verdict === "CORRECT" ? "text-emerald-600" : it.verdict === "SKIPPED" ? "text-slate-400" : "text-red-600"}`}>
                  {it.verdict === "CORRECT" ? "Correct" : it.verdict === "SKIPPED" ? "Not answered" : "Wrong"}
                  {isNumeric(q) && it.key.length ? ` — answer: ${it.key[0]}` : ""}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {qs.length > 0 && !res && (
        <button
          onClick={check}
          disabled={busy}
          className="mt-6 rounded-md bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Checking…" : "Check my answers"}
        </button>
      )}
      {res && (
        <button onClick={() => { setRes(null); setAns({}); window.scrollTo({ top: 0 }); }} className="mt-6 rounded-md border border-slate-300 px-5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Practise again
        </button>
      )}
    </div>
  );
}
