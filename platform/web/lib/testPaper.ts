import { ObjectId } from "mongodb";

// Everything needed to print / download a test: sections in order, each
// question with options, correct answer, marks and solution. Published
// questions come from questions + answers (what students are graded on);
// a question still in draft falls back to its cmdsquestions copy.
export type PaperQuestion = {
  n: number; // running number across the whole test
  id: string;
  type: string;
  paragraph: string;
  content: string;
  options: string[];
  answer: string[]; // option indexes ("0" = first) or numeric values
  solution: string;
  positive: number;
  negative: number;
};
export type Paper = {
  test: { id: string; name: string; code: string; category: string; durationMin: number; totalMarks: number; totalQuestions: number };
  org: { name: string; logoUrl: string; watermarkUrl?: string };
  sections: { name: string; questions: PaperQuestion[] }[];
};

export async function loadPaper(db: any, testId: string): Promise<Paper | null> {
  if (!ObjectId.isValid(testId)) return null;
  const t: any = await db.collection("tests").findOne({ _id: new ObjectId(testId) });
  if (!t) return null;
  const md: any[] = Array.isArray(t.metadata) ? t.metadata : [];
  const ids: string[] = md.flatMap((m) => (Array.isArray(m.qIds) ? m.qIds.map(String) : []));
  const oids = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const [pub, drafts, answers] = await Promise.all([
    db.collection("questions").find({ _id: { $in: oids } }).toArray(),
    db.collection("cmdsquestions").find({ _id: { $in: oids } }).toArray(),
    db.collection("answers").find({ qId: { $in: ids }, recordState: { $ne: "INACTIVE" } }).toArray(),
  ]);
  const pubById = new Map((pub as any[]).map((q) => [String(q._id), q]));
  const draftById = new Map((drafts as any[]).map((q) => [String(q._id), q]));
  const ansById = new Map((answers as any[]).map((a) => [String(a.qId), a]));
  const arr = (a: any): string[] => (a == null ? [] : Array.isArray(a) ? a.map(String) : [String(a)]);

  let n = 0;
  const sections = md.map((m) => ({
    name: m.name || "Section",
    questions: (Array.isArray(m.qIds) ? m.qIds.map(String) : []).map((id: string): PaperQuestion => {
      const p = pubById.get(id);
      const d = draftById.get(id);
      const mk = (m.marks || {})[id] || {};
      return {
        n: ++n,
        id,
        type: p?.type || d?.type || "SCQ",
        paragraph: String(d?.questionBody?.paragraph || p?.paragraph || ""),
        content: String(p?.content ?? d?.questionBody?.newText ?? ""),
        options: (p?.options || d?.solutionInfo?.optionBody?.newOptions || []).map(String),
        answer: ansById.has(id) ? arr(ansById.get(id).answer) : arr(d?.solutionInfo?.answer),
        solution: String(p?.solutionInfo?.explanation || d?.solutionInfo?.explanation || ""),
        positive: Number(mk.positive ?? 4),
        negative: Number(mk.negative ?? 0),
      };
    }),
  }));

  const orgId = t.contentSrc?.id || t.orgId || "";
  const org: any = ObjectId.isValid(orgId) ? await db.collection("organizations").findOne({ _id: new ObjectId(orgId) }, { projection: { name: 1, logoUrl: 1, watermarkUrl: 1 } }) : null;
  return {
    test: {
      id: String(t._id),
      name: t.name || "Test",
      code: t.code || "",
      category: t.category || "",
      durationMin: t.duration ? Math.round(Number(t.duration) / 60000) : 0,
      totalMarks: Number(t.totalMarks) || sections.reduce((s: number, x: any) => s + x.questions.reduce((a: number, q: PaperQuestion) => a + q.positive, 0), 0),
      totalQuestions: n,
    },
    org: { name: org?.name || "", logoUrl: org?.logoUrl || "", watermarkUrl: org?.watermarkUrl || "" },
    sections,
  };
}
