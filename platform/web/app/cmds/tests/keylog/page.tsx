"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";
import { fmtWhen, what, type KeyLogItem } from "../KeyLogPanel";

// Key change log across all tests: this week / this month / all / a date range,
// grouped by test, with a download.
type Range = "week" | "month" | "all";
export default function KeyLogPage() {
  const [range, setRange] = useState<Range>("week");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [items, setItems] = useState<KeyLogItem[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    setItems(null);
    const q = from || to ? `from=${from}&to=${to}` : `range=${range}`;
    fetch(`/api/cmds/keylog?${q}`)
      .then((r) => r.json())
      .then((d) => (d.error ? setErr(d.error) : setItems(d.items || [])))
      .catch(() => setErr("Couldn't load the log"));
  }, [range, from, to]);

  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: KeyLogItem[] }>();
    for (const i of items || []) {
      if (!m.has(i.testId)) m.set(i.testId, { name: i.testName, rows: [] });
      m.get(i.testId)!.rows.push(i);
    }
    return Array.from(m.entries());
  }, [items]);

  function download() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Date", "Test", "Question", "Section", "Change", "Changed by", "Students affected"].map(esc).join(",")].concat(
      (items || []).map((i) => [fmtWhen(i.at), i.testName, i.qNo, i.section, what(i), i.by, i.students].map(esc).join(","))
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
    a.download = `key-change-log-${from || to ? "custom" : range}.csv`;
    a.click();
  }

  const tab = (r: Range, label: string) => (
    <button
      onClick={() => {
        setFrom("");
        setTo("");
        setRange(r);
      }}
      className={`rounded-full px-3 py-1 text-sm ${!from && !to && range === r ? "bg-blue-600 text-white" : "text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50"}`}
      data-testid={`range-${r}`}
    >
      {label}
    </button>
  );

  return (
    <CmdsShell>
      <div className="mx-auto max-w-5xl px-6 py-6">
        <h1 className="text-2xl font-light text-slate-700">Key change log</h1>
        <p className="text-sm text-slate-500">Every answer-key change on a test — who changed it, when, old key → new key, and how many students&apos; marks moved.</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {tab("week", "This week")}
          {tab("month", "This month")}
          {tab("all", "All")}
          <span className="mx-2 text-slate-300">|</span>
          <label className="text-xs text-slate-500">
            From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 rounded border border-slate-300 px-2 py-1 text-sm" />
          </label>
          <label className="text-xs text-slate-500">
            To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 rounded border border-slate-300 px-2 py-1 text-sm" />
          </label>
          <button onClick={download} disabled={!items?.length} className="ml-auto rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50" data-testid="keylog-download">
            Download (Excel)
          </button>
        </div>

        {err && <p className="mt-4 text-red-600">{err}</p>}
        {items === null && !err && <p className="mt-6 text-slate-400">Loading…</p>}
        {items && (
          <>
            <p className="mt-4 text-sm text-slate-600" data-testid="keylog-summary">
              <b>{items.length}</b> change{items.length === 1 ? "" : "s"} in <b>{groups.length}</b> test{groups.length === 1 ? "" : "s"} ·{" "}
              {items.filter((i) => i.source === "edit").length} key edit(s), {items.filter((i) => i.source === "grace").length} grace-mark change(s)
            </p>
            {items.length === 0 && <p className="mt-6 rounded-xl bg-white p-6 text-center text-slate-500 ring-1 ring-black/5">No key changes in this period.</p>}
            <div className="mt-3 space-y-4">
              {groups.map(([id, g]) => (
                <section key={id} className="rounded-xl bg-white p-4 ring-1 ring-black/5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-medium text-slate-700">{g.name}</h2>
                    <Link href={`/cmds/tests/${id}/edit`} className="text-xs text-blue-600 hover:underline">
                      Open test
                    </Link>
                  </div>
                  <table className="mt-2 w-full text-sm">
                    <tbody>
                      {g.rows.map((i) => (
                        <tr key={i.id} className="border-t border-slate-100">
                          <td className="w-44 py-1.5 text-slate-500">{fmtWhen(i.at)}</td>
                          <td className="w-28 py-1.5">Q{i.qNo}{i.section ? <span className="ml-1 text-xs text-slate-400">({i.section})</span> : null}</td>
                          <td className="py-1.5 font-medium text-slate-700">{what(i)}</td>
                          <td className="py-1.5 text-slate-600">{i.by}</td>
                          <td className="w-32 py-1.5 text-right text-slate-600">{i.students} student{i.students === 1 ? "" : "s"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </CmdsShell>
  );
}
