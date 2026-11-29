"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import CmdsShell from "@/components/CmdsShell";
import { getSession } from "@/lib/session";
import { canManageContent } from "@/lib/roles";

type Program = { id: string; name: string; code: string | null; description: string; isOffline: boolean };
type Center = { id: string; name: string };
type Section = {
  id: string;
  name: string;
  centerId: string | null;
  programId?: string | null;
  courses?: { id: string; name: string }[];
};
type Counts = { teachers: number; students: number; content: number };

type TabKey = "content" | "members" | "students" | "organizations" | "marksheets" | "analytics";
const TABS: { key: TabKey; label: string }[] = [
  { key: "content", label: "Content" },
  { key: "members", label: "Members" },
  { key: "students", label: "Students" },
  { key: "organizations", label: "Organizations" },
  { key: "marksheets", label: "Upload Mark Sheets" },
  { key: "analytics", label: "Analytics" },
];

export default function ProgramDetailPage() {
  const params = useParams();
  const id = String(params.id);
  const [program, setProgram] = useState<Program | null>(null);
  const [centers, setCenters] = useState<Center[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [counts, setCounts] = useState<Counts>({ teachers: 0, students: 0, content: 0 });
  const [tab, setTab] = useState<TabKey>("content");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch(`/api/cmds/programs/${id}`)
      .then((r) => r.json())
      .then((d) => {
        setProgram(d.program || null);
        setCenters(d.centers || []);
        setSections(d.sections || []);
        setCounts(d.counts || { teachers: 0, students: 0, content: 0 });
      })
      .finally(() => setLoading(false));
  }, [id]);

  // `sections`/`centers` above are ORG-WIDE (the API returns every active
  // section/center in the org, not just this program's — ContentTab does
  // its own program-scoped filtering separately, further down). Without
  // this same filter here, the header below showed centers[0]/sections[0]
  // of the WHOLE ORG'S list — e.g. a totally unrelated program's section
  // name — because index 0 of an unfiltered list has no relationship to
  // the program actually being viewed. Found live: "JEE Online" showing
  // "AIPMT XII" (a different program's section) in its header.
  const programSections = useMemo(
    () => sections.filter((s) => !s.programId || s.programId === id),
    [sections, id]
  );
  const programCenters = useMemo(() => {
    const centerIds = new Set(programSections.map((s) => s.centerId).filter(Boolean));
    return centers.filter((c) => centerIds.has(c.id));
  }, [centers, programSections]);

  const searchPlaceholder =
    tab === "students" || tab === "members"
      ? "Search Students"
      : tab === "marksheets"
      ? "Search Mark Sheets"
      : "Search Content";

  return (
    <CmdsShell active="programs">
      {/* Program header */}
      <div className="border-b border-slate-200 bg-slate-50 px-8 py-4">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold text-slate-800">
                {loading ? "Program" : program?.name || "Program"}
              </h1>
              <Link href="/cmds/programs" className="text-xs text-blue-600 hover:underline">
                Change Program
              </Link>
            </div>
            <div className="mt-0.5 text-sm text-slate-500">
              {programCenters.length > 0 ? programCenters.map((c) => c.name).join(", ") : "No centers yet"}
              {" · "}
              {programSections.length > 0
                ? `${programSections.length} section${programSections.length === 1 ? "" : "s"}`
                : "No sections yet"}
            </div>
          </div>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-56 rounded border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-slate-500"
          />
        </div>
      </div>

      <div className="mx-auto flex max-w-[1100px]">
        {/* Left rail */}
        <aside className="w-[200px] shrink-0 border-r border-slate-100 py-6">
          <nav className="flex flex-col">
            {TABS.map((t) => {
              const badge =
                t.key === "members"
                  ? counts.teachers
                  : t.key === "students"
                  ? counts.students
                  : t.key === "content"
                  ? counts.content
                  : 0;
              return (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`flex items-center justify-between border-l-[3px] px-5 py-3 text-left text-[13px] ${
                    tab === t.key
                      ? "border-emerald-500 font-semibold text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {t.label}
                  {badge > 0 && <span className="text-xs text-slate-400">{badge}</span>}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main */}
        <main className="min-w-0 flex-1 px-8 py-6">
          {tab === "content" && (
            // Program-scoped centers, not org-wide: otherwise the center picker
            // defaults to the org's first center (e.g. "Online") even when this
            // program's sections all live under another one, and shows "No sections".
            <ContentTab query={query} programId={id} centers={programCenters} sections={programSections} />
          )}
          {tab === "members" && <PeopleTab profile="TEACHER" query={query} label="teachers" programId={id} />}
          {tab === "students" && <PeopleTab profile="STUDENT" query={query} label="students" programId={id} />}
          {tab === "organizations" && (
            <EmptyPanel
              title="Organizations"
              text="No organizations are sharing this program yet."
            />
          )}
          {tab === "analytics" && <ProgramAnalyticsTab programId={id} programName={program?.name || ""} />}
          {tab === "marksheets" && <MarkSheetsTab programId={id} />}
        </main>
      </div>
    </CmdsShell>
  );
}

// Content is published per Section (Program+Center+Section), matching legacy:
// an admin picks a Center then a Section, adds items to it (not yet visible
// to students), then bulk-selects rows and runs "Choose Operation" to
// actually publish (Make Visible), toggle download, or remove from section.
function ContentTab({
  query,
  programId,
  centers,
  sections,
}: {
  query: string;
  programId: string;
  centers: { id: string; name: string }[];
  sections: {
    id: string;
    name: string;
    centerId: string | null;
    programId?: string | null;
    courses?: { id: string; name: string }[];
  }[];
}) {
  const isAdmin = (getSession()?.profile || "").trim().toUpperCase() === "MANAGER";
  // Salesperson is excluded from content, matching legacy — Members/Students/
  // Marksheets tabs on this same page stay open to them, only Content doesn't.
  const canAccess = canManageContent(getSession()?.profile);

  const programSections = useMemo(
    () => sections.filter((s) => !s.programId || s.programId === programId),
    [sections, programId]
  );
  const [centerId, setCenterId] = useState("");
  const [sectionId, setSectionId] = useState("");

  useEffect(() => {
    if (!centerId && centers[0]) setCenterId(centers[0].id);
  }, [centers, centerId]);

  const centerSections = useMemo(
    () => programSections.filter((s) => !centerId || s.centerId === centerId),
    [programSections, centerId]
  );

  useEffect(() => {
    if (centerSections.length && !centerSections.some((s) => s.id === sectionId)) {
      setSectionId(centerSections[0].id);
    } else if (!centerSections.length && sectionId) {
      setSectionId("");
    }
  }, [centerSections, sectionId]);

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [op, setOp] = useState("");
  const [showPicker, setShowPicker] = useState(false);

  async function load() {
    if (!sectionId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const d = await (await fetch(`/api/cmds/content?sectionId=${sectionId}`)).json();
    setRows(d.resources || []);
    setChecked(new Set());
    setLoading(false);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId]);

  const visible = useMemo(
    () => rows.filter((r) => (r.title || "").toLowerCase().includes(query.toLowerCase())),
    [rows, query]
  );

  function toggleChecked(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setChecked((prev) => (prev.size === visible.length ? new Set() : new Set(visible.map((r) => r.id))));
  }

  async function applyOp() {
    if (!op || checked.size === 0 || !sectionId) return;
    setBusy(true);
    const items = visible.filter((r) => checked.has(r.id)).map((r) => ({ id: r.id, type: r.type }));
    await fetch("/api/cmds/content/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, action: op, sectionId }),
    });
    setOp("");
    setBusy(false);
    load();
  }

  if (!canAccess) {
    return <div className="py-16 text-center text-slate-400">You don&apos;t have access to Content.</div>;
  }

  const currentSection = centerSections.find((s) => s.id === sectionId);
  const grantedCourses = currentSection?.courses || [];

  return (
    <div>
      {sectionId && (
        <div className="mb-4 rounded-md bg-blue-50 px-4 py-3 text-sm ring-1 ring-blue-100">
          <div className="flex items-center justify-between">
            <span className="font-medium text-blue-900">
              Course subjects this section's students see in "My Courses"
            </span>
            <Link href="/cmds/tools/academic" className="text-xs text-blue-700 hover:underline">
              Manage in Academic Structure →
            </Link>
          </div>
          {grantedCourses.length === 0 ? (
            <p className="mt-1 text-blue-700">
              None assigned — this section grants no whole subjects yet, only the loose files listed below (if any).
            </p>
          ) : (
            <p className="mt-1 text-blue-700">
              {grantedCourses.map((c) => c.name).join(", ")}
            </p>
          )}
          <p className="mt-1 text-xs text-blue-500">
            This is separate from the table below — that's individual files added directly to this section; this is
            the whole-subject grant that drives the student's course list.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={centerId}
          onChange={(e) => setCenterId(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
        >
          {centers.length === 0 && <option value="">No centers</option>}
          {centers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={sectionId}
          onChange={(e) => setSectionId(e.target.value)}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
        >
          {centerSections.length === 0 && <option value="">No sections</option>}
          {centerSections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <div className="ml-auto flex items-center gap-2">
          {isAdmin && checked.size > 0 && (
            <>
              <select
                value={op}
                onChange={(e) => setOp(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Choose Operation ({checked.size})</option>
                <option value="visible">Make Visible</option>
                <option value="invisible">Make Invisible</option>
                <option value="enableDownload">Enable Download</option>
                <option value="disableDownload">Disable Download</option>
                <option value="removeFromSection">Remove From Section</option>
              </select>
              <button
                disabled={!op || busy}
                onClick={applyOp}
                className="rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
              >
                Go
              </button>
            </>
          )}
          {isAdmin && sectionId && (
            <button
              onClick={() => setShowPicker(true)}
              className="rounded bg-[#e8443b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#d13a32]"
            >
              + Add Content
            </button>
          )}
        </div>
      </div>

      <p className="mt-2 text-xs text-slate-400">
        Content added to a section is not shown to students until it&apos;s explicitly made
        Visible. (Org-wide hide/show is still set from Resources.)
      </p>

      <div className="mt-3 overflow-hidden rounded border border-slate-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="w-8 px-4 py-2">
                {isAdmin && visible.length > 0 && (
                  <input type="checkbox" checked={checked.size === visible.length} onChange={toggleAll} />
                )}
              </th>
              <th className="px-4 py-2 font-medium">Title</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Visibility</th>
              <th className="px-4 py-2 font-medium">Download</th>
            </tr>
          </thead>
          <tbody>
            {!sectionId ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  {centers.length === 0
                    ? "No centers set up for this program yet."
                    : "No sections in this center yet — create one from Academic Structure."}
                </td>
              </tr>
            ) : loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  Loading…
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                  No content added to this section yet
                </td>
              </tr>
            ) : (
              visible.map((r) => {
                const isVisible = Array.isArray(r.visibleSectionIds) && r.visibleSectionIds.includes(sectionId);
                return (
                  <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-3">
                      {isAdmin && (
                        <input
                          type="checkbox"
                          checked={checked.has(r.id)}
                          onChange={() => toggleChecked(r.id)}
                        />
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{r.title}</td>
                    <td className="px-4 py-3 text-slate-500">{r.type}</td>
                    <td className="px-4 py-3">
                      {r.hidden ? (
                        <span className="text-amber-600">● Hidden org-wide</span>
                      ) : isVisible ? (
                        <span className="text-emerald-600">● Visible</span>
                      ) : (
                        <span className="text-amber-600">● Not Visible</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {r.downloadEnabled === false ? "Disabled" : "Enabled"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showPicker && sectionId && (
        <AddContentModal
          sectionId={sectionId}
          onClose={() => setShowPicker(false)}
          onAdded={() => {
            setShowPicker(false);
            load();
          }}
        />
      )}
    </div>
  );
}

// Browse the general Resources tree and multi-select items to add to a
// section — the "select ebook/video from content" step of the legacy flow.
function AddContentModal({
  sectionId,
  onClose,
  onAdded,
}: {
  sectionId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [parentId, setParentId] = useState<string | null>(null);
  const [breadcrumb, setBreadcrumb] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: "Resources" },
  ]);
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    const url = parentId ? `/api/cmds/content?parentId=${parentId}` : "/api/cmds/content";
    fetch(url)
      .then((r) => r.json())
      .then((d) => setRows(d.resources || []))
      .finally(() => setLoading(false));
  }, [parentId]);

  function enterFolder(f: any) {
    setBreadcrumb((prev) => [...prev, { id: f.id, name: f.title }]);
    setParentId(f.id);
  }
  function goTo(index: number) {
    setBreadcrumb((prev) => prev.slice(0, index + 1));
    setParentId(breadcrumb[index].id);
  }

  function togglePick(r: any) {
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(r.id)) next.delete(r.id);
      else next.set(r.id, r.type);
      return next;
    });
  }

  async function confirm() {
    if (picked.size === 0) return;
    setSaving(true);
    const items = Array.from(picked.entries()).map(([id, type]) => ({ id, type }));
    await fetch("/api/cmds/content/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, action: "addToSection", sectionId }),
    });
    setSaving(false);
    onAdded();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="text-sm font-semibold text-slate-700">Add Content to Section</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-5 py-2 text-xs text-slate-500">
          {breadcrumb.map((b, i) => (
            <span key={i}>
              {i > 0 && <span className="mx-1 text-slate-300">/</span>}
              <button onClick={() => goTo(i)} className="hover:text-blue-600 hover:underline">
                {b.name}
              </button>
            </span>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div className="py-10 text-center text-sm text-slate-400">Loading…</div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">Empty folder</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  {r.type === "FOLDER" ? (
                    <button
                      onClick={() => enterFolder(r)}
                      className="flex-1 text-left text-sm text-slate-700 hover:text-blue-600"
                    >
                      📁 {r.title}
                    </button>
                  ) : (
                    <>
                      <input type="checkbox" checked={picked.has(r.id)} onChange={() => togglePick(r)} />
                      <span className="flex-1 text-sm text-slate-700">{r.title}</span>
                      <span className="text-xs text-slate-400">{r.type}</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3">
          <span className="text-xs text-slate-500">{picked.size} selected</span>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="rounded border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              disabled={picked.size === 0 || saving}
              onClick={confirm}
              className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? "Adding…" : `Add ${picked.size || ""} item${picked.size === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PeopleTab({
  profile,
  query,
  label,
  programId,
}: {
  profile: string;
  query: string;
  label: string;
  programId: string;
}) {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch(`/api/cmds/tools/people?profile=${profile}&programId=${programId}`)
      .then((r) => r.json())
      .then((d) => setRows(d.members || []))
      .finally(() => setLoading(false));
  }, [profile, programId]);
  const visible = useMemo(
    () =>
      rows.filter((m) =>
        `${m.firstName} ${m.lastName} ${m.memberId}`.toLowerCase().includes(query.toLowerCase())
      ),
    [rows, query]
  );

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold capitalize text-slate-600">{label}</h2>
        {(getSession()?.profile || "").trim().toUpperCase() === "MANAGER" && (
          <Link
            href={`/cmds/tools/people?programId=${encodeURIComponent(programId)}&profile=${profile}`}
            className="rounded bg-[#e8443b] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#d13a32]"
          >
            + Add {profile === "TEACHER" ? "Teachers" : "Students"}
          </Link>
        )}
      </div>
      <div className="mt-3 overflow-hidden rounded border border-slate-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">{profile === "STUDENT" ? "Enrollment ID" : "ID"}</th>
              <th className="px-4 py-2 font-medium">Email</th>
              <th className="px-4 py-2 font-medium">Role</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-400">
                  Loading…
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-400">
                  No {label} found
                </td>
              </tr>
            ) : (
              visible.map((m) => (
                <tr key={m.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3 text-slate-700">
                    {m.firstName} {m.lastName}
                  </td>
                  <td className="px-4 py-3 text-slate-500">{m.memberId}</td>
                  <td className="px-4 py-3 text-slate-500">{m.email || "—"}</td>
                  <td className="px-4 py-3 text-slate-500">{m.profile}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type MarkSheet = {
  id: string;
  name: string;
  url: string | null;
  fileSize: number;
  uploadedAt: number;
  status: string;
};

function MarkSheetsTab({ programId }: { programId: string }) {
  const [items, setItems] = useState<MarkSheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch(`/api/cmds/programs/${programId}/marksheets`);
      const d = await res.json();
      setItems(d.items || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programId]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setError(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("userId", getSession()?.id || "");
    const res = await fetch(`/api/cmds/programs/${programId}/marksheets`, {
      method: "POST",
      body: fd,
    });
    setUploading(false);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setError(d.error || "Upload failed");
      return;
    }
    load();
  }

  const uploadBtn = (
    <label className="cursor-pointer rounded bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-700">
      {uploading ? "Uploading…" : "Upload .xls / .xlsx"}
      <input type="file" accept=".xls,.xlsx,.csv" className="hidden" onChange={onFile} disabled={uploading} />
    </label>
  );

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-600">List of Offline Tests Uploaded</h2>
        {items.length > 0 && uploadBtn}
      </div>

      {error && <div className="mt-3 text-sm text-red-500">{error}</div>}

      {loading ? (
        <div className="mt-4 py-14 text-center text-sm text-slate-400">Loading…</div>
      ) : items.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded border border-dashed border-slate-200 py-14 text-center">
          <div className="text-3xl">📄</div>
          <div className="mt-2 text-sm text-slate-500">No mark sheets uploaded yet</div>
          <div className="mt-3">{uploadBtn}</div>
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded border border-slate-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2 font-medium">File</th>
                <th className="px-4 py-2 font-medium">Size</th>
                <th className="px-4 py-2 font-medium">Uploaded</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr key={m.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <a href={m.url || "#"} target="_blank" className="text-slate-700 hover:text-blue-600">
                      📄 {m.name}
                    </a>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {m.fileSize ? `${Math.round(m.fileSize / 1024)} KB` : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {m.uploadedAt ? new Date(m.uploadedAt).toLocaleString() : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-600">
                      {m.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type ProgramTest = {
  id: string;
  name: string;
  date: number;
  totalMarks: number;
  attempts: number;
  students: number;
  avgPercent: number;
  topperName: string | null;
  topperPercent: number | null;
  highPercent: number;
  avgScore: number;
  subjects: Record<string, { avg: number; high: number; avgScore: number; totalMarks: number }>;
  topicStats: Record<string, { subject: string; avg: number; high: number; avgScore: number; totalMarks: number }>;
  topics: { subject: string; topics: string[] }[];
  groups: string[];
};
type ProgramFilters = {
  centers: { id: string; name: string }[];
  sections: { id: string; name: string; centerId: string | null; centerName: string | null }[];
};
type ProgramStudentCell = { testId: string; score: number; percent: number; rank: number; totalStudents: number } | null;
type ProgramStudent = {
  userId: string;
  name: string;
  memberId: string;
  scores: ProgramStudentCell[];
  testsTaken: number;
  totalScore: number;
  avgPercent: number | null;
  rank: number | null;
};

// Legacy's program-level Analytics screen (Institute.java:1070 testAnalytics)
// — select a program, see a tests-over-time performance graph plus every
// test with its topper. Scoped here to tests attempted by this program's
// enrolled students (the join key programMemberships already uses
// everywhere else), since there's no direct test<->program link.
function ProgramAnalyticsTab({ programId, programName }: { programId: string; programName: string }) {
  const [tests, setTests] = useState<ProgramTest[]>([]);
  const [students, setStudents] = useState<ProgramStudent[]>([]);
  const [studentCount, setStudentCount] = useState(0);
  const [filters, setFilters] = useState<ProgramFilters>({ centers: [], sections: [] });
  const [group, setGroup] = useState(""); // "" | "c:<centerId>" | "s:<sectionId>"
  const [loading, setLoading] = useState(true);
  const [studentQuery, setStudentQuery] = useState("");
  const [showMarks, setShowMarks] = useState(false);

  useEffect(() => {
    setLoading(true);
    const q = group.startsWith("c:") ? `?centerId=${group.slice(2)}` : group.startsWith("s:") ? `?sectionId=${group.slice(2)}` : "";
    fetch(`/api/cmds/programs/${programId}/analytics${q}`)
      .then((r) => r.json())
      .then((d) => {
        setTests(d.tests || []);
        setStudents(d.students || []);
        setStudentCount(d.studentCount || 0);
        if (d.filters) setFilters(d.filters);
      })
      .finally(() => setLoading(false));
  }, [programId, group]);

  const groupPicker = (filters.centers.length > 0 || filters.sections.length > 1) && (
    <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm">
      <option value="">All centers & sections</option>
      {filters.centers.map((c) => (
        <optgroup key={c.id} label={c.name}>
          <option value={`c:${c.id}`}>{c.name} (whole center)</option>
          {filters.sections
            .filter((s) => s.centerId === c.id)
            .map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                {s.name}
              </option>
            ))}
        </optgroup>
      ))}
      {filters.sections
        .filter((s) => !s.centerId || !filters.centers.some((c) => c.id === s.centerId))
        .map((s) => (
          <option key={s.id} value={`s:${s.id}`}>
            {s.name}
          </option>
        ))}
    </select>
  );

  if (loading) return <div className="py-16 text-center text-sm text-slate-400">Loading analytics…</div>;

  if (tests.length === 0) {
    return (
      <div>
        {groupPicker && <div className="mb-3">{groupPicker}</div>}
        <EmptyPanel
          title="Analytics"
          text={
            studentCount === 0
              ? "No students enrolled in this program yet."
              : "No completed test attempts from this program's students yet."
          }
        />
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-600">Analytics</h2>
          <p className="mt-1 text-xs text-slate-400">
            {tests.length} test{tests.length === 1 ? "" : "s"} attempted by {studentCount} enrolled student
            {studentCount === 1 ? "" : "s"}.
          </p>
        </div>
        {groupPicker}
      </div>

      <AverageScoreGraph tests={tests} />

      {/* Every test: date, who took it, subjects with their topics, topper. */}
      <div className="mt-6 overflow-x-auto rounded border border-slate-200">
        <table className="w-full min-w-[960px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-2 font-medium">Test</th>
              <th className="px-4 py-2 font-medium">Date</th>
              <th className="px-4 py-2 font-medium">Program</th>
              <th className="px-4 py-2 font-medium">Center – Section</th>
              <th className="px-4 py-2 font-medium">Subjects &amp; topics</th>
              <th className="px-4 py-2 font-medium">Avg %</th>
              <th className="px-4 py-2 font-medium">Topper</th>
            </tr>
          </thead>
          <tbody>
            {[...tests].reverse().map((t) => (
              <tr key={t.id} className="border-b border-slate-100 align-top">
                <td className="px-4 py-2.5">
                  <Link href={`/cmds/tests/analytics?testId=${t.id}`} className="font-medium text-blue-600 hover:underline">
                    {t.name}
                  </Link>
                  <div className="text-xs text-red-500">Online</div>
                  <div className="text-xs text-slate-400">
                    {t.attempts} attempt{t.attempts === 1 ? "" : "s"} · {t.students} student{t.students === 1 ? "" : "s"}
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{new Date(t.date).toLocaleDateString()}</td>
                <td className="px-4 py-2.5 text-xs text-slate-600">{programName || "—"}</td>
                <td className="px-4 py-2.5 text-xs text-slate-600">{t.groups.length ? t.groups.join(", ") : "—"}</td>
                <td className="px-4 py-2.5 text-xs text-slate-600">
                  {(t.topics || []).map((g) => (
                    <div key={g.subject} className="mb-1">
                      <span className="font-medium text-slate-700">{g.subject}</span>
                      {g.topics.length > 0 ? <span className="text-slate-500">: {g.topics.join(", ")}</span> : null}
                    </div>
                  ))}
                </td>
                <td className="px-4 py-2.5 text-slate-700">{t.avgPercent}%</td>
                <td className="px-4 py-2.5 text-slate-600">
                  {t.topperName ? (
                    <>
                      {t.topperName}
                      <div className="text-xs text-slate-400">{t.topperPercent}%</div>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Every enrolled student's score on every test. */}
      <ProgramStudentScores
        tests={tests}
        students={students}
        query={studentQuery}
        setQuery={setStudentQuery}
        showMarks={showMarks}
        setShowMarks={setShowMarks}
      />
    </div>
  );
}

// "Average Test Score": the class average % of every test (area), optional
// highest % line, filtered by subject / topic. Styled per the data-viz method:
// a soft tinted card with a white plot panel, solid hairline grid, 2px lines,
// ringed markers, a 10% wash under the average, a snapping crosshair with one
// tooltip for both series, a legend plus direct end labels, and the test list
// beside it as the table view (every value readable without hovering).
const AVG_BLUE = "#257de0";
const HIGH_ORANGE = "#f47230";
function AverageScoreGraph({ tests }: { tests: ProgramTest[] }) {
  const router = useRouter();
  const [subject, setSubject] = useState("all");
  const [topic, setTopic] = useState("all");
  const [showHigh, setShowHigh] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const subjects = Array.from(new Set(tests.flatMap((t) => Object.keys(t.subjects || {}))));
  const topics = Array.from(
    new Set(
      tests.flatMap((t) =>
        Object.entries(t.topicStats || {})
          .filter(([, v]) => subject === "all" || v.subject === subject)
          .map(([k]) => k)
      )
    )
  ).sort();
  const pts = tests
    .map((t, i) => {
      const f =
        topic !== "all"
          ? t.topicStats?.[topic]
          : subject === "all"
          ? { avg: t.avgPercent, high: t.highPercent, avgScore: t.avgScore, totalMarks: t.totalMarks }
          : t.subjects?.[subject];
      return f ? { i, t, avg: f.avg, high: f.high, avgScore: f.avgScore, totalMarks: f.totalMarks } : null;
    })
    .filter((p): p is { i: number; t: ProgramTest; avg: number; high: number; avgScore: number; totalMarks: number } => !!p);

  const W = 600, H = 340, L = 44, R = 70, T = 18, B = 36;
  const n = pts.length;
  const x = (k: number) => (n > 1 ? L + (k * (W - L - R)) / (n - 1) : L + (W - L - R) / 2);
  const y = (v: number) => T + (1 - Math.max(0, Math.min(100, v)) / 100) * (H - T - B);
  const path = (key: "avg" | "high") => pts.map((p, k) => `${k ? "L" : "M"} ${x(k).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(" ");
  const area = n ? `${path("avg")} L ${x(n - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z` : "";
  const openTest = (id: string) => router.push(`/cmds/tests/analytics?testId=${id}`);
  const overall = n ? Math.round((pts.reduce((s, p) => s + p.avg, 0) / n) * 10) / 10 : 0;
  const last = n ? pts[n - 1] : null;
  const scope = topic !== "all" ? topic : subject !== "all" ? subject : "All subjects";
  const pick = (k: number | null) => setHover(k);

  const select = "rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700 shadow-sm focus:border-blue-400 focus:outline-none";

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50/60 shadow-sm">
      {/* header: title + the one row of filters */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b border-sky-100/80 px-5 py-4">
        <div className="mr-auto">
          <h3 className="text-base font-semibold text-slate-800">Average Test Score</h3>
          <p className="text-xs text-slate-500">
            Class average % on every test · {scope}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Subject
          <select
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setTopic("all");
            }}
            className={select}
          >
            <option value="all">All subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          Topic
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            disabled={topics.length === 0}
            className={`${select} max-w-[200px] disabled:opacity-50`}
            title={topics.length === 0 ? "No questions in these tests are tagged to a chapter" : ""}
          >
            <option value="all">All topics</option>
            {topics.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => setShowHigh((v) => !v)}
          className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition ${
            showHigh ? "border-orange-200 bg-orange-50 text-orange-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
          aria-pressed={showHigh}
        >
          <span className="h-0.5 w-4 rounded" style={{ background: HIGH_ORANGE }} />
          Show highest
        </button>
      </div>

      {n === 0 ? (
        <p className="py-14 text-center text-sm text-slate-400">No tests with this {topic !== "all" ? "topic" : "subject"}.</p>
      ) : (
        <div className="grid items-start gap-4 p-4 lg:grid-cols-[1fr_290px]">
          {/* plot panel */}
          <div className="relative rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-100">
            <div className="flex items-center gap-4 px-1 text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: AVG_BLUE }} />
                Class average
              </span>
              {showHigh && (
                <span className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded" style={{ background: HIGH_ORANGE }} />
                  Highest
                </span>
              )}
              <span className="ml-auto">
                Overall <b className="text-slate-800">{overall}%</b>
              </span>
            </div>
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="mt-1 w-full"
              role="img"
              aria-label={`Average test score, ${scope}`}
              onMouseLeave={() => pick(null)}
            >
              <defs>
                <linearGradient id="avgWash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={AVG_BLUE} stopOpacity="0.18" />
                  <stop offset="100%" stopColor={AVG_BLUE} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              {[0, 20, 40, 60, 80, 100].map((v) => (
                <g key={v}>
                  <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#c2c2c2" : "#eef1f5"} strokeWidth="1" />
                  <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#666" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {v}%
                  </text>
                </g>
              ))}
              <path d={area} fill="url(#avgWash)" />
              {showHigh && <path d={path("high")} fill="none" stroke={HIGH_ORANGE} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
              <path d={path("avg")} fill="none" stroke={AVG_BLUE} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {hover !== null && pts[hover] && (
                <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#94a3b8" strokeWidth="1" />
              )}
              {pts.map((p, k) => (
                <g key={p.t.id}>
                  {showHigh && <circle cx={x(k)} cy={y(p.high)} r={hover === k ? 5.5 : 4} fill={HIGH_ORANGE} stroke="#fff" strokeWidth="2" />}
                  <circle cx={x(k)} cy={y(p.avg)} r={hover === k ? 6.5 : 5} fill={AVG_BLUE} stroke="#fff" strokeWidth="2" />
                  <text x={x(k)} y={H - B + 20} textAnchor="middle" fontSize="12" fill={hover === k ? "#191919" : "#666"} fontWeight={hover === k ? 600 : 400}>
                    Test {p.i + 1}
                  </text>
                </g>
              ))}
              {/* direct end labels */}
              {last && (() => {
                // keep the two end labels apart when the lines end close together
                const ya = y(last.avg) + 4;
                let yh = y(last.high) + 4;
                if (showHigh && Math.abs(yh - ya) < 15) yh = ya - 15;
                return (
                  <>
                    <text x={x(n - 1) + 10} y={ya} fontSize="12" fontWeight="600" fill="#191919">
                      {last.avg}%
                    </text>
                    {showHigh && (
                      <text x={x(n - 1) + 10} y={yh} fontSize="12" fill="#666">
                        Highest
                      </text>
                    )}
                  </>
                );
              })()}
              {/* hit areas: one column per test, snapping the crosshair */}
              {pts.map((p, k) => {
                const half = n > 1 ? (W - L - R) / (n - 1) / 2 : (W - L - R) / 2;
                return (
                  <rect
                    key={`hit-${p.t.id}`}
                    x={x(k) - half}
                    y={T}
                    width={half * 2}
                    height={H - T - B + 24}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => pick(k)}
                    onFocus={() => pick(k)}
                    onClick={() => openTest(p.t.id)}
                    tabIndex={0}
                    aria-label={`${p.t.name}: average ${p.avg}%`}
                  />
                );
              })}
            </svg>
            {hover !== null && pts[hover] && (
              <div
                className="pointer-events-none absolute z-10 w-56 rounded-xl bg-slate-900/95 px-3.5 py-3 text-xs text-white shadow-xl ring-1 ring-black/10"
                style={
                  // beside the hovered point, never on top of it
                  x(hover) / W < 0.55
                    ? { left: `calc(${(x(hover) / W) * 100}% + 18px)`, top: 40 }
                    : { left: `calc(${(x(hover) / W) * 100}% - 18px)`, top: 40, transform: "translateX(-100%)" }
                }
              >
                <div className="truncate font-medium text-sky-200">{pts[hover].t.name}</div>
                <div className="text-[11px] text-slate-400">Online Test · {new Date(pts[hover].t.date).toLocaleDateString()}</div>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="h-0.5 w-3 rounded" style={{ background: AVG_BLUE }} />
                  <span className="text-lg font-semibold">{pts[hover].avg}%</span>
                  <span className="text-slate-300">average</span>
                </div>
                <div className="pl-5 text-slate-300">
                  {pts[hover].avgScore}/{pts[hover].totalMarks} marks · {pts[hover].t.students} students
                </div>
                {showHigh && (
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="h-0.5 w-3 rounded" style={{ background: HIGH_ORANGE }} />
                    <span className="font-semibold">{pts[hover].high}%</span>
                    <span className="text-slate-300">highest</span>
                  </div>
                )}
                <div className="mt-2 text-[11px] text-sky-300">Click to view test →</div>
              </div>
            )}
          </div>

          {/* test list (the table view) */}
          <div className="rounded-xl bg-white/80 p-3 shadow-sm ring-1 ring-slate-100">
            <div className="flex px-1 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              <span className="w-8">No.</span>
              <span>Test</span>
              <span className="ml-auto">Avg{showHigh ? " · High" : ""}</span>
            </div>
            <ol className="max-h-[340px] space-y-0.5 overflow-y-auto">
              {pts.map((p, k) => (
                <li key={p.t.id}>
                  <Link
                    href={`/cmds/tests/analytics?testId=${p.t.id}`}
                    onMouseEnter={() => pick(k)}
                    onMouseLeave={() => pick(null)}
                    className={`block rounded-lg px-1 py-1.5 transition ${hover === k ? "bg-sky-50" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`flex h-5 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                          hover === k ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {p.i + 1}
                      </span>
                      <span className="min-w-0 truncate text-slate-700">{p.t.name}</span>
                      <span className="ml-auto shrink-0 tabular-nums font-semibold text-slate-800">
                        {p.avg}%{showHigh && <span className="font-normal text-slate-500"> · {p.high}%</span>}
                      </span>
                    </div>
                    <div className="ml-8 mt-1 h-1 rounded-full bg-sky-100">
                      <div className="h-1 rounded-full" style={{ width: `${Math.max(0, Math.min(100, p.avg))}%`, background: AVG_BLUE }} />
                    </div>
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}

function ProgramStudentScores({
  tests,
  students,
  query,
  setQuery,
  showMarks,
  setShowMarks,
}: {
  tests: ProgramTest[];
  students: ProgramStudent[];
  query: string;
  setQuery: (v: string) => void;
  showMarks: boolean;
  setShowMarks: (v: boolean) => void;
}) {
  const q = query.trim().toLowerCase();
  const rows = students.filter((s) => !q || s.name.toLowerCase().includes(q) || s.memberId.toLowerCase().includes(q));
  const cellText = (c: ProgramStudentCell, t: ProgramTest) =>
    !c ? "" : showMarks ? `${c.score}/${t.totalMarks}` : `${c.percent}%`;

  function downloadCsv() {
    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Rank", "Student", "ID", ...tests.map((t) => `${t.name} (/${t.totalMarks})`), "Tests taken", "Avg %"];
    const lines = [head.map(esc).join(",")];
    for (const s of rows)
      lines.push(
        [s.rank ?? "", s.name, s.memberId, ...s.scores.map((c) => (c ? c.score : "Absent")), s.testsTaken, s.avgPercent ?? ""]
          .map(esc)
          .join(",")
      );
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "student-wise-scores.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-600">Student-wise scores</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Best attempt per test. Click a student for their full analytics; click a score for that test.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student…"
            className="w-44 rounded border border-slate-300 px-2 py-1 text-sm outline-none focus:border-slate-500"
          />
          <button
            onClick={() => setShowMarks(!showMarks)}
            className="rounded border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Show {showMarks ? "%" : "marks"}
          </button>
          <button
            onClick={downloadCsv}
            className="rounded border border-emerald-300 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
          >
            Download CSV
          </button>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto rounded border border-slate-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2 font-medium">Rank</th>
              <th className="sticky left-0 bg-slate-50 px-3 py-2 font-medium">Student</th>
              {tests.map((t) => (
                <th key={t.id} className="max-w-[140px] px-3 py-2 text-right font-medium normal-case" title={t.name}>
                  <div className="truncate">{t.name}</div>
                  <div className="text-[10px] font-normal text-slate-400">
                    {new Date(t.date).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · /{t.totalMarks}
                  </div>
                </th>
              ))}
              <th className="px-3 py-2 text-right font-medium">Taken</th>
              <th className="px-3 py-2 text-right font-medium">Avg %</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4 + tests.length} className="px-4 py-8 text-center text-slate-400">
                  No matching students.
                </td>
              </tr>
            ) : (
              rows.map((s) => (
                <tr key={s.userId} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-3 py-2 text-slate-400">{s.rank ?? "—"}</td>
                  <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-2">
                    <Link
                      href={`/cmds/students/analytics?userId=${s.userId}`}
                      className="font-medium text-blue-600 hover:underline"
                    >
                      {s.name}
                    </Link>
                    {s.memberId && <span className="ml-1 text-xs text-slate-400">({s.memberId})</span>}
                  </td>
                  {s.scores.map((c, i) => (
                    <td key={tests[i].id} className="px-3 py-2 text-right">
                      {c ? (
                        <Link
                          href={`/cmds/tests/analytics?testId=${tests[i].id}`}
                          title={`Rank ${c.rank} of ${c.totalStudents} in the institute`}
                          className={
                            c.percent >= 75
                              ? "text-emerald-700"
                              : c.percent >= 40
                              ? "text-slate-700"
                              : "text-red-600"
                          }
                        >
                          {cellText(c, tests[i])}
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-300">Absent</span>
                      )}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right text-slate-500">
                    {s.testsTaken}/{tests.length}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-700">
                    {s.avgPercent === null ? "—" : `${s.avgPercent}%`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EmptyPanel({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold text-slate-600">{title}</h2>
      <div className="mt-4 rounded border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
        {text}
      </div>
    </div>
  );
}
