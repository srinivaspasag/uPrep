import type { Db } from "mongodb";
import { cached, CACHE_MS } from "@/lib/ttlCache";

// Students whose content visibility has an individual override ("publish to a
// student" / "hide from a student"). Everyone else sees exactly what their
// program and section allow, so their lists and counts can be shared (cached)
// instead of being worked out again for every student. Worked out once per
// CACHE_MS for an org.
export function overrideUsersFor(db: Db, orgId: string): Promise<Set<string>> {
  return cached(`override-users:${orgId}`, CACHE_MS, async () => {
    const out = new Set<string>();
    for (const c of ["videos", "documents", "books", "tests", "modules"])
      for (const f of ["visibleUserIds", "hiddenUserIds"]) {
        const rows: any[] = await db
          .collection(c)
          .find({ recordState: "ACTIVE", [f]: { $exists: true, $ne: [] } } as any)
          .project({ [f]: 1 })
          .toArray();
        for (const r of rows) for (const u of Array.isArray(r[f]) ? r[f] : []) out.add(String(u));
      }
    return out;
  });
}
