// Test lists should read newest first. The date that matters to the institute
// is the one in the test's own name — "WT-19 (07.12.26) REP/NEET",
// "DT-65 BOTANY (03.12.26)" — not when someone last attempted or edited it.
// Falls back to the given time (created / last attempt) when the name has none.
export function nameDate(name: string): number | null {
  const m = String(name || "").match(/(?:^|[^\d])(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4}|\d{2})(?!\d)/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2000 || y > 2100) return null;
  return Date.UTC(y, mo - 1, d);
}

// Newest first: by the date in the name (else the fallback time); ties by the fallback time.
export function newestFirst<T>(items: T[], name: (x: T) => string, fallback: (x: T) => number): T[] {
  const key = (x: T) => nameDate(name(x)) ?? fallback(x);
  return [...items].sort((a, b) => key(b) - key(a) || fallback(b) - fallback(a));
}
