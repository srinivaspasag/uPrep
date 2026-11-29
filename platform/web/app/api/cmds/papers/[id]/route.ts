import { NextRequest, NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent } from "@/lib/roles";
import { loadPaper } from "@/lib/testPaper";

export const dynamic = "force-dynamic";

// A test's full paper — questions, answer key, solutions — for the
// printable paper and its PDF / Word / Excel downloads. Reads Mongo
// directly (the content service deliberately strips keys). Staff only,
// and only this institute's own tests.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile)) return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  if (!ObjectId.isValid(params.id)) return NextResponse.json({ error: "Invalid test id" }, { status: 400 });
  try {
    const db = await getDb();
    const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
    const t: any = await db.collection("tests").findOne({ _id: new ObjectId(params.id) }, { projection: { contentSrc: 1, orgId: 1 } });
    if (!t) return NextResponse.json({ error: "Test not found" }, { status: 404 });
    const owner = t.contentSrc?.id || t.orgId || "";
    if (owner && owner !== orgId && !session?.isSuperAdmin) return NextResponse.json({ error: "This test belongs to another institute." }, { status: 403 });
    const paper = await loadPaper(db, params.id);
    return paper ? NextResponse.json(paper) : NextResponse.json({ error: "Test not found" }, { status: 404 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to load paper" }, { status: 500 });
  }
}
