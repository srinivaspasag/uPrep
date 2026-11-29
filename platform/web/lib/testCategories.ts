// Test Category (Daily / Weekly / Monthly / Grand Test …). Stored on the test
// as `category: "<CODE>"`. The four built-ins are always available; an
// institute can add its own (testcategories collection, per org).

export type TestCategory = { code: string; name: string; builtIn?: boolean };

export const DEFAULT_TEST_CATEGORIES: TestCategory[] = [
  { code: "DT", name: "Daily Test", builtIn: true },
  { code: "WT", name: "Weekly Test", builtIn: true },
  { code: "MT", name: "Monthly Test", builtIn: true },
  { code: "GT", name: "Grand Test", builtIn: true },
];

// "ut", " U.T " → "UT"; letters/digits only, max 8
export function normalizeCategoryCode(code: string): string {
  return (code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

// Suggest a category from the test name the way institutes already name
// tests: "WT-17 (23.11.26) REP/NEET", "DT-44 PHY …", "REP-JEE-DT-49-…",
// "GT 03". The code must stand alone and be followed by a number.
export function inferCategory(name: string, categories: TestCategory[]): string {
  const n = (name || "").toUpperCase();
  for (const c of categories) {
    const re = new RegExp(`(^|[^A-Z0-9])${c.code}[\\s\\-_.#]*\\d`);
    if (re.test(n)) return c.code;
  }
  return "";
}

export function categoryLabel(code: string | null | undefined, categories: TestCategory[]): string {
  if (!code) return "";
  const c = categories.find((x) => x.code === code);
  return c ? `${c.name} (${c.code})` : code;
}
