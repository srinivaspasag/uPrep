"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";
import { getSession, type UprepSession } from "@/lib/session";
import { isAdminProfile } from "@/lib/roles";

type Program = {
  id: string;
  name: string;
  code: string | null;
  description: string;
  isOffline: boolean;
  sectionCount: number;
};

type SharedCourse = { id: string; name: string; granted?: boolean; fromPrograms?: string[] };

export default function CmdsProgramsPage() {
  const [session, setSession] = useState<UprepSession | null>(null);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [sharedCourses, setSharedCourses] = useState<SharedCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    setSession(getSession());
  }, []);

  async function load() {
    setLoading(true);
    const safe = (url: string) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
    try {
      const [prog, crs] = await Promise.all([
        safe("/api/cmds/programs"),
        safe("/api/cmds/enroll?courses=1"),
      ]);
      setPrograms(prog.programs || []);
      setSharedCourses((crs.courses || []).filter((c: SharedCourse) => c.granted));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  // Group granted courses by the provider program they currently belong to
  // (resolved fresh server-side, not frozen at grant time — see
  // lib/grants.ts's resolveGrantedProgramGroups). A course with no matching
  // program (granted individually, or its source program was since
  // restructured) falls into "Other courses". A course can legitimately
  // appear under more than one group when programs share a subject.
  const groupedSharedCourses = useMemo(() => {
    const groups = new Map<string, SharedCourse[]>();
    const other: SharedCourse[] = [];
    for (const c of sharedCourses) {
      if (!c.fromPrograms || c.fromPrograms.length === 0) {
        other.push(c);
        continue;
      }
      for (const pname of c.fromPrograms) {
        const list = groups.get(pname) || [];
        list.push(c);
        groups.set(pname, list);
      }
    }
    return { groups: Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0])), other };
  }, [sharedCourses]);

  // Reuses the same real legacy org-service call (removeProgram) the
  // Academic Structure page's Program column already goes through — this
  // just gives Programs its own delete instead of requiring a trip through
  // Edit Academic Structure to remove one.
  async function deleteProgram(p: Program) {
    if (
      !window.confirm(
        `Delete "${p.name}"? This removes the program${p.sectionCount ? ` and its ${p.sectionCount} section(s)` : ""}.`
      )
    )
      return;
    setDeletingId(p.id);
    try {
      const res = await fetch(`/api/cmds/tools/academic?kind=program&id=${encodeURIComponent(p.id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || "Failed to delete program");
        return;
      }
      load();
    } finally {
      setDeletingId(null);
    }
  }

  async function create() {
    setError("");
    if (!name.trim()) return setError("Program name is required.");
    setSaving(true);
    try {
      const res = await fetch("/api/cmds/programs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description, userId: session?.id }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || "Create failed");
        return;
      }
      setName("");
      setDescription("");
      setOpen(false);
      load();
    } finally {
      setSaving(false);
    }
  }

  const filteredPrograms = programs.filter((p) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || (p.code || "").toLowerCase().includes(q);
  });

  return (
    <CmdsShell active="programs">
      <div className="mx-auto max-w-[1000px] px-8 py-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-light text-slate-700">Programs</h1>
          <div className="flex items-center gap-3">
            {!loading && programs.length > 0 && (
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search programs…"
                className="w-56 rounded border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500"
              />
            )}
            {isAdminProfile(session?.profile) && (
              <button
                onClick={() => setOpen(true)}
                className="whitespace-nowrap rounded bg-[#e8443b] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#d13a32]"
              >
                + Create Program
              </button>
            )}
          </div>
        </div>

        {error && !open && (
          <div className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
            {error}
          </div>
        )}

        {!loading && sharedCourses.length > 0 && (
          <div className="mt-6 rounded-lg border border-indigo-100 bg-indigo-50/50 p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wide text-indigo-700">
                  Shared with your institute
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Content a super admin granted to you. Assign a course to a Program in Academic
                  Structure to make it visible to students.
                </p>
              </div>
              <Link
                href="/cmds/tools/academic"
                className="rounded bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
              >
                Assign in Academic Structure →
              </Link>
            </div>

            {groupedSharedCourses.groups.map(([programName, courses]) => (
              <div key={programName} className="mt-4">
                <div className="text-xs font-medium text-slate-400">{programName}</div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {courses.map((c) => (
                    <div
                      key={c.id}
                      className="rounded border border-slate-100 bg-white px-3 py-2 text-sm text-slate-700"
                    >
                      {c.name}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {groupedSharedCourses.other.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-medium text-slate-400">Other courses</div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {groupedSharedCourses.other.map((c) => (
                    <div
                      key={c.id}
                      className="rounded border border-slate-100 bg-white px-3 py-2 text-sm text-slate-700"
                    >
                      {c.name}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-6">
          {loading ? (
            <div className="py-12 text-center text-slate-400">Loading programs…</div>
          ) : programs.length === 0 ? (
            <div className="rounded border border-dashed border-slate-200 py-16 text-center">
              <div className="text-4xl">📚</div>
              <div className="mt-3 text-slate-500">No programs yet</div>
              <div className="mt-1 text-sm text-slate-400">
                Create a program to organize content and enroll students.
              </div>
            </div>
          ) : filteredPrograms.length === 0 ? (
            <div className="rounded border border-dashed border-slate-200 py-16 text-center">
              <div className="text-4xl">🔍</div>
              <div className="mt-3 text-slate-500">No programs match &quot;{query}&quot;</div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPrograms.map((p) => (
                <div
                  key={p.id}
                  className="relative rounded-lg border border-slate-200 p-4 transition hover:shadow-md"
                >
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      deleteProgram(p);
                    }}
                    disabled={deletingId === p.id}
                    title="Delete program"
                    className="absolute right-3 top-3 rounded px-1.5 py-0.5 text-xs text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                  >
                    {deletingId === p.id ? "…" : "✕"}
                  </button>
                  <Link href={`/cmds/programs/${p.id}`} className="block">
                    <div className="flex items-start justify-between pr-6">
                      <div className="text-base font-medium text-slate-800">{p.name}</div>
                      {p.isOffline && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-600">
                          Offline
                        </span>
                      )}
                    </div>
                    {p.description && (
                      <div className="mt-1 line-clamp-2 text-sm text-slate-500">{p.description}</div>
                    )}
                    <div className="mt-3 flex items-center gap-3 text-xs text-slate-400">
                      <span>🏫 {p.sectionCount} section(s)</span>
                      {p.code && <span>#{p.code}</span>}
                    </div>
                    <div className="mt-3 text-xs font-medium text-blue-600">Manage program →</div>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-[420px] rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-800">Create Program</h3>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-slate-600">Program name*</span>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
                placeholder="e.g. NEET 2027"
              />
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-slate-600">Description</span>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="h-20 w-full rounded border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-500"
              />
            </label>
            {error && <div className="mt-2 text-sm text-red-600">{error}</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setOpen(false)}
                className="rounded px-3 py-1.5 text-sm text-slate-500 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={create}
                disabled={saving}
                className="rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? "Creating…" : "Create"}
              </button>
            </div>
          </div>
        </div>
      )}
    </CmdsShell>
  );
}
