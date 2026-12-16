// Pictures for an Aira answer. Aira's model only writes text, so a diagram
// (circuit, ring structure, figure) can't come from it. When the student's
// question matches a question already in the institute's own bank, the
// original diagrams of that question and of its solution are shown under the
// answer. Nothing is drawn or guessed.
import type { Db } from "mongodb";

export type AiraPicture = { url: string; from: "question" | "solution" };

const STOP = new Set("the and for are was with that this from what which how why when where then than into your you its not can will find given calculate value show have has had been being these those their there about between each such also".split(" "));

function words(s: string): Set<string> {
  const t = s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\\[a-zA-Z]+/g, " ")
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g) || [];
  return new Set(t.filter((w) => !STOP.has(w)));
}

export function imagesIn(s: unknown): string[] {
  if (typeof s !== "string") return [];
  const out: string[] = [];
  for (const m of Array.from(s.matchAll(/<img[^>]+src=["']([^"']+)["']/gi))) out.push(m[1]);
  for (const m of Array.from(s.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g))) out.push(m[1]);
  return out.filter((u) => !u.startsWith("data:") || u.length < 400000);
}

export async function bankPictures(
  db: Db,
  orgId: string,
  boardIds: string[],
  doubtText: string,
): Promise<AiraPicture[]> {
  const mine = words(doubtText);
  if (mine.size < 4) return [];
  const filter: any = {
    "contentSrc.id": orgId,
    recordState: "ACTIVE",
    $or: [{ content: /<img|!\[/ }, { "solutionInfo.explanation": /<img|!\[/ }],
  };
  if (boardIds.length) filter.boardIds = { $in: boardIds };
  const docs = await db
    .collection("questions")
    .find(filter)
    .project({ content: 1, solutionInfo: 1 })
    .limit(800)
    .toArray();
  let best: any = null;
  let bestScore = 0;
  for (const q of docs as any[]) {
    const theirs = words(String(q.content || ""));
    if (theirs.size < 4) continue;
    let hit = 0;
    theirs.forEach((w) => { if (mine.has(w)) hit++; });
    // how much of the bank question the student's text covers
    const score = hit / Math.min(theirs.size, mine.size);
    if (score > bestScore) (bestScore = score), (best = q);
  }
  if (!best || bestScore < 0.6) return [];
  const pics: AiraPicture[] = [];
  const seen = new Set<string>();
  for (const u of imagesIn(best.content)) if (!seen.has(u)) (seen.add(u), pics.push({ url: u, from: "question" }));
  for (const u of imagesIn(best.solutionInfo?.explanation)) if (!seen.has(u)) (seen.add(u), pics.push({ url: u, from: "solution" }));
  return pics.slice(0, 6);
}
