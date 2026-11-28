import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { buildTestReport } from "@/lib/testReport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Institute view of one student's report on one test (opened from the
// Result Sheet / Student Analytics). Staff-only: /api/cmds is guarded by
// middleware; the report is scoped to the caller's institute.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const userId = req.nextUrl.searchParams.get("userId") || "";
  if (!userId) return NextResponse.json({ error: "userId is required" }, { status: 400 });
  try {
    const report = await buildTestReport(await getDb(), orgId, params.id, userId);
    if (!report) return NextResponse.json({ error: "No finished attempt by this student on this test" }, { status: 404 });
    return NextResponse.json(report);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load the report" }, { status: 500 });
  }
}
