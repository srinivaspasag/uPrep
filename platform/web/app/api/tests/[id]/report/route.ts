import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { buildTestReport } from "@/lib/testReport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The student's own report on a test they finished: same report the
// institute sees. Identity comes only from the session, and the test's
// "Show results" setting is honoured (hidden -> { hidden: true }), same
// gate as /api/tests/[id]/review.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!ObjectId.isValid(params.id)) return NextResponse.json({ error: "Invalid test id" }, { status: 400 });
  try {
    const db = await getDb();
    const test: any = await db.collection("tests").findOne({ _id: new ObjectId(params.id) }, { projection: { resultVisibility: 1 } });
    if (!test) return NextResponse.json({ error: "Test not found" }, { status: 404 });
    if (String(test.resultVisibility || "VISIBLE").toUpperCase() !== "VISIBLE") return NextResponse.json({ hidden: true });
    const report = await buildTestReport(db, session.orgId, params.id, session.id);
    if (!report) return NextResponse.json({ error: "No completed attempt found" }, { status: 404 });
    return NextResponse.json(report);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load the report" }, { status: 500 });
  }
}
