import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { sessionFromReq } from "@/lib/server-session";
import { canManageContent } from "@/lib/roles";
import { DEFAULT_TEST_CATEGORIES, normalizeCategoryCode, type TestCategory } from "@/lib/testCategories";

export const dynamic = "force-dynamic";

// Test categories for the caller's institute: the built-ins (Daily / Weekly /
// Monthly / Grand Test) + any the institute added (testcategories).
async function listFor(orgId: string): Promise<TestCategory[]> {
  const db = await getDb();
  const own = await db.collection("testcategories").find({ orgId }).sort({ timeCreated: 1 }).toArray();
  const out: TestCategory[] = [...DEFAULT_TEST_CATEGORIES];
  for (const c of own as any[]) if (!out.some((x) => x.code === c.code)) out.push({ code: c.code, name: c.name });
  return out;
}

export async function GET(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!session) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  try {
    return NextResponse.json({ categories: await listFor(orgId) });
  } catch (e: any) {
    return NextResponse.json({ categories: DEFAULT_TEST_CATEGORIES, error: e?.message }, { status: 500 });
  }
}

// Add a category: { code: "UT", name: "Unit Test" }
export async function POST(req: NextRequest) {
  const session = await sessionFromReq(req);
  if (!canManageContent(session?.profile))
    return NextResponse.json({ error: "You don't have access to content management." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { code?: string; name?: string; orgId?: string };
  const orgId = await resolveOrgId(req, b.orgId);
  const code = normalizeCategoryCode(b.code || "");
  const name = (b.name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!code || !name) return NextResponse.json({ error: "Enter a short code (e.g. UT) and a name (e.g. Unit Test)." }, { status: 400 });
  try {
    const existing = await listFor(orgId);
    const clash = existing.find((c) => c.code === code || c.name.toLowerCase() === name.toLowerCase());
    if (clash) return NextResponse.json({ error: `"${clash.name} (${clash.code})" already exists.` }, { status: 409 });
    const db = await getDb();
    await db.collection("testcategories").insertOne({ orgId, code, name, createdBy: session?.id || "", timeCreated: Date.now() });
    return NextResponse.json({ category: { code, name }, categories: await listFor(orgId) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Couldn't add the category" }, { status: 500 });
  }
}
