// Subject named in a test/section title ("DT-44 PHY (28.11.26)" -> Physics).
// Plain text only, so it is safe in browser code (Bulk Import) and on the
// server (lib/sectionSubject). "" when no subject, or more than one, is named.
const SUBJECT_WORDS: [RegExp, string][] = [
  [/\bphy(s|sics)?\b/i, "Physics"],
  [/\bchem(istry)?\b/i, "Chemistry"],
  [/\bbot(any)?\b/i, "Botany"],
  [/\bzoo(logy)?\b/i, "Zoology"],
  [/\bbio(logy)?\b/i, "Biology"],
  [/\bmath(s|ematics)?\b/i, "Mathematics"],
];

export function subjectFromText(text: string): string {
  const hits = SUBJECT_WORDS.filter(([re]) => re.test(text || "")).map(([, n]) => n);
  return hits.length === 1 ? hits[0] : "";
}
