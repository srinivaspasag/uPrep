import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { isAdminProfile } from "@/lib/roles";
import { findExistingStudent } from "@/lib/peopleMatch";

export const dynamic = "force-dynamic";

// POST { rows: [{ key, memberId, firstName, lastName, email, contactNumber }] }
// → { matches: [{ key, by, existing: { id, name, memberId, inactive } }] }
// Read-only: tells Bulk Upload's review step which rows are students that are
// already in the institute, so they are moved instead of created twice.
export async function POST(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!isAdminProfile(session?.profile)) return NextResponse.json({ error: "Only institute admins can do this." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const orgId = await resolveOrgId(req, b.orgId);
  const rows: any[] = Array.isArray(b.rows) ? b.rows.slice(0, 2000) : [];
  const db = await getDb();
  const matches: any[] = [];
  for (const r of rows) {
    const f = await findExistingStudent(db, orgId, r, true);
    if (!f) continue;
    const d = f.doc;
    matches.push({
      key: r.key,
      by: f.by,
      existing: {
        id: String(d._id),
        name: `${d.firstName || ""} ${d.lastName || ""}`.trim(),
        memberId: d.memberId,
        inactive: d.recordState !== "ACTIVE",
      },
    });
  }
  return NextResponse.json({ matches });
}
