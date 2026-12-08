"use client";

import { randomAccessPassword } from "@/lib/accessPassword";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CmdsShell from "@/components/CmdsShell";
import PrepPlanForm, { type PlanInput, type Staff } from "@/components/PrepPlanForm";

// One planned test: each faculty's part with its questions. The faculty adds
// questions (write / import a PDF / pick from the Question Bank); the admin
// turns the plan into a test once every part is done.
// "![question](/uploads/…png)" → "🖼 picture" so picture questions read cleanly
const shortText = (t: string) => t.replace(/!\[[^\]]*\]\([^)]*\)/g, " 🖼 picture ").replace(/\s+/g, " ").trim();
type Q = { id: string; text: string; type: string; hasKey: boolean; published?: boolean; topic?: string };
type Topic = { name: string; target: number; done: number; reviewed: boolean };
type Status = "draft" | "submitted" | "approved" | "changes";
type Part = { id: string; subject: string; facultyId: string; facultyName: string; target: number; done: number; pending: number; complete: boolean; status: Status; reviewNote: string; allReviewed: boolean; topics: Topic[]; questions: Q[] };
type Plan = { id: string; name: string; category: string; dueDate: string; testDate: string; testTime: string; testId: string; parts: Part[]; target: number; done: number; pending: number; ready: boolean };

export default function PrepPlanPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [data, setData] = useState<{ me: string; isAdmin: boolean; plan: Plan } | null>(null);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState<Part | null>(null);
  const [making, setMaking] = useState(false);

  const load = useCallback(() => {
    fetch(`/api/cmds/prep/${params.id}`)
      .then((r) => r.json())
      .then((d) => (d.error ? setErr(d.error) : setData(d)))
      .catch(() => setErr("Couldn't load the plan"));
  }, [params.id]);
  useEffect(load, [load]);
  useEffect(() => {
    if (data?.isAdmin && !staff.length)
      fetch("/api/cmds/prep")
        .then((r) => r.json())
        .then((d) => setStaff(d.staff || []));
  }, [data?.isAdmin, staff.length]);

  async function change(partId: string, body: { add?: string[]; remove?: string[]; topic?: string; tag?: Record<string, string> }) {
    const r = await fetch(`/api/cmds/prep/${params.id}/questions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partId, ...body }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) alert(d.error || "Couldn't change the questions");
    load();
  }

  async function reviewTopic(partId: string, topic: string, value: boolean) {
    const r = await fetch(`/api/cmds/prep/${params.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partId, action: "topic", topic, value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) alert(d.error || "Couldn't save");
    load();
  }

  async function review(partId: string, action: "submit" | "approve" | "changes") {
    let note = "";
    if (action === "changes") {
      note = prompt("What does the faculty need to change?") || "";
      if (!note.trim()) return;
    }
    const r = await fetch(`/api/cmds/prep/${params.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ partId, action, note }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) alert(d.error || "Couldn't save");
    load();
  }

  async function saveEdit(p: PlanInput) {
    const r = await fetch(`/api/cmds/prep/${params.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return d.error || "Couldn't save";
    setEditing(false);
    load();
  }

  async function remove() {
    if (!confirm("Delete this plan? The questions stay in the Question Bank.")) return;
    await fetch(`/api/cmds/prep/${params.id}`, { method: "DELETE" });
    router.push("/cmds/prep");
  }

  if (err) return <CmdsShell><p className="mx-auto max-w-4xl px-6 py-8 text-red-600">{err}</p></CmdsShell>;
  if (!data) return <CmdsShell><p className="mx-auto max-w-4xl px-6 py-8 text-slate-400">Loading…</p></CmdsShell>;
  const { plan, me, isAdmin } = data;
  const back = encodeURIComponent(`/cmds/prep/${plan.id}`);

  return (
    <CmdsShell>
      <div className="mx-auto max-w-4xl px-6 py-6">
        <Link href="/cmds/prep" className="text-sm text-blue-600 hover:underline">
          ← Question Preparation
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-light text-slate-700">{plan.name}</h1>
            <p className="text-sm text-slate-500">
              {plan.category && <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium">{plan.category}</span>}
              {plan.testDate && (
                <>
                  <b>Test on {new Date(plan.testDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}{plan.testTime ? ` at ${plan.testTime}` : ""}</b> ·{" "}
                </>
              )}
              {plan.dueDate && <>Questions needed by {new Date(plan.dueDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} · </>}
              <b>{plan.done}</b> of {plan.target} done · <span className={plan.pending ? "text-amber-700" : "text-green-700"}>{plan.pending} pending</span>
            </p>
          </div>
          {isAdmin && !editing && (
            <div className="flex gap-2 text-sm">
              {!plan.testId && (
                <button
                  onClick={() => plan.ready && setMaking(true)}
                  disabled={!plan.ready}
                  title={plan.ready ? "" : "Approve every subject first"}
                  className={`rounded px-3 py-1.5 font-medium text-white ${plan.ready ? "bg-green-600" : "cursor-not-allowed bg-slate-300"}`}
                  data-testid="create-test"
                >
                  {plan.ready ? "✅ Ready — Publish test" : "Publish test"}
                </button>
              )}
              <button onClick={() => setEditing(true)} className="rounded px-3 py-1.5 text-slate-600 ring-1 ring-slate-300 hover:bg-slate-50">
                Edit plan
              </button>
              <button onClick={remove} className="rounded px-3 py-1.5 text-red-600 hover:bg-red-50">
                Delete
              </button>
            </div>
          )}
        </div>

        {!plan.testId && !plan.ready && (
          <p className="mt-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800" data-testid="not-approved">
            The test can be created only when <b>every subject is approved</b>. Still waiting:{" "}
            {plan.parts
              .filter((p) => !p.complete || p.status !== "approved")
              .map((p) => `${p.subject} (${!p.complete ? `${p.pending} question(s) pending` : p.status === "submitted" ? "in review" : p.status === "changes" ? "sent back" : "not approved"})`)
              .join(", ")}
            .
          </p>
        )}

        {plan.testId && (
          <p className="mt-3 rounded bg-green-50 px-3 py-2 text-sm text-green-800">
            The test is published from this plan.{" "}
            <Link href={`/cmds/tests/${plan.testId}/edit`} className="font-medium underline">
              Open the test
            </Link>
            . Questions added here now won&apos;t go into it.
            {isAdmin && (
              <>
                {" "}
                <Link
                  href={`/cmds/tests/schedule?testId=${plan.testId}${plan.testDate ? `&start=${plan.testDate}T${plan.testTime || "09:00"}` : ""}`}
                  className="font-medium underline"
                  data-testid="schedule-link"
                >
                  Scheduled{plan.testDate ? ` for ${new Date(plan.testDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}${plan.testTime ? ` ${plan.testTime}` : ""}` : ""} — change the schedule →
                </Link>
              </>
            )}
          </p>
        )}

        {editing && (
          <div className="mt-4">
            <PrepPlanForm
              staff={staff}
              submitLabel="Save changes"
              initial={{ name: plan.name, category: plan.category, dueDate: plan.dueDate, testDate: plan.testDate, testTime: plan.testTime, parts: plan.parts.map((p) => ({ id: p.id, subject: p.subject, facultyId: p.facultyId, target: p.target, topicsText: (p.topics || []).map((t) => `${t.name}:${t.target}`).join(", ") })) }}
              onSubmit={saveEdit}
              onCancel={() => setEditing(false)}
            />
          </div>
        )}

        {making && <MakeTest plan={plan} onClose={() => setMaking(false)} onDone={load} />}

        <div className="mt-5 space-y-4">
          {plan.parts.map((part) => {
            const can = isAdmin || part.facultyId === me;
            const ref = `${plan.id}.${part.id}`;
            return (
              <section key={part.id} className="rounded-xl bg-white p-4 ring-1 ring-black/5" data-testid={`part-${part.subject}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-medium text-slate-700">
                      {part.subject} <span className="font-normal text-slate-500">· {part.facultyName}{part.facultyId === me ? " (you)" : ""}</span>
                    </h2>
                    <p className="text-sm text-slate-500">
                      {part.done} of {part.target} done ·{" "}
                      {part.complete ? <span className="text-green-700">✅ Done</span> : <span className="font-medium text-amber-700">{part.pending} pending</span>}
                      {" · "}
                      {part.status === "approved" ? (
                        <span className="font-medium text-green-700" data-testid="status-approved">✅ Approved</span>
                      ) : part.status === "submitted" ? (
                        <span className="font-medium text-blue-700" data-testid="status-submitted">🔎 Waiting for review</span>
                      ) : part.status === "changes" ? (
                        <span className="font-medium text-red-600" data-testid="status-changes">↩ Sent back</span>
                      ) : (
                        <span className="text-slate-400">Not sent for review</span>
                      )}
                    </p>
                  </div>
                  {can && !plan.testId && (
                    <div className="flex flex-wrap gap-2 text-sm">
                      <Link href={`/cmds/questions/new?prep=${ref}&back=${back}`} className="rounded bg-blue-600 px-3 py-1.5 text-white">
                        + Write a question
                      </Link>
                      <Link href={`/cmds/questions/import?prep=${ref}`} className="rounded px-3 py-1.5 text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50">
                        Import from PDF
                      </Link>
                      <button onClick={() => setPicking(part)} className="rounded px-3 py-1.5 text-blue-700 ring-1 ring-blue-200 hover:bg-blue-50">
                        Pick from Question Bank
                      </button>
                    </div>
                  )}
                </div>
                {part.status === "changes" && part.reviewNote && (
                  <p className="mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
                    <b>Admin asked for changes:</b> {part.reviewNote}
                  </p>
                )}
                {!plan.testId && (
                  <div className="mt-2 flex flex-wrap gap-2 text-sm">
                    {can && part.complete && !part.allReviewed && part.status !== "approved" && (
                      <span className="self-center text-xs text-amber-700">Review every topic, then send to the admin.</span>
                    )}
                    {can && part.complete && part.allReviewed && (part.status === "draft" || part.status === "changes") && (
                      <button onClick={() => review(part.id, "submit")} className="rounded bg-indigo-600 px-3 py-1.5 font-medium text-white" data-testid={`submit-${part.subject}`}>
                        Send to admin for approval
                      </button>
                    )}
                    {isAdmin && part.complete && part.allReviewed && part.status !== "approved" && (
                      <button onClick={() => review(part.id, "approve")} className="rounded bg-green-600 px-3 py-1.5 font-medium text-white" data-testid={`approve-${part.subject}`}>
                        ✅ Approve
                      </button>
                    )}
                    {isAdmin && part.complete && part.status === "submitted" && (
                      <button onClick={() => review(part.id, "changes")} className="rounded px-3 py-1.5 text-red-600 ring-1 ring-red-200 hover:bg-red-50">
                        ↩ Send back
                      </button>
                    )}
                  </div>
                )}
                <div className="mt-2 h-1.5 rounded bg-slate-100">
                  <div className="h-1.5 rounded bg-green-500" style={{ width: `${Math.min(100, (100 * part.done) / part.target)}%` }} />
                </div>
                {part.topics.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs" data-testid="topic-chips">
                    {part.topics.map((t) => (
                      <span key={t.name} className={`rounded-full px-2.5 py-1 ring-1 ${t.done >= t.target ? "bg-green-50 text-green-800 ring-green-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
                        {t.name}: {t.done}/{t.target}{t.reviewed ? " · ✔ reviewed" : ""}
                      </span>
                    ))}
                  </div>
                )}
                {(part.topics.length ? [...part.topics.map((t) => t.name), ""] : [""]).map((tn) => {
                  const qs = part.questions.filter((q) => (part.topics.length ? (q.topic || "") === tn : true));
                  if (!qs.length) return null;
                  return (
                    <div key={tn || "none"} className="mt-3">
                      {part.topics.length > 0 && (
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tn || "No topic yet"}</h3>
                          {tn && can && !plan.testId && (() => {
                            const t = part.topics.find((x) => x.name === tn)!;
                            return t.reviewed ? (
                              <button onClick={() => reviewTopic(part.id, tn, false)} className="rounded bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 ring-1 ring-green-200" data-testid={`unreview-${tn}`}>
                                ✔ Reviewed — undo
                              </button>
                            ) : (
                              <button onClick={() => reviewTopic(part.id, tn, true)} disabled={t.done < t.target} title={t.done < t.target ? "Add all the questions of this topic first" : ""} className="rounded bg-indigo-600 px-2 py-0.5 text-xs font-medium text-white disabled:bg-slate-300" data-testid={`review-${tn}`}>
                                Mark topic reviewed
                              </button>
                            );
                          })()}
                        </div>
                      )}
                      <ol className="divide-y divide-slate-100 text-sm">
                        {qs.map((q, i) => (
                          <li key={q.id} className="flex items-start gap-3 py-1.5">
                            <span className="w-6 shrink-0 text-right text-slate-400">{i + 1}.</span>
                            <span className="flex-1 text-slate-700">
                              {shortText(q.text) || <i className="text-slate-400">(picture question)</i>}
                              {!q.hasKey && <span className="ml-2 rounded bg-red-50 px-1.5 text-xs text-red-700">no answer key</span>}
                            </span>
                            <span className="shrink-0 text-xs text-slate-400">{q.type}</span>
                            {can && !plan.testId && part.topics.length > 0 && (
                              <select value={q.topic || ""} onChange={(e) => change(part.id, { tag: { [q.id]: e.target.value } })} className="shrink-0 rounded border border-slate-200 px-1 py-0.5 text-xs" aria-label="Topic">
                                <option value="">No topic</option>
                                {part.topics.map((t) => (
                                  <option key={t.name} value={t.name}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            {can && (
                              <>
                                <Link href={`/cmds/questions/${q.id}/edit?back=${back}`} className="shrink-0 text-xs text-blue-600 hover:underline">
                                  Edit
                                </Link>
                                {!plan.testId && (
                                  <button onClick={() => change(part.id, { remove: [q.id] })} className="shrink-0 text-xs text-red-600 hover:underline">
                                    Take out
                                  </button>
                                )}
                              </>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
      </div>
      {picking && (
        <PickModal
          part={picking}
          taken={new Set(plan.parts.flatMap((p) => p.questions.map((q) => q.id)))}
          onClose={() => setPicking(null)}
          onAdd={async (ids, topic) => {
            await change(picking.id, { add: ids, topic });
            setPicking(null);
          }}
        />
      )}
    </CmdsShell>
  );
}

// Pick existing questions of this institute from the Question Bank.
function PickModal({ part, taken, onClose, onAdd }: { part: Part; taken: Set<string>; onClose: () => void; onAdd: (ids: string[], topic: string) => Promise<void> }) {
  const [all, setAll] = useState<(Q & { shared?: boolean })[] | null>(null);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [topic, setTopic] = useState(part.topics.find((t) => t.done < t.target)?.name || "");
  useEffect(() => {
    fetch("/api/cmds/tests?publishedFilter=BOTH")
      .then((r) => r.json())
      .then((d) => setAll((d.questions || []).filter((x: any) => !x.shared)));
  }, []);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (all || []).filter((x) => !taken.has(x.id) && words.every((w) => x.text.toLowerCase().includes(w))).slice(0, 200);
  }, [all, q, taken]);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl">
        <div className="border-b p-4">
          <h3 className="font-medium text-slate-700">Pick questions for {part.subject}</h3>
          {part.topics.length > 0 && (
            <label className="mt-2 block text-sm text-slate-600">
              Add under topic{" "}
              <select value={topic} onChange={(e) => setTopic(e.target.value)} className="ml-1 rounded border border-slate-300 px-2 py-1" data-testid="pick-topic">
                <option value="">No topic yet</option>
                {part.topics.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.done}/{t.target})
                  </option>
                ))}
              </select>
            </label>
          )}
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search question text…" className="mt-2 w-full rounded border border-slate-300 px-3 py-1.5 text-sm" />
        </div>
        <div className="flex-1 overflow-y-auto p-2 text-sm">
          {!all && <p className="p-4 text-slate-400">Loading…</p>}
          {all && shown.length === 0 && <p className="p-4 text-slate-400">No questions match.</p>}
          {shown.map((x) => (
            <label key={x.id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 hover:bg-slate-50">
              <input type="checkbox" className="mt-1" checked={sel.includes(x.id)} onChange={() => toggle(x.id)} />
              <span className="flex-1">{shortText(x.text) || <i className="text-slate-400">(picture question)</i>}</span>
              <span className="text-xs text-slate-400">{x.type}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between border-t p-3 text-sm">
          <span className="text-slate-500">
            {sel.length} selected · {part.pending} still needed
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded px-3 py-1.5 text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button
              disabled={!sel.length || busy}
              onClick={async () => {
                setBusy(true);
                await onAdd(sel, topic);
              }}
              className="rounded bg-blue-600 px-3 py-1.5 font-medium text-white disabled:opacity-50"
            >
              Add {sel.length || ""} question{sel.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Admin: publish the plan's questions and create the test — one section per
// subject, questions in the order they were added.
function MakeTest({ plan, onClose, onDone }: { plan: Plan; onClose: () => void; onDone: () => void }) {
  const [durationMin, setDuration] = useState(Math.max(30, Math.round(plan.target * 1.2)));
  const [positive, setPositive] = useState(4);
  const [negative, setNegative] = useState(1);
  const [password, setPassword] = useState("");
  const [date, setDate] = useState(plan.testDate || "");
  const [time, setTime] = useState(plan.testTime || "09:00");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const noKey = plan.parts.flatMap((p) => p.questions.filter((q) => !q.hasKey).map(() => p.subject));
  const parts = plan.parts.filter((p) => p.questions.length);

  async function go() {
    setErr("");
    setBusy(true);
    try {
      // re-check on the server: every subject must be approved right now
      const fresh = await fetch(`/api/cmds/prep/${plan.id}`).then((r) => r.json());
      if (!fresh.plan?.ready) throw new Error("Every subject must be approved first — someone may have changed a subject. Reload the plan.");
      const drafts = parts.flatMap((p) => p.questions.filter((q) => !q.published).map((q) => q.id));
      if (drafts.length) {
        const pub = await fetch("/api/cmds/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: drafts }) }).then((r) => r.json());
        if (pub.error) throw new Error(pub.error);
        const failed = (pub.results || []).filter((r: any) => r.status !== "PUBLISHED");
        if (failed.length) throw new Error(`${failed.length} question(s) couldn't be published (${failed[0].message || failed[0].status}). Fix them and try again.`);
      }
      const t = await fetch("/api/cmds/tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: plan.name,
          category: plan.category || undefined,
          durationMin,
          password: password.trim(),
          sections: parts.map((p) => ({ name: p.subject, positive, negative, questionIds: p.questions.map((q) => q.id) })),
        }),
      }).then((r) => r.json());
      if (t.error || !t.id) throw new Error(t.error || "The test wasn't created");
      await fetch(`/api/cmds/prep/${plan.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ testId: t.id, testDate: date, testTime: time }) });
      // publish = the test goes live for students at the planned date and time
      const sch = await fetch("/api/cmds/tests/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testId: t.id, startAt: new Date(`${date}T${time || "09:00"}`).getTime(), endAt: 0, durationMin }),
      }).then((r) => r.json());
      if (sch.error) throw new Error(`The test was created but couldn't be scheduled: ${sch.error}. Schedule it from Tools → Schedule a Test.`);
      onClose();
      onDone();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }

  const input = "ml-2 w-20 rounded border border-slate-300 px-2 py-1";
  return (
    <div className="mt-4 rounded-xl bg-white p-4 ring-1 ring-black/5" data-testid="make-test">
      <h3 className="font-medium text-slate-700">Publish the test “{plan.name}”</h3>
            <p className="mt-1 text-sm text-slate-500">
        {parts.map((p) => `${p.subject}: ${p.questions.length}`).join(" · ")} — one section per subject. Publishing creates the test and schedules it for the date and time below; results stay hidden from students.
      </p>
      {noKey.length > 0 && <p className="mt-1 text-sm text-red-700">{noKey.length} question(s) have no answer key — add the keys first.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <label className="flex items-center">
          Access password <span className="ml-0.5 text-red-600">*</span>
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="required" data-testid="plan-password" className="ml-2 w-40 rounded border border-slate-300 px-2 py-1" />
        </label>
        <button type="button" onClick={() => setPassword(randomAccessPassword())} className="rounded border border-slate-300 px-2 py-1 text-slate-600 hover:bg-slate-50">
          Generate
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <label className="flex items-center">
          Test date <span className="ml-0.5 text-red-600">*</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} data-testid="publish-date" className="ml-2 rounded border border-slate-300 px-2 py-1" />
        </label>
        <label className="flex items-center">
          Time
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} data-testid="publish-time" className="ml-2 rounded border border-slate-300 px-2 py-1" />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-600">
        <label>
          Minutes <input type="number" min={1} className={input} value={durationMin} onChange={(e) => setDuration(Number(e.target.value))} />
        </label>
        <label>
          Marks for correct <input type="number" min={1} className={input} value={positive} onChange={(e) => setPositive(Number(e.target.value))} />
        </label>
        <label>
          Minus for wrong <input type="number" min={0} className={input} value={negative} onChange={(e) => setNegative(Number(e.target.value))} />
        </label>
      </div>
      {err && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <div className="mt-3 flex gap-2">
        <button disabled={busy || !plan.ready || !parts.length || noKey.length > 0 || !password.trim() || !date} onClick={go} className="rounded bg-green-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Publishing…" : `Publish test (${parts.reduce((s, p) => s + p.questions.length, 0)} questions)`}
        </button>
        <button onClick={onClose} className="rounded px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
      </div>
    </div>
  );
}
