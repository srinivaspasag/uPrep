import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { performance, type PeriodKind } from "@/lib/performance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET ?kind=day|week|month&date=YYYY-MM-DD[&programId=][&testType=DT]
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const orgId = await resolveOrgId(req, sp.get("orgId"));
  const kind = (["day", "week", "month"].includes(sp.get("kind") || "") ? sp.get("kind") : "week") as PeriodKind;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.get("date") || "") ? (sp.get("date") as string) : "";
  try {
    const db = await getDb();
    return NextResponse.json(
      await performance(db, orgId, { kind, date, programId: sp.get("programId") || undefined, testType: sp.get("testType") || undefined })
    );
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load performance" }, { status: 500 });
  }
}
