import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent } from "@/lib/roles";
import { KEYLOG, showKey } from "@/lib/keyLog";

export const dynamic = "force-dynamic";

// GET ?testId=…  (one test)  |  ?range=week|month|all  |  ?from=YYYY-MM-DD&to=YYYY-MM-DD
// Calendar week = Monday to Sunday, month = calendar month (IST).
function range(r: string, from: string, to: string): { gte: number; lte: number } {
  const IST = 5.5 * 3600 * 1000;
  const now = new Date(Date.now() + IST);
  const dayStart = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST;
  if (from || to) {
    return { gte: from ? new Date(from + "T00:00:00+05:30").getTime() : 0, lte: to ? new Date(to + "T23:59:59.999+05:30").getTime() : Date.now() + 1e9 };
  }
  if (r === "week") {
    const dow = (now.getUTCDay() + 6) % 7; // Monday = 0
    const s = dayStart(now) - dow * 864e5;
    return { gte: s, lte: s + 7 * 864e5 - 1 };
  }
  if (r === "month") {
    const s = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - IST;
    const e = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - IST - 1;
    return { gte: s, lte: e };
  }
  return { gte: 0, lte: Date.now() + 1e9 };
}

export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile)) return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const q: any = { orgId: session!.orgId };
  const testId = sp.get("testId");
  if (testId) q.testId = testId;
  const rg = range(sp.get("range") || "all", sp.get("from") || "", sp.get("to") || "");
  q.at = { $gte: rg.gte, $lte: rg.lte };
  const db = await getDb();
  const rows: any[] = await db.collection(KEYLOG).find(q).sort({ at: -1 }).limit(2000).toArray();
  return NextResponse.json({
    range: rg,
    items: rows.map((r) => ({
      id: String(r._id),
      testId: r.testId,
      testName: r.testName,
      qNo: r.qNo,
      section: r.section,
      source: r.source,
      graceOn: r.graceOn,
      oldKey: showKey(r.oldKey, r.qType),
      newKey: showKey(r.newKey, r.qType),
      by: r.byName,
      changed: r.changed,
      students: r.students,
      at: r.at,
    })),
  });
}
