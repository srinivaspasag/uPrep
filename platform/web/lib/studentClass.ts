// A student's class: an empty text box, saved as typed. Only tidied — extra
// spaces removed and capital letters (the institute wants upper case entries).
// Stored as orgmembers.studentClass.
export function normalizeStudentClass(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 30);
}
