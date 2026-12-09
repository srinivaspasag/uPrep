// "Is this student already in the institute?" — one place, used by the Add
// Student form, Bulk Upload's review step and the server's duplicate guard.
//
// Strong match (almost certainly the same person): Institute ID, email or phone.
// Name match (same first + last name): very likely, but two different students
// can share a name, so the admin is asked.
export type Probe = { memberId?: string; email?: string; contactNumber?: string; firstName?: string; lastName?: string };
export type Found = { doc: any; by: "id" | "email" | "phone" | "name" };

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function findExistingStudent(db: any, orgId: string, p: Probe, withName = true): Promise<Found | null> {
  const col = db.collection("orgmembers");
  const idTry = (p.memberId || "").trim();
  const emailTry = (p.email || "").trim().toLowerCase();
  const phoneTry = (p.contactNumber || "").replace(/\D/g, "").slice(-10);
  const base = { orgId, profile: "STUDENT" };
  const sort = { sort: { recordState: 1, timeCreated: 1 } };
  if (idTry) {
    const d = await col.findOne({ ...base, memberId: idTry }, sort);
    if (d) return { doc: d, by: "id" };
  }
  if (emailTry) {
    const d = await col.findOne({ ...base, email: new RegExp("^" + esc(emailTry) + "$", "i") }, sort);
    if (d) return { doc: d, by: "email" };
  }
  if (phoneTry.length >= 8) {
    const d = await col.findOne({ ...base, contactNumber: new RegExp(esc(phoneTry) + "\\s*$") }, sort);
    if (d) return { doc: d, by: "phone" };
  }
  if (withName) {
    const fn = (p.firstName || "").trim();
    const ln = (p.lastName || "").trim();
    if (fn) {
      const d = await col.findOne(
        {
          ...base,
          recordState: { $ne: "DELETED" },
          firstName: new RegExp("^\\s*" + esc(fn) + "\\s*$", "i"),
          lastName: ln ? new RegExp("^\\s*" + esc(ln) + "\\s*$", "i") : { $in: [null, ""] },
        },
        sort
      );
      if (d) return { doc: d, by: "name" };
    }
  }
  return null;
}
