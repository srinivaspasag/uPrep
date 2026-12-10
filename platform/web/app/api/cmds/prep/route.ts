import { upperName } from "@/lib/upperName";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent, isAdminProfile } from "@/lib/roles";
import { normalizeCategoryCode } from "@/lib/testCategories";
import { cleanDate, cleanParts, cleanTime, PREP, withProgress } from "@/lib/questionPrep";

export const dynamic = "force-dynamic";

// GET: every open plan of the institute with done / pending per faculty,
// plus the staff list for the admin's "New plan" form.
export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile)) return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  try {
    const db = await getDb();
    const plans: any[] = await db.collection(PREP).find({ orgId, recordState: "ACTIVE" }).sort({ testDate: 1, dueDate: 1, timeCreated: 1 }).toArray();
    const staff: any[] = await db
      .collection("orgmembers")
      .find({ orgId, profile: { $in: ["MANAGER", "TEACHER", "EDITOR"] }, recordState: { $ne: "DELETED" } })
      .project({ firstName: 1, lastName: 1, memberId: 1, profile: 1 })
      .toArray();
    return NextResponse.json({
      me: session!.id,
      isAdmin: isAdminProfile(session?.profile),
      plans: await withProgress(db, plans),
      staff: staff.map((s) => ({
        id: String(s._id),
        name: `${s.firstName || ""} ${s.lastName || ""}`.trim() || s.memberId || "Staff",
        profile: s.profile,
      })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load" }, { status: 500 });
  }
}

// POST (admin): new plan { name, category, dueDate, parts: [{subject, facultyId, target}] }
export async function POST(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!isAdminProfile(session?.profile)) return NextResponse.json({ error: "Only institute admins can plan tests." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const orgId = await resolveOrgId(req, b.orgId);
  const name = upperName(b.name);
  if (!name) return NextResponse.json({ error: "Test name is required" }, { status: 400 });
  try {
    const db = await getDb();
    const parts = await cleanParts(db, orgId, b.parts);
    if (typeof parts === "string") return NextResponse.json({ error: parts }, { status: 400 });
    const now = Date.now();
    const r = await db.collection(PREP).insertOne({
      orgId,
      name,
      category: normalizeCategoryCode(b.category || "") || null,
      dueDate: cleanDate(b.dueDate),
      testDate: cleanDate(b.testDate),
      testTime: cleanTime(b.testTime),
      parts,
      testId: null,
      createdBy: session!.id,
      timeCreated: now,
      lastUpdated: now,
      recordState: "ACTIVE",
    });
    return NextResponse.json({ ok: true, id: String(r.insertedId) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to save" }, { status: 500 });
  }
}
