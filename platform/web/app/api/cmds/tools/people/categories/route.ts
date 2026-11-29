import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { normalizeStudentCategory } from "@/lib/studentCategory";

export const dynamic = "force-dynamic";

// Set existing students' category in bulk from an Excel/CSV paste:
// { rows: [{ memberId: "2611050", category: "BC" }, …] }. Admin only
// (middleware: writes under /api/cmds/tools/people).
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { rows?: { memberId?: string; category?: string }[]; orgId?: string };
  const orgId = await resolveOrgId(req, b.orgId);
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
  const db = await getDb();
  let updated = 0;
  const notFound: string[] = [];
  const badCategory: string[] = [];
  for (const r of rows) {
    const memberId = String(r.memberId || "").trim();
    if (!memberId) continue;
    const category = normalizeStudentCategory(r.category);
    if (!category) {
      badCategory.push(`${memberId} (${r.category || "blank"})`);
      continue;
    }
    const res = await db
      .collection("orgmembers")
      .updateOne({ orgId, memberId, profile: "STUDENT", recordState: "ACTIVE" }, { $set: { category, lastUpdated: Date.now() } });
    if (res.matchedCount) updated++;
    else notFound.push(memberId);
  }
  return NextResponse.json({ updated, notFound, badCategory });
}
