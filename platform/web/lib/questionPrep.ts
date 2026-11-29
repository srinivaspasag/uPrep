import { ObjectId } from "mongodb";
import { isAdminProfile } from "@/lib/roles";

// Question preparation: the admin plans a test ("WT-09: Physics 15 → MJ,
// Maths 15 → MO"); each faculty adds questions to their own part; everyone
// sees done / pending per faculty; when every part is done the admin turns
// the plan into a test (one section per part, questions in the order added).
// Collection: questionprep { orgId, name, category, dueDate, parts[], testId }

export type PrepPart = { id: string; subject: string; facultyId: string; facultyName: string; target: number; questionIds: string[] };
export type PrepPlan = {
  _id: ObjectId;
  orgId: string;
  name: string;
  category?: string | null;
  dueDate?: string | null; // YYYY-MM-DD
  parts: PrepPart[];
  testId?: string | null;
  createdBy?: string;
  timeCreated: number;
  lastUpdated: number;
  recordState: "ACTIVE" | "DELETED";
};

export const PREP = "questionprep";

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
export async function addToPart(db: any, planId: string, partId: string, ids: string[]) {
  const plan: PrepPlan | null = await db.collection(PREP).findOne({ _id: new ObjectId(planId), recordState: "ACTIVE" });
  if (!plan) return;
  const parts = plan.parts.map((p) =>
    p.id === partId ? { ...p, questionIds: [...p.questionIds, ...ids.filter((id) => !p.questionIds.includes(id))] } : p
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
      return { ...x, questionIds, done, pending: Math.max(0, x.target - done), complete: done >= x.target };
    });
    const target = parts.reduce((s, x) => s + x.target, 0);
    const done = parts.reduce((s, x) => s + Math.min(x.done, x.target), 0);
    return {
      id: String(p._id),
      name: p.name,
      category: p.category || "",
      dueDate: p.dueDate || "",
      testId: p.testId || "",
      timeCreated: p.timeCreated,
      parts,
      target,
      done,
      pending: Math.max(0, target - done),
      ready: parts.length > 0 && parts.every((x) => x.complete),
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
    const subject = String(p?.subject || "").trim();
    const target = Math.round(Number(p?.target));
    const f = byId.get(String(p?.facultyId || ""));
    if (!subject) return "Every row needs a subject.";
    if (!(target >= 1 && target <= 500)) return `${subject}: number of questions must be 1–500.`;
    if (!f) return `${subject}: choose a faculty member.`;
    const prev = old.find((o) => o.id === p?.id);
    out.push({
      id: prev?.id || new ObjectId().toHexString().slice(-8),
      subject,
      facultyId: String(f._id),
      facultyName: `${f.firstName || ""} ${f.lastName || ""}`.trim() || f.memberId || "Faculty",
      target,
      questionIds: prev?.questionIds || [],
    });
  }
  return out;
}
