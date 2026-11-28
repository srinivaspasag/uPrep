// Student (reservation) category — General / BC / OBC / SC / ST — stored on
// the student as orgmembers.category. Used for category-wise cut-offs in the
// Performance analysis (app/cmds/performance).

export const STUDENT_CATEGORIES = ["GENERAL", "BC", "OBC", "SC", "ST"] as const;
export type StudentCategory = (typeof STUDENT_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<string, string> = { GENERAL: "General", BC: "BC", OBC: "OBC", SC: "SC", ST: "ST" };

// Default cut-offs (% of total marks) until the admin sets their own.
export const DEFAULT_CUTOFFS: Record<StudentCategory, number> = { GENERAL: 60, BC: 55, OBC: 55, SC: 45, ST: 40 };

// "Gen", "OC", "general", "B.C.", "obc-ncl", "S.T" → code; "" if unknown.
export function normalizeStudentCategory(v: unknown): StudentCategory | "" {
  const s = String(v ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  if (!s) return "";
  if (s === "GENERAL" || s === "GEN" || s === "OC" || s === "UR" || s === "OPEN" || s === "GN") return "GENERAL";
  if (s.startsWith("OBC")) return "OBC";
  if (s === "BC" || s === "MBC" || s === "BCM" || s === "DNC") return "BC";
  if (s === "SC" || s === "SCA") return "SC";
  if (s === "ST") return "ST";
  return "";
}
