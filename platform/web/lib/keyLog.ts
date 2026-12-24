import { ObjectId, type Db } from "mongodb";

// Key change log: every time the answer key of a question that is in a test
// changes (the question is edited, or grace marks are switched on/off), one
// row per test is kept — who, when, old key -> new key, and how many students'
// marks moved. Reports (per test, weekly, monthly) read from here.
export const KEYLOG = "keychanges";

export type KeyLogRow = {
  _id?: any;
  orgId: string;
  testId: string;
  testName: string;
  qId: string;
  qNo: number; // position in the test
  section: string;
  qType: string;
  source: "edit" | "grace";
  graceOn?: boolean;
  oldKey: string[] | null;
  newKey: string[] | null;
  by: string;
  byName: string;
  changed: number; // answers whose verdict changed
  students: number; // students whose marks moved
  at: number;
};

const sameItems = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");
export const keyChanged = (a: string[], b: string[]) => !sameItems(a.map(String), b.map(String));

// 0 -> A, 1 -> B ... for option-based questions; numbers / pairs stay as they are.
export function showKey(key: string[] | null | undefined, qType: string): string {
  if (!key || !key.length) return "—";
  const opt = ["SCQ", "MCQ", "PARA"].includes(String(qType).toUpperCase());
  return key.map((k) => (opt && /^\d+$/.test(String(k)) && Number(k) < 26 ? String.fromCharCode(65 + Number(k)) : String(k))).join(", ");
}

export async function logKeyChange(
  db: Db,
  p: {
    orgId: string;
    qId: string;
    qType: string;
    source: "edit" | "grace";
    graceOn?: boolean;
    oldKey: string[] | null;
    newKey: string[] | null;
    by: string;
    byName: string;
    changed: number;
    students: number;
    onlyTestId?: string;
  }
) {
  const q: any = { "metadata.qIds": p.qId };
  const tests: any[] = await db.collection("tests").find(p.onlyTestId ? { ...q, _id: new ObjectId(p.onlyTestId) } : q).project({ name: 1, title: 1, metadata: 1 }).toArray();
  const at = Date.now();
  const rows: KeyLogRow[] = tests.map((t) => {
    let qNo = 0;
    let section = "";
    let n = 0;
    for (const m of t.metadata || []) {
      for (const id of m?.qIds || []) {
        n++;
        if (String(id) === p.qId) {
          qNo = n;
          section = String(m?.name || "");
        }
      }
    }
    return {
      orgId: p.orgId,
      testId: String(t._id),
      testName: t.name || t.title || "Test",
      qId: p.qId,
      qNo,
      section,
      qType: p.qType,
      source: p.source,
      graceOn: p.graceOn,
      oldKey: p.oldKey,
      newKey: p.newKey,
      by: p.by,
      byName: p.byName,
      changed: p.changed,
      students: p.students,
      at,
    };
  });
  if (rows.length) await db.collection(KEYLOG).insertMany(rows as any[]);
}
