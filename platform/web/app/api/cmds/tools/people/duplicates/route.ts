import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { isStaff } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Read-only report: students that appear more than once in the institute.
// Nothing is merged or deleted here. Groups are made by phone or email (strong:
// almost certainly the same person) and by identical full name (weak: could be
// two people, so the admin must check).
export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session || !isStaff(session.profile)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const db = await getDb();
  const rows = await db
    .collection("orgmembers")
    .find(
      { orgId: session.orgId, profile: "STUDENT" },
      { projection: { memberId: 1, firstName: 1, lastName: 1, email: 1, contactNumber: 1, recordState: 1, programMemberships: 1, timeCreated: 1 } }
    )
    .limit(50000)
    .toArray();

  const progNames: Record<string, string> = {};
  const progs = await db.collection("orgprograms").find({ orgId: session.orgId }, { projection: { name: 1 } }).limit(2000).toArray().catch(() => []);
  for (const p of progs as any[]) progNames[String(p._id)] = p.name;

  const slim = (r: any) => ({
    id: String(r._id),
    memberId: r.memberId,
    name: `${r.firstName || ""} ${r.lastName || ""}`.trim(),
    email: r.email || "",
    phone: r.contactNumber || "",
    active: r.recordState === "ACTIVE",
    programs: (r.programMemberships || []).map((m: any) => progNames[m.programId] || m.programId),
    created: r.timeCreated || 0,
  });

  const keyers: { kind: "phone" | "email" | "name"; strong: boolean; key: (r: any) => string }[] = [
    { kind: "phone", strong: true, key: (r) => { const d = String(r.contactNumber || "").replace(/\D/g, ""); return d.length >= 8 ? d.slice(-10) : ""; } },
    { kind: "email", strong: true, key: (r) => String(r.email || "").trim().toLowerCase() },
    { kind: "name", strong: false, key: (r) => `${r.firstName || ""} ${r.lastName || ""}`.toLowerCase().replace(/\s+/g, " ").trim() },
  ];
  const seen = new Set<string>();
  const groups: any[] = [];
  for (const k of keyers) {
    const m = new Map<string, any[]>();
    for (const r of rows as any[]) {
      const v = k.key(r);
      if (!v) continue;
      (m.get(v) || m.set(v, []).get(v)!).push(r);
    }
    m.forEach((list, v) => {
      if (list.length < 2) return;
      const sig = list.map((r) => String(r._id)).sort().join(",");
      if (seen.has(sig)) return; // same set already reported under a stronger match
      seen.add(sig);
      groups.push({ matchedBy: k.kind, strong: k.strong, value: v, students: list.map(slim).sort((a, b) => a.created - b.created) });
    });
  }
  groups.sort((a, b) => Number(b.strong) - Number(a.strong) || b.students.length - a.students.length);
  return NextResponse.json({ groups, total: groups.length, studentsChecked: rows.length });
}
