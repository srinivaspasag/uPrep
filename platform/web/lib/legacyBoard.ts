import { API, CALLING_APP, CALLING_APP_ID } from "./config";
import { getDb } from "./mongo";
import { catalogOwnerOrgs, resolveCourseCatalog } from "./grants";

// Calls the LIVE legacy board-services backend (Play, http://lmsbe:19016 in
// production) — the real Board Tree service: subject/chapter/topic nodes
// used to tag questions and content. See legacy/lms-master/board/
// board-services/app/controllers/Boards.java. Confirmed live and working
// this session (unlike org-services' getOrganization, which needed a data
// fix first) via a direct getChildren call against the deployed instance.
//
// Mirrors lib/legacyOrg.ts's callLegacy exactly (form-encoded POST,
// {result, errorCode, errorMessage} envelope) — duplicated rather than
// imported to keep each legacy-service client independently readable, same
// as callOrgService/callMembersService/callActivityLogger already are.
function setFormField(form: URLSearchParams, key: string, value: unknown) {
  if (value === undefined || value === null || value === "") return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      if (item !== null && typeof item === "object") {
        for (const [k, v] of Object.entries(item)) setFormField(form, `${key}[${i}].${k}`, v);
      } else {
        form.set(`${key}[${i}]`, String(item));
      }
    });
  } else if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      setFormField(form, `${key}.${k}`, v);
    }
  } else {
    form.set(key, String(value));
  }
}

// Resolves board ids straight to their own node name — no parent-walk
// needed. getTreesOfBoards's treeRootIds can be ANY node id (not just
// subjects); with depth 0 it returns just that node's own BoardTree,
// wrapping the BoardBasicInfo we want. Confirmed via
// board-mgmt/.../BoardManager.getTreesOfBoards -> BoardDAO.collectHierarchy,
// which collects hierarchy DOWNWARD from the given ids. This is what powers
// showing a question's tagged chapter/topic name in the Question Bank list.
export async function resolveBoardNames(
  orgId: string,
  ids: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return {};
  const out: Record<string, string> = {};
  for (const b of await fetchBoardInfos(orgId, unique)) if (b.name) out[b.id] = b.name;
  return out;
}

// Chapter (topic) names only: a tag on a subject itself (a top-level board,
// e.g. a whole paper bulk-imported as "Physics", or the default board) is not
// a chapter, so it gets no name here and the question counts as untagged —
// rather than "Physics" showing up as a topic under Chemistry.
export async function resolveChapterNames(
  orgId: string,
  ids: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return {};
  const out: Record<string, string> = {};
  for (const b of await fetchBoardInfos(orgId, unique))
    if (b.name && b.parentId && b.type.toUpperCase() !== "COURSE") out[b.id] = b.name;
  return out;
}

// The board service only returns boards OWNED by the ownerId asked for
// (BoardDAO.collectHierarchy filters ownerId). An institute that uses shared
// or linked subjects has its questions tagged to chapters owned by the
// providing org, so asking only with its own id left those chapters
// nameless ("Not tagged to a chapter" in analytics). Ask the institute
// first, then every org its course catalog comes from (same owner list the
// chapter picker uses — app/api/cmds/tools/boards) for whatever is missing.
type BoardInfo = { id: string; name: string; parentId: string | null; type: string };
async function ownerOrgsFor(orgId: string): Promise<string[]> {
  try {
    const db = await getDb();
    return catalogOwnerOrgs(orgId, await resolveCourseCatalog(db, orgId));
  } catch {
    return [orgId];
  }
}
async function treesFor(ownerId: string, ids: string[]): Promise<BoardInfo[]> {
  try {
    const res = await callBoardService<{ list?: any[] }>("getTreesOfBoards", {
      orgId: ownerId,
      userId: "admin",
      callingUserId: "admin",
      context: "ORG",
      ownerId,
      treeRootIds: ids,
      depth: 0,
    });
    return (res.list || [])
      .filter((t: any) => t?.board?.id)
      .map((t: any) => ({
        id: String(t.board.id),
        name: t.board.name || "",
        parentId: Array.isArray(t.board.parentIds) && t.board.parentIds.length ? String(t.board.parentIds[0]) : null,
        type: String(t.board.type || ""),
      }));
  } catch {
    return [];
  }
}
async function fetchBoardInfos(orgId: string, ids: string[]): Promise<BoardInfo[]> {
  const found = new Map<string, BoardInfo>();
  for (const b of await treesFor(orgId, ids)) found.set(b.id, b);
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) {
    const others = (await ownerOrgsFor(orgId)).filter((o) => o !== orgId);
    const lists = await Promise.all(others.map((o) => treesFor(o, missing)));
    for (const list of lists) for (const b of list) if (!found.has(b.id)) found.set(b.id, b);
  }
  return Array.from(found.values());
}

// Resolves a set of (usually chapter-level) board ids all the way up to
// their top-level Subject name — one extra batched getTreesOfBoards call on
// the union of parent ids, reusing the same BoardBasicInfo.parentIds field
// resolveBoardNames already receives but doesn't expose. Powers the
// per-subject rollup in student analytics: a question is tagged at chapter
// level (see resolveBoardNames's own comment), but "which subject is this
// student weak in" needs the subject, not the chapter.
export async function resolveBoardSubjects(
  orgId: string,
  chapterIds: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(new Set(chapterIds.filter(Boolean)));
  if (unique.length === 0) return {};
  try {
    const parentOf: Record<string, string | null> = {};
    const nameOf: Record<string, string> = {};
    for (const b of await fetchBoardInfos(orgId, unique)) {
      nameOf[b.id] = b.name;
      parentOf[b.id] = b.parentId;
    }
    const subjectIds = Array.from(new Set(Object.values(parentOf).filter(Boolean))) as string[];
    const subjectNames = subjectIds.length ? await resolveBoardNames(orgId, subjectIds) : {};
    const out: Record<string, string> = {};
    for (const id of unique) {
      const parentId = parentOf[id];
      out[id] = (parentId && subjectNames[parentId]) || nameOf[id] || "Other";
    }
    return out;
  } catch {
    return {};
  }
}

export async function callBoardService<T = any>(
  action: string,
  params: Record<string, unknown>
): Promise<T> {
  const form = new URLSearchParams({
    callingApp: CALLING_APP,
    callingAppId: CALLING_APP_ID,
  });
  for (const [key, value] of Object.entries(params)) {
    setFormField(form, key, value);
  }
  const resp = await fetch(`${API.board}/boards/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
    // Never from Next's data cache: a POST made while rendering a GET page is
    // cached by default, which served stale (even empty or failed) legacy
    // replies — e.g. chapters showing "Not tagged" after they were tagged.
    cache: "no-store",
  });
  const json = await resp.json().catch(() => ({}));
  if (json.errorCode) {
    throw new Error(json.errorMessage || json.errorCode);
  }
  return (json.result ?? {}) as T;
}
