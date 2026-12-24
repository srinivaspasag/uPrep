"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSession, clearSession, setSession as persistSession, type UprepSession } from "@/lib/session";
import { isSuperAdmin } from "@/lib/roles";
import ImpersonationBanner from "@/components/ImpersonationBanner";
// Native CMDS Tools screens (rebuilt from the legacy cmds-app, wired to the same
// backend/Mongo data). `superAdminOnly` links are hidden from regular org admins
// (the pages themselves also enforce super-admin access server-side).
type ToolLink = { label: string; href: string; superAdminOnly?: boolean };
const TOOL_LINKS: ToolLink[] = [
  { label: "Organization Info", href: "/cmds/tools/organization" },
  { label: "Organizations (Super Admin)", href: "/cmds/tools/organizations", superAdminOnly: true },
  { label: "Edit Academic Structure", href: "/cmds/tools/academic" },
  { label: "People Management", href: "/cmds/tools/people" },
  { label: "Assign Courses", href: "/cmds/tools/enroll" },
  { label: "Sections & Batches", href: "/cmds/tools/sections" },
  { label: "Schedule a Test", href: "/cmds/tests/schedule" },
  { label: "Test Analytics", href: "/cmds/tests/analytics" },
  { label: "Key Change Log", href: "/cmds/tests/keylog" },
  { label: "Student Analytics", href: "/cmds/students/analytics" },
  { label: "Performance Analysis", href: "/cmds/performance" },
  { label: "Question Preparation", href: "/cmds/prep" },
  { label: "AI Tutor Review Queue", href: "/cmds/doubts/ai-review" },
  { label: "Subjective Grading", href: "/cmds/tests/grading" },
  { label: "Boards & Courses", href: "/cmds/tools/boards" },
  { label: "Schedule / Classroom", href: "/cmds/tools/schedule" },
  { label: "Device Management", href: "/cmds/tools/devices" },
  { label: "Seller Dashboard", href: "/cmds/tools/seller" },
  { label: "Challenge Channels", href: "/cmds/tools/channels" },
  { label: "Send Notification", href: "/cmds/tools/notifications" },
  { label: "News Feed", href: "/cmds/tools/news" },
  { label: "Payments & Coupons", href: "/cmds/tools/commerce" },
  { label: "Referrals", href: "/cmds/tools/referrals" },
  { label: "External Signup", href: "/cmds/tools/signup" },
  { label: "Exports / SD Cards", href: "/cmds/tools/exports" },
  { label: "Fix Chapter Numbering", href: "/cmds/tools/fix-numbering" },
  { label: "Link Shared Subjects", href: "/cmds/tools/course-links" },
];

// Exact replica of the legacy CMDS chrome: black title bar + secondary nav
// (Resources / Programs / Tools / Learning Network), with a left "Institute
// Resources" + Subjects rail rendered by the page.
export default function CmdsShell({
  children,
  active = "resources",
}: {
  children: React.ReactNode;
  active?: "resources" | "programs";
}) {
  const router = useRouter();
  const [session, setSession] = useState<UprepSession | null>(null);
  const [userMenu, setUserMenu] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
  // "Programs ▾" had a dropdown caret baked into its label text but no
  // actual dropdown behind it — just a plain link to /cmds/programs. With
  // a dozen+ programs, staff had no quick way to jump to one from anywhere
  // in CMDS without first landing on the full grid page.
  const [programsOpen, setProgramsOpen] = useState(false);
  const programsRef = useRef<HTMLDivElement>(null);
  const [programsList, setProgramsList] = useState<{ id: string; name: string }[] | null>(null);
  // This shell is shared by every org's staff console (super admin included)
  // — it used to hardcode Scholar Spectra's logo for everyone. Now it shows
  // the CALLER'S OWN org's branding (logoUrl if uploaded, else the org name
  // as text), so e.g. UPrep's own admins see "UPrep", not Scholar Spectra.
  const [orgBrand, setOrgBrand] = useState<{ name: string; logoUrl: string } | null>(null);

  useEffect(() => {
    // Show the cached snapshot immediately, then rehydrate from the
    // server-trusted session so profile/isSuperAdmin are always accurate (a
    // stale cache could otherwise hide the super-admin-only tools).
    const cached = getSession();
    if (cached) setSession(cached);
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.result) {
          setSession(d.result);
          persistSession(d.result);
        } else if (!cached) {
          router.replace("/login");
        }
      })
      .catch(() => {
        if (!cached) router.replace("/login");
      });
    fetch("/api/cmds/tools/organization")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.org) setOrgBrand({ name: d.org.name || d.org.fullName || "UPrep", logoUrl: d.org.logoUrl || "" });
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setToolsOpen(false);
      if (programsRef.current && !programsRef.current.contains(e.target as Node)) setProgramsOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function toggleProgramsOpen() {
    setProgramsOpen((o) => !o);
    if (!programsList) {
      fetch("/api/cmds/programs")
        .then((r) => (r.ok ? r.json() : { programs: [] }))
        .then((d) => setProgramsList(d.programs || []))
        .catch(() => setProgramsList([]));
    }
  }

  function logout() {
    clearSession();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-white text-[#333]">
      <ImpersonationBanner />
      {/* Black title bar */}
      <div className="flex h-9 items-center justify-center bg-[#1a1a1a] px-4 text-white">
        <div className="text-sm">
          <span className="font-semibold tracking-wide text-[#e8443b]">CMDS</span>
          <span className="text-slate-300"> - Content Management and Distribution System</span>
        </div>
        <div className="absolute right-4">
          <button
            onClick={() => setUserMenu((o) => !o)}
            className="flex items-center gap-2 text-xs text-slate-200 hover:text-white"
          >
            {session?.firstName || "UPrep"} {session?.lastName || "Admin"}
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-600 text-[10px]">
              {(session?.firstName || "U").charAt(0)}
            </span>
            <span className="text-slate-400">▾</span>
          </button>
          {userMenu && (
            <div className="absolute right-0 z-40 mt-1 w-36 rounded-md border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-lg">
              <Link href="/learn/courses" className="block px-3 py-2 hover:bg-slate-50">
                Learn app
              </Link>
              <button onClick={logout} className="block w-full px-3 py-2 text-left hover:bg-slate-50">
                Logout
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Secondary nav */}
      <header className="flex h-11 items-center border-b border-slate-200 bg-white px-4">
        <Link href="/cmds" className="flex items-center">
          {orgBrand?.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- uploaded org logo, unknown intrinsic size
            <img src={orgBrand.logoUrl} alt={orgBrand.name} className="h-7 w-auto object-contain" />
          ) : (
            <span className="text-lg font-semibold tracking-tight text-slate-800">
              {orgBrand?.name || "UPrep"}
            </span>
          )}
        </Link>

        <nav className="mx-auto flex items-center gap-8 text-sm">
          <Link
            href="/cmds"
            className={
              active === "resources"
                ? "font-medium text-slate-900"
                : "text-slate-500 hover:text-slate-800"
            }
          >
            Resources
          </Link>
          <div className="relative" ref={programsRef}>
            <button
              onClick={toggleProgramsOpen}
              className={`flex items-center gap-1 ${
                active === "programs" ? "font-medium text-slate-900" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Programs <span className="text-slate-400">▾</span>
            </button>
            {programsOpen && (
              <div className="absolute left-0 z-40 mt-2 max-h-80 w-64 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
                {programsList === null ? (
                  <div className="px-4 py-3 text-slate-400">Loading…</div>
                ) : programsList.length === 0 ? (
                  <div className="px-4 py-3 text-slate-400">No programs yet</div>
                ) : (
                  programsList.map((p) => (
                    <Link
                      key={p.id}
                      href={`/cmds/programs/${p.id}`}
                      onClick={() => setProgramsOpen(false)}
                      className="block truncate px-4 py-2 text-slate-600 hover:bg-slate-50"
                      title={p.name}
                    >
                      {p.name}
                    </Link>
                  ))
                )}
                <div className="mt-1 border-t border-slate-100 pt-1">
                  <Link
                    href="/cmds/programs"
                    onClick={() => setProgramsOpen(false)}
                    className="block px-4 py-2 font-medium text-blue-600 hover:bg-slate-50"
                  >
                    View all programs →
                  </Link>
                </div>
              </div>
            )}
          </div>
        </nav>

        <div className="flex items-center gap-4 text-sm">
          <div className="relative" ref={toolsRef}>
            <button
              onClick={() => setToolsOpen((o) => !o)}
              className="flex items-center gap-1 text-slate-500 hover:text-slate-800"
            >
              🛠 Tools <span className="text-slate-400">▾</span>
            </button>
            {toolsOpen && (
              <div className="absolute right-0 z-40 mt-2 w-56 rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
                {TOOL_LINKS.filter(
                  (t) => !t.superAdminOnly || isSuperAdmin(session?.profile, session?.isSuperAdmin)
                ).map((t) => (
                  <Link
                    key={t.href}
                    href={t.href}
                    onClick={() => setToolsOpen(false)}
                    className="block px-4 py-2 text-slate-600 hover:bg-slate-50"
                  >
                    {t.label}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <a
            href="/learn/courses"
            className="flex items-center gap-1 rounded bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-600"
            title="Open the student Learning Network"
          >
            Learning Network »
          </a>
        </div>
      </header>

      {children}
    </div>
  );
}

// Left rail used by the Institute Resources screen (Subjects filter).
//
// Bug found live: this used to be a hardcoded ["All Subjects", "Physics"]
// stub — "Physics" only because one old manual test folder happened to
// have a `subject` field set, while every real course folder (Chemistry
// XI, Botany XII, etc.) never had that field populated at all. The real
// subject taxonomy is the Board Tree (see the Board Tree work) — its root
// nodes are exactly the org's real subjects (Physics XI, Chemistry XI,
// ...), so pull the list from there instead.
type RailFolder = { id: string; name: string; granted?: boolean; linked?: boolean };

// Was driven by the Board Tree (Subject -> Chapter -> Concept — the
// taxonomy used to TAG questions), which is a completely separate thing
// from the `folders` collection this page's table actually browses. That
// mismatch caused two real problems: clicking a subject could only ever
// show the one matching top-level folder row, never its real chapters
// (the Board Tree has no relationship to folder ids at all); and the Board
// Tree carries a stray generic "Physics" node (treeName "default", not a
// real subject) alongside the real "Physics XI"/"Physics XII" ones, which
// showed up as dead-end noise in this list. Rebuilt to browse the real
// folder tree instead — chapters are just that subject folder's own
// children, and the stray board-only "Physics" node was never part of
// `folders` to begin with, so it's gone without any special-casing.
export function CmdsSubjectsRail({
  currentFolderId,
  onOpenFolder,
}: {
  currentFolderId: string | null;
  onOpenFolder: (path: RailFolder[]) => void;
}) {
  const [subjects, setSubjects] = useState<RailFolder[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [chaptersBySubject, setChaptersBySubject] = useState<Record<string, RailFolder[]>>({});
  const [loadingChapters, setLoadingChapters] = useState(false);

  useEffect(() => {
    fetch("/api/cmds/content?type=FOLDER")
      .then((r) => r.json())
      .then((d) => {
        const names = ["EBook", "Miscellaneous"]; // utility folders, not real subjects
        const list: RailFolder[] = (d.resources || [])
          .filter((r: { type: string; title: string }) => r.type === "FOLDER" && !names.includes(r.title))
          .map((r: { id: string; title: string; granted?: boolean; linked?: boolean }) => ({
            id: r.id,
            name: r.title,
            granted: !!r.granted,
            linked: !!r.linked,
          }))
          .sort((a: RailFolder, b: RailFolder) => a.name.localeCompare(b.name));
        setSubjects(list);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function toggleSubject(s: RailFolder) {
    if (expanded === s.id) {
      setExpanded(null);
      return;
    }
    setExpanded(s.id);
    if (!chaptersBySubject[s.id]) {
      setLoadingChapters(true);
      try {
        const d = await fetch(`/api/cmds/content?type=FOLDER&parentId=${s.id}`).then((r) => r.json());
        const chapters: RailFolder[] = (d.resources || [])
          .filter((r: { type: string }) => r.type === "FOLDER")
          .map((r: { id: string; title: string }) => ({ id: r.id, name: r.title }));
        setChaptersBySubject((prev) => ({ ...prev, [s.id]: chapters }));
      } finally {
        setLoadingChapters(false);
      }
    }
  }

  return (
    <aside className="w-[180px] shrink-0 border-r border-slate-100 px-4 py-6">
      <button
        onClick={() => onOpenFolder([])}
        className="w-full rounded border border-slate-200 px-3 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50"
      >
        Institute Resources
      </button>
      <h3 className="mt-6 font-semibold text-slate-700">Subjects</h3>
      <div className="mt-2 space-y-0.5 text-sm">
        <button
          onClick={() => onOpenFolder([])}
          className={`block w-full truncate rounded px-1 py-1 text-left ${
            currentFolderId === null ? "bg-emerald-50 font-medium text-emerald-700" : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          All Subjects
        </button>
        {loading && <div className="px-1 py-1 text-xs text-slate-400">Loading…</div>}
        {subjects.map((s) => (
          <div key={s.id}>
            <div className="flex items-center">
              <button
                onClick={() => toggleSubject(s)}
                className="px-1 text-xs text-slate-400 hover:text-slate-600"
              >
                {expanded === s.id ? "▾" : "▸"}
              </button>
              <button
                onClick={() => onOpenFolder([s])}
                title={
                  s.granted
                    ? `${s.name} — shared by another org, read-only`
                    : s.linked
                    ? `${s.name} — linked to the master org's subject; its chapters update automatically`
                    : s.name
                }
                className={`flex-1 truncate rounded px-1 py-1 text-left ${
                  currentFolderId === s.id ? "bg-emerald-50 font-medium text-emerald-700" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                {s.name}
                {s.granted && (
                  <span className="ml-1.5 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600">
                    Shared
                  </span>
                )}
                {s.linked && (
                  <span className="ml-1.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-600">
                    Linked
                  </span>
                )}
              </button>
            </div>
            {expanded === s.id && (
              <div className="ml-4 space-y-0.5">
                {loadingChapters && !chaptersBySubject[s.id] && (
                  <div className="px-2 py-1 text-xs text-slate-400">Loading…</div>
                )}
                {(chaptersBySubject[s.id] || []).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => onOpenFolder([s, c])}
                    title={c.name}
                    className={`block w-full truncate rounded px-2 py-1 text-left text-xs ${
                      currentFolderId === c.id
                        ? "bg-emerald-50 font-medium text-emerald-700"
                        : "text-slate-500 hover:bg-slate-50"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
                {chaptersBySubject[s.id] && chaptersBySubject[s.id].length === 0 && (
                  <div className="px-2 py-1 text-xs text-slate-300">No chapters</div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
