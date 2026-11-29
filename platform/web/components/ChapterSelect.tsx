"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

// Chapter tagging while importing a paper: every question can be tagged to a
// chapter of its own subject (a NEET paper spans dozens of chapters, so one
// "tag all" chapter isn't enough for topic analytics). Subjects and chapters
// come from the same API as the chapter picker (app/api/cmds/tools/boards):
// top level = subjects (COURSE), one level down = chapters (TOPIC).

type BoardNode = { id: string; name: string; type: string; parentId: string | null };
export type ChapterGroup = { subjectId: string; subject: string; chapters: { id: string; name: string }[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function useChapterSource(active: boolean) {
  const [subjects, setSubjects] = useState<BoardNode[] | null>(null);
  const [chapters, setChapters] = useState<Record<string, BoardNode[]>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (!active || subjects) return;
    fetch("/api/cmds/tools/boards")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        setSubjects(d.nodes || []);
      })
      .catch((e) => setError(e?.message || "Couldn't load chapters"));
  }, [active, subjects]);

  // Subject nodes matching a subject name ("Physics" -> "Physics", "Physics XI"…).
  const subjectNodes = useCallback(
    (name: string) => {
      if (!subjects) return [];
      const n = norm(name);
      if (!n) return subjects;
      const hit = subjects.filter((s) => {
        const sn = norm(s.name);
        return sn.includes(n) || n.includes(sn) || (n === "mathematics" && sn.includes("maths"));
      });
      return hit;
    },
    [subjects]
  );

  const load = useCallback(
    (ids: string[]) => {
      const todo = ids.filter((id) => !(id in chapters));
      if (!todo.length) return;
      setChapters((m) => ({ ...m, ...Object.fromEntries(todo.map((id) => [id, []])) }));
      for (const id of todo)
        fetch(`/api/cmds/tools/boards?parentId=${encodeURIComponent(id)}`)
          .then((r) => r.json())
          .then((d) => setChapters((m) => ({ ...m, [id]: d.nodes || [] })))
          .catch(() => {});
    },
    [chapters]
  );

  const groupsFor = useCallback(
    (subjectName: string): ChapterGroup[] =>
      subjectNodes(subjectName).map((s) => ({
        subjectId: s.id,
        subject: s.name,
        chapters: (chapters[s.id] || []).map((c) => ({ id: c.id, name: c.name })),
      })),
    [subjectNodes, chapters]
  );

  return { ready: !!subjects, error, subjectNodes, load, groupsFor };
}

// Make sure the chapters of these subject names are loaded.
export function useLoadChapters(src: ReturnType<typeof useChapterSource>, subjectNames: string[]) {
  const key = useMemo(() => Array.from(new Set(subjectNames)).sort().join("|"), [subjectNames]);
  useEffect(() => {
    if (!src.ready) return;
    const ids = key.split("|").flatMap((n) => src.subjectNodes(n).map((s) => s.id));
    src.load(Array.from(new Set(ids)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src.ready, key]);
}

export default function ChapterSelect({
  groups,
  value,
  onChange,
  placeholder = "Not tagged to a chapter",
  className = "",
}: {
  groups: ChapterGroup[];
  value: string;
  onChange: (chapterId: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const total = groups.reduce((s, g) => s + g.chapters.length, 0);
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={total === 0}
      className={`rounded-md border px-2 py-1 text-sm ${
        value ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-600"
      } disabled:opacity-50 ${className}`}
      title={total === 0 ? "No chapters found for this subject" : "Chapter this question belongs to"}
    >
      <option value="">{total === 0 ? "No chapters for this subject" : placeholder}</option>
      {groups.length === 1
        ? groups[0].chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))
        : groups
            .filter((g) => g.chapters.length)
            .map((g) => (
              <optgroup key={g.subjectId} label={g.subject}>
                {g.chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
    </select>
  );
}
