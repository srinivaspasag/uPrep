import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { getCutoffs } from "@/lib/performance";
import { STUDENT_CATEGORIES } from "@/lib/studentCategory";

export const dynamic = "force-dynamic";

// Category cut-offs (% of total marks). GET: staff; PUT: admin only
// (middleware, lib/roles ADMIN_ONLY_WRITE_PREFIXES).
export async function GET(req: NextRequest) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  return NextResponse.json({ cutoffs: await getCutoffs(await getDb(), orgId) });
}

export async function PUT(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { cutoffs?: Record<string, unknown>; orgId?: string };
  const orgId = await resolveOrgId(req, b.orgId);
  const cutoffs: Record<string, number> = {};
  for (const c of STUDENT_CATEGORIES) {
    const v = Number(b.cutoffs?.[c]);
    if (!Number.isFinite(v) || v < 0 || v > 100) return NextResponse.json({ error: `Cut-off for ${c} must be between 0 and 100 %` }, { status: 400 });
    cutoffs[c] = Math.round(v * 10) / 10;
  }
  const db = await getDb();
  await db.collection("performancesettings").updateOne({ orgId }, { $set: { orgId, cutoffs, lastUpdated: Date.now() } }, { upsert: true });
  return NextResponse.json({ cutoffs });
}
