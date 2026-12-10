import { upperName } from "@/lib/upperName";
import { ObjectId } from "mongodb";
import { isAdminProfile } from "@/lib/roles";

// Question preparation: the admin plans a test ("WT-09: Physics 15 → MJ,
// Maths 15 → MO"); each faculty adds questions to their own part; everyone
// sees done / pending per faculty; when every part is done the admin turns
// the plan into a test (one section per part, questions in the order added).
// Collection: questionprep { orgId, name, category, dueDate, parts[], testId }

// Review: a part starts as "draft"; the faculty sends it for review once all
// questions are in ("submitted"); the admin approves it or sends it back with
// a note ("changes"). Changing the questions afterwards puts it back to draft.
export type PartStatus = "draft" | "submitted" | "approved" | "changes";
export type PrepPart = {
  id: string;
  subject: string;
  facultyId: string;
  facultyName: string;
  target: number;
  questionIds: string[];
  topics?: { name: string; target: number }[]; // optional topic-wise split of the target
  topicOf?: Record<string, string>; // questionId -> topic name
  topicReviewed?: Record<string, boolean>; // topic name -> the subject faculty has reviewed its questions
  status?: PartStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
};
export type PrepPlan = {
  _id: ObjectId;
  orgId: string;
  name: string;
  category?: string | null;
  dueDate?: string | null; // YYYY-MM-DD — questions needed by
  testDate?: string | null; // YYYY-MM-DD — the day the test is held
  testTime?: string | null; // HH:MM (IST)
  parts: PrepPart[];
  testId?: string | null;
  createdBy?: string;
  timeCreated: number;
  lastUpdated: number;
  recordState: "ACTIVE" | "DELETED";
};

export const PREP = "questionprep";

export const cleanDate = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null);
export const cleanTime = (v: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || "")) ? String(v) : null);

// Parses "planId.partId" (what Add Question / Import send).
export function parsePrepRef(ref: unknown): { planId: string; partId: string } | null {
  const [planId, partId] = String(ref || "").split(".");
  return planId && partId && ObjectId.isValid(planId) ? { planId, partId } : null;
}

export function canWorkOnPart(session: { id: string; profile: string } | null, part: PrepPart | undefined): boolean {
  if (!session || !part) return false;
  return isAdminProfile(session.profile) || part.facultyId === session.id;
}

// Adds question ids to one part (no duplicates, kept in the order added).
export async function addToPart(db: any, planId: string, partId: string, ids: string[], topic?: string) {
  const plan: PrepPlan | null = await db.collection(PREP).findOne({ _id: new ObjectId(planId), recordState: "ACTIVE" });
  if (!plan) return;
  const parts = plan.parts.map((p) =>
    p.id === partId
      ? {
          ...p,
          questionIds: [...p.questionIds, ...ids.filter((id) => !p.questionIds.includes(id))],
          topicOf: topic && (p.topics || []).some((t) => t.name === topic) ? { ...(p.topicOf || {}), ...Object.fromEntries(ids.filter((id) => !p.questionIds.includes(id)).map((id) => [id, topic])) } : p.topicOf,
          topicReviewed: topic ? { ...(p.topicReviewed || {}), [topic]: false } : p.topicReviewed, // new questions need reviewing
          status: "draft" as const,
        }
      : p
  );
  await db.collection(PREP).updateOne({ _id: plan._id }, { $set: { parts, lastUpdated: Date.now() } });
}

// Done = questions in the part that still exist (a deleted question no
// longer counts). Returns the plan shaped for the screen.
export async function withProgress(db: any, plans: PrepPlan[]) {
  const all = Array.from(new Set(plans.flatMap((p) => p.parts.flatMap((x) => x.questionIds)))).filter((id) => ObjectId.isValid(id));
  const live = new Set<string>();
  if (all.length) {
    const oids = all.map((id) => new ObjectId(id));
    for (const c of ["cmdsquestions", "questions"]) {
      const docs: any[] = await db.collection(c).find({ _id: { $in: oids }, recordState: "ACTIVE" }).project({ _id: 1 }).toArray();
      docs.forEach((d) => live.add(String(d._id)));
    }
  }
  return plans.map((p) => {
    const parts = p.parts.map((x) => {
      const questionIds = x.questionIds.filter((id) => live.has(id));
      const done = questionIds.length;
      const topicOf: Record<string, string> = {};
      for (const id of questionIds) if (x.topicOf?.[id]) topicOf[id] = x.topicOf[id];
      const topics = (x.topics || []).map((t) => ({ ...t, done: questionIds.filter((id) => topicOf[id] === t.name).length, reviewed: !!x.topicReviewed?.[t.name] }));
      const topicShort = topics.reduce((s, t) => s + Math.max(0, t.target - t.done), 0);
      return {
        ...x,
        questionIds,
        topics,
        topicOf,
        done,
        pending: Math.max(Math.max(0, x.target - done), topicShort),
        complete: done >= x.target && topicShort === 0,
        allReviewed: topics.every((t) => t.reviewed),
        status: (x.status || "draft") as PartStatus,
        reviewNote: x.reviewNote || "",
      };
    });
    const target = parts.reduce((s, x) => s + x.target, 0);
    const done = parts.reduce((s, x) => s + Math.min(x.done, x.target), 0);
    return {
      id: String(p._id),
      name: p.name,
      category: p.category || "",
      dueDate: p.dueDate || "",
      testDate: p.testDate || "",
      testTime: p.testTime || "",
      testId: p.testId || "",
      timeCreated: p.timeCreated,
      parts,
      target,
      done,
      pending: Math.max(0, target - done),
      approved: parts.every((x) => x.status === "approved"),
      ready: parts.length > 0 && parts.every((x) => x.complete && x.status === "approved"),
    };
  });
}

// Validates the admin's plan form. Faculty must be staff of this institute.
export async function cleanParts(db: any, orgId: string, input: any[], old: PrepPart[] = []): Promise<PrepPart[] | string> {
  if (!Array.isArray(input) || !input.length) return "Add at least one subject.";
  const ids = input.map((p) => String(p?.facultyId || "")).filter((id) => ObjectId.isValid(id));
  const staff: any[] = ids.length
    ? await db
        .collection("orgmembers")
        .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, orgId, profile: { $in: ["MANAGER", "TEACHER", "EDITOR"] } })
        .project({ firstName: 1, lastName: 1, memberId: 1 })
        .toArray()
    : [];
  const byId = new Map(staff.map((s) => [String(s._id), s]));
  const out: PrepPart[] = [];
  for (const p of input) {
    const subject = upperName(p?.subject);
    const target = Math.round(Number(p?.target));
    const f = byId.get(String(p?.facultyId || ""));
    if (!subject) return "Every row needs a subject.";
    if (!(target >= 1 && target <= 500) && !(Array.isArray(p?.topics) && p.topics.length)) return `${subject}: number of questions must be 1–500.`;
    if (!f) return `${subject}: choose a faculty member.`;
    // optional topics: [{name, target}] — the subject's target becomes their total
    const topics: { name: string; target: number }[] = [];
    for (const t of Array.isArray(p?.topics) ? p.topics : []) {
      const name = upperName(t?.name).slice(0, 60);
      const tt = Math.round(Number(t?.target));
      if (!name) continue;
      if (!(tt >= 1 && tt <= 500)) return `${subject} → ${name}: topic question count must be 1–500.`;
      if (topics.some((x) => x.name.toLowerCase() === name.toLowerCase())) return `${subject}: topic "${name}" is listed twice.`;
      topics.push({ name, target: tt });
    }
    const prev = old.find((o) => o.id === p?.id);
    out.push({
      id: prev?.id || new ObjectId().toHexString().slice(-8),
      subject,
      facultyId: String(f._id),
      facultyName: `${f.firstName || ""} ${f.lastName || ""}`.trim() || f.memberId || "Faculty",
      target: topics.length ? topics.reduce((s, t) => s + t.target, 0) : target,
      questionIds: prev?.questionIds || [],
      topics,
      topicOf: Object.fromEntries(Object.entries(prev?.topicOf || {}).map(([q, tn]) => [q, upperName(tn)]).filter(([, tn]) => topics.some((t) => t.name === tn))),
      topicReviewed: Object.fromEntries(Object.entries(prev?.topicReviewed || {}).map(([tn, v]) => [upperName(tn), v]).filter(([tn]) => topics.some((t) => t.name === tn && prev?.topics?.some((o) => upperName(o.name) === tn && o.target === t.target)))),
    });
  }
  return out;
}
