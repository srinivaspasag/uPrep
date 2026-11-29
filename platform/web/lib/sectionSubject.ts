import { ObjectId, type Db } from "mongodb";
import { resolveBoardSubjects } from "@/lib/legacyBoard";
import { subjectFromText } from "@/lib/sectionText";

export { subjectFromText };

// A test section named "General" (or blank) — the default when a test was made
// with Create Test → pick questions, or from a PDF paper without subject
// headings — shows as "General" everywhere instead of the subject. Work the
// subject out from the section's own questions, in this order:
//   1. the subject saved on the questions (Bulk Import / question editor),
//   2. the subject their chapter tags sit under (board service),
//   3. the test's name ("DT-44 PHY (28.11.26)" -> Physics).
// Only used when every question points the same way; mixed sections keep
// their name.

export const isGenericSection = (name: string | undefined | null) => {
  const n = String(name || "").trim().toLowerCase();
  return n === "" || n === "general" || n === "section" || n === "section 1";
};

const tidy = (s: string) => {
  const t = s.trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
};

// Subject for one set of questions ("" when unknown or mixed).
export async function subjectForQuestions(db: Db, orgId: string, qIds: string[], testName = ""): Promise<string> {
  const oids = qIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (oids.length) {
    const [drafts, pubs] = await Promise.all([
      db.collection("cmdsquestions").find({ _id: { $in: oids } }).project({ subject: 1, boardIds: 1 }).toArray(),
      db.collection("questions").find({ _id: { $in: oids } }).project({ boardIds: 1 }).toArray(),
    ]);
    // 1. saved subject
    const saved = Array.from(new Set((drafts as any[]).map((q) => tidy(String(q.subject || ""))).filter(Boolean)));
    if (saved.length === 1) return saved[0];
    // 2. subject of the chapter tags
    const chapterIds = Array.from(
      new Set(
        [...(drafts as any[]), ...(pubs as any[])]
          .map((q) => (Array.isArray(q.boardIds) && q.boardIds.length ? String(q.boardIds[q.boardIds.length - 1]) : ""))
          .filter(Boolean)
      )
    );
    if (chapterIds.length) {
      const subjOf = await resolveBoardSubjects(orgId, chapterIds);
      const names = Array.from(new Set(Object.values(subjOf).filter((n) => n && n !== "Other")));
      if (names.length === 1) return names[0];
    }
  }
  // 3. the test's name
  return subjectFromText(testName);
}

// Returns a copy of the test with generic section names replaced by their
// subject (when one can be worked out). Never touches the stored test.
export async function withSubjectNames<T extends { metadata?: any[]; name?: string }>(db: Db, orgId: string, test: T): Promise<T> {
  const meta = Array.isArray(test?.metadata) ? test.metadata : [];
  if (!meta.some((m) => isGenericSection(m?.name))) return test;
  const used = new Set(meta.map((m) => String(m?.name || "")));
  const out = await Promise.all(
    meta.map(async (m) => {
      if (!isGenericSection(m?.name)) return m;
      const subj = await subjectForQuestions(db, orgId, (m?.qIds || []).map(String), test.name || "");
      if (!subj || used.has(subj)) return m;
      used.add(subj);
      return { ...m, name: subj };
    })
  );
  return { ...test, metadata: out };
}
