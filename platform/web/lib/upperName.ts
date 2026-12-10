// Names the admin types (folders, subjects, topics, programs, centers, sections,
// students) are always saved in CAPITAL letters, whatever was typed — the institute
// asked that every entry in every module comes out in upper case, not mixed.
// Extra spaces are tidied too. Not used for email, passwords or question text.
export function upperName(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().toLocaleUpperCase("en-IN");
}
