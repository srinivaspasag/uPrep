"use client";

import { useCallback, useEffect, useState } from "react";

// Exam PIN: shows the admin a 4-digit PIN to read out in the exam hall. While
// it is on, every student needs it to start the test. It works for the exam's
// full time, then closes by itself.
type Resit = { pin: string; startsAt: number; expiresAt: number; entered: number };

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? h + "h " : ""}${String(m).padStart(h ? 2 : 1, "0")}m ${String(s % 60).padStart(2, "0")}s`;
};

export default function ResitPanel({ testId }: { testId: string }) {
  const [resit, setResit] = useState<Resit | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);

  const load = useCallback(async () => {
    const r = await fetch(`/api/cmds/tests/${testId}/resit`);
    if (r.status === 403) return setAllowed(false);
    const d = await r.json().catch(() => ({}));
    setResit(d.resit || null);
  }, [testId]);

  useEffect(() => {
    load();
    const t = setInterval(() => { tick((n) => n + 1); }, 1000);
    const p = setInterval(load, 15000);
    return () => { clearInterval(t); clearInterval(p); };
  }, [load]);

  if (!allowed) return null; // admin-only: teachers never see this

  const left = resit ? resit.expiresAt - Date.now() : 0;
  const open = !!resit && left > 0;

  async function make() {
    setBusy(true);
    const d = await fetch(`/api/cmds/tests/${testId}/resit`, { method: "POST" }).then((r) => r.json());
    if (d.error) alert(d.error);
    setResit(d.resit || null);
    setBusy(false);
  }
  async function close() {
    if (!confirm("Turn the PIN off now? Students can then start the test without a PIN (if it is still open).")) return;
    setBusy(true);
    await fetch(`/api/cmds/tests/${testId}/resit`, { method: "DELETE" });
    setResit(null);
    setBusy(false);
  }

  return (
    <div className="rounded-xl bg-white p-5 ring-1 ring-black/5">
      <label className="block text-sm font-medium text-slate-700">Exam PIN</label>
      <p className="mt-1 text-xs text-slate-500">
        Turn this on to make students enter a 4-digit PIN before the test opens. Read the PIN out in the exam hall.
        It stays valid for the exam&apos;s full time and then closes by itself. Only an admin can see it.
      </p>
      {open ? (
        <div className="mt-4 flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs font-medium uppercase text-slate-400">PIN for the exam hall</div>
            <div className="mt-1 font-mono text-5xl font-bold tracking-[0.3em] text-slate-800" data-testid="resit-pin">
              {resit!.pin}
            </div>
          </div>
          <div className="text-sm text-slate-600">
            <div>Closes in <b className="text-red-600">{mmss(left)}</b></div>
            <div className="mt-1">{resit!.entered} student{resit!.entered === 1 ? "" : "s"} entered it</div>
          </div>
          <div className="flex gap-2">
            <button onClick={make} disabled={busy} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
              New PIN
            </button>
            <button onClick={close} disabled={busy} className="rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50">
              Turn off
            </button>
          </div>
        </div>
      ) : (
        <button onClick={make} disabled={busy} className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
          {busy ? "Making…" : "Turn on PIN & show it"}
        </button>
      )}
    </div>
  );
}
