import { ObjectId } from "mongodb";
import { testAnalytics } from "@/lib/testAnalytics";
import { DEFAULT_TEST_CATEGORIES, inferCategory } from "@/lib/testCategories";
import { DEFAULT_CUTOFFS, STUDENT_CATEGORIES } from "@/lib/studentCategory";

// Performance analysis over a day / week / month: every test students
// finished in the period, each student's average % across the tests they
// took (ranked), and their standing against their category's cut-off.
// Scores come from lib/testAnalytics, so they match Test Analytics exactly.

export type PeriodKind = "day" | "week" | "month";
const IST = 330 * 60 * 1000; // India time, so "a day" is a day in India

function ymd(ms: number): string {
  return new Date(ms + IST).toISOString().slice(0, 10);
}

export function periodBounds(kind: PeriodKind, date: string) {
  const [y, m, d] = (date || ymd(Date.now())).split("-").map(Number);
  let start = Date.UTC(y, m - 1, d) - IST;
  let end = start + 86400000;
  if (kind === "week") {
    const dow = (new Date(start + IST).getUTCDay() + 6) % 7; // Monday = 0
    start -= dow * 86400000;
    end = start + 7 * 86400000;
  } else if (kind === "month") {
    start = Date.UTC(y, m - 1, 1) - IST;
    end = Date.UTC(y, m, 1) - IST;
  }
  const fmt = (ms: number, o: Intl.DateTimeFormatOptions) => new Date(ms + IST).toLocaleDateString("en-IN", { timeZone: "UTC", ...o });
  const label =
    kind === "day"
      ? fmt(start, { weekday: "short", day: "2-digit", month: "short", year: "numeric" })
      : kind === "week"
      ? `${fmt(start, { day: "2-digit", month: "short" })} – ${fmt(end - 1, { day: "2-digit", month: "short", year: "numeric" })}`
      : fmt(start, { month: "long", year: "numeric" });
  const prev = kind === "month" ? ymd(Date.UTC(y, m - 2, 1) - IST) : ymd(start - (kind === "week" ? 7 : 1) * 86400000);
  const next = kind === "month" ? ymd(Date.UTC(y, m, 1) - IST) : ymd(end);
  return { start, end, label, prev, next, date: ymd(start) };
}

export async function getCutoffs(db: any, orgId: string): Promise<Record<string, number>> {
  const s: any = await db.collection("performancesettings").findOne({ orgId });
  return { ...DEFAULT_CUTOFFS, ...(s?.cutoffs || {}) };
}

export async function performance(
  db: any,
  orgId: string,
  opts: { kind: PeriodKind; date: string; programId?: string; testType?: string }
) {
  const period = periodBounds(opts.kind, opts.date);
  const cutoffs = await getCutoffs(db, orgId);

  const sFilter: any = { orgId, profile: "STUDENT", recordState: "ACTIVE" };
  if (opts.programId) sFilter["programMemberships.programId"] = opts.programId;
  const members: any[] = await db.collection("orgmembers").find(sFilter).project({ firstName: 1, lastName: 1, memberId: 1, category: 1 }).toArray();
  const memberById = new Map(members.map((m) => [String(m._id), m]));

  const atts: any[] = await db
    .collection("userentityattempts")
    .find({ orgId, "entity.type": "TEST", finished: true, endTime: { $gte: period.start, $lt: period.end }, userId: { $in: Array.from(memberById.keys()) } })
    .project({ "entity.id": 1 })
    .toArray();
  let testIds = Array.from(new Set(atts.map((a) => String(a.entity?.id || "")).filter(Boolean)));

  const cats = [
    ...DEFAULT_TEST_CATEGORIES,
    ...((await db.collection("testcategories").find({ orgId }).toArray()) as any[]).map((c) => ({ code: c.code, name: c.name })),
  ];
  const docs: any[] = await db
    .collection("tests")
    .find({ _id: { $in: testIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id)) } })
    .project({ name: 1, category: 1 })
    .toArray();
  const typeOf = new Map(docs.map((t) => [String(t._id), t.category || inferCategory(t.name || "", cats) || ""]));
  if (opts.testType) testIds = testIds.filter((id) => typeOf.get(id) === opts.testType);

  type Took = { testId: string; name: string; score: number; total: number; percent: number; rank: number; outOf: number };
  const took = new Map<string, Took[]>();
  const tests: { testId: string; name: string; type: string; date: number; totalMarks: number; appeared: number; avgPercent: number; highest: number }[] = [];
  for (const testId of testIds) {
    const a = await testAnalytics(db, orgId, testId, null);
    const rows = (a?.resultSheet || []).filter((r: any) => memberById.has(r.userId) && r.lastAt >= period.start && r.lastAt < period.end);
    if (!rows.length) continue;
    const total = a.test?.totalMarks || 0;
    for (const r of rows) {
      const list = took.get(r.userId) || [];
      list.push({ testId, name: a.test?.name || "Test", score: r.score, total, percent: r.percent, rank: r.rank, outOf: r.totalStudents });
      took.set(r.userId, list);
    }
    tests.push({
      testId,
      name: a.test?.name || "Test",
      type: typeOf.get(testId) || "",
      date: Math.max(...rows.map((r: any) => r.lastAt)),
      totalMarks: total,
      appeared: rows.length,
      avgPercent: Math.round((rows.reduce((s: number, r: any) => s + r.percent, 0) / rows.length) * 10) / 10,
      highest: Math.max(...rows.map((r: any) => r.score)),
    });
  }
  tests.sort((a, b) => a.date - b.date);

  const r1 = (x: number) => Math.round(x * 10) / 10;
  const students = Array.from(took.entries()).map(([uid, list]) => {
    const m = memberById.get(uid);
    const category = m?.category || "";
    const cutoff = cutoffs[category || "GENERAL"];
    const avgPercent = r1(list.reduce((s, t) => s + t.percent, 0) / list.length);
    return {
      userId: uid,
      name: `${m?.firstName || ""} ${m?.lastName || ""}`.trim() || m?.memberId || "Student",
      memberId: m?.memberId || "",
      category,
      testsTaken: list.length,
      avgPercent,
      totalScore: list.reduce((s, t) => s + t.score, 0),
      totalMarks: list.reduce((s, t) => s + t.total, 0),
      best: Math.max(...list.map((t) => t.percent)),
      cutoff,
      margin: r1(avgPercent - cutoff),
      status: avgPercent >= cutoff ? "ABOVE" : "BELOW",
      tests: list,
      rank: 0,
    };
  });
  students.sort((a, b) => b.avgPercent - a.avgPercent || b.testsTaken - a.testsTaken);
  students.forEach((s, i, all) => (s.rank = i > 0 && s.avgPercent === all[i - 1].avgPercent ? all[i - 1].rank : i + 1));

  const absent = members
    .filter((m) => !took.has(String(m._id)))
    .map((m) => ({ userId: String(m._id), name: `${m.firstName || ""} ${m.lastName || ""}`.trim() || m.memberId, memberId: m.memberId || "", category: m.category || "" }));

  const byCategory = [...STUDENT_CATEGORIES, ""].map((c) => {
    const list = students.filter((s) => s.category === c);
    return {
      category: c || "NOT_SET",
      cutoff: cutoffs[c || "GENERAL"],
      students: list.length,
      above: list.filter((s) => s.status === "ABOVE").length,
      below: list.filter((s) => s.status === "BELOW").length,
      avgPercent: list.length ? r1(list.reduce((s, x) => s + x.avgPercent, 0) / list.length) : 0,
      topper: list[0] ? { name: list[0].name, avgPercent: list[0].avgPercent } : null,
    };
  });

  return {
    period,
    cutoffs,
    summary: {
      testsHeld: tests.length,
      appeared: students.length,
      absent: absent.length,
      avgPercent: students.length ? r1(students.reduce((s, x) => s + x.avgPercent, 0) / students.length) : 0,
      highest: students[0]?.avgPercent ?? 0,
      above: students.filter((s) => s.status === "ABOVE").length,
    },
    tests,
    byCategory,
    students,
    absent,
  };
}
