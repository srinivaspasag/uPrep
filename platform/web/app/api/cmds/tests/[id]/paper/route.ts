import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent } from "@/lib/roles";
import { loadPaper } from "@/lib/testPaper";

export const dynamic = "force-dynamic";

// GET: the test's questions, answer key and solutions for Download
// (question paper / key / solutions as PDF, Word or Excel). Staff only, and
// only for this institute's own tests.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile)) return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const db = await getDb();
  const t: any = await db.collection("tests").findOne({ _id: (await import("mongodb")).ObjectId.isValid(params.id) ? new (await import("mongodb")).ObjectId(params.id) : null }, { projection: { contentSrc: 1, orgId: 1 } });
  if (!t) return NextResponse.json({ error: "Test not found" }, { status: 404 });
  const owner = t.contentSrc?.id || t.orgId || "";
  if (owner && owner !== orgId && !session?.isSuperAdmin) return NextResponse.json({ error: "This test belongs to another institute." }, { status: 403 });
  const paper = await loadPaper(db, params.id);
  return paper ? NextResponse.json(paper) : NextResponse.json({ error: "Test not found" }, { status: 404 });
}
