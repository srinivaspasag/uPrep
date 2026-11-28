// Seeds the throwaway smoke-test database (see smoke/run.sh) and prints the
// fixture ids as JSON. Never point this at a real database — it drops it first.
//
// Shape mirrors real usage, including the bug that motivated linked subjects:
//   Master Org  — "Chemistry XI" (chapter + book + video), "Physics XI"
//   Scholar Spectra — receives a grant for Master's Chemistry XI, but also has
//     3 duplicate "Chemistry XI" folders of its own (one holding a chapter with
//     a worksheet) and its own unshared "Physics XI".
//     Program "Scholar Regular JEE XI": Sec A -> [dup Chemistry XI, Physics XI],
//     Sec B -> [Master's Chemistry XI directly]. One student in each.
//     Program "Scholar Repeater JEE" (ownContent): has its own empty "Chemistry
//     XI" copy — merged into the one common subject like any duplicate, but
//     its student (ST3) must see only Spectra's own content in it, never the
//     master's.
//   Fresh Institute — no folders at all; gets grants during the run.
const { MongoClient, ObjectId } = require("mongodb");

const uri = process.env.MONGO_URI;
const dbName = process.env.MONGO_DB;
if (!uri || !dbName || !/127\.0\.0\.1|localhost/.test(uri)) {
  console.error("seed.cjs only runs against a local throwaway MONGO_URI");
  process.exit(1);
}

(async () => {
  const c = await MongoClient.connect(uri, { useUnifiedTopology: true });
  const db = c.db(dbName);
  await db.dropDatabase();
  const id = () => new ObjectId();
  const now = Date.now();
  const P = id(), S = id(), S2 = id();
  const owned = (org) => ({ contentSrc: { type: "ORGANIZATION", id: String(org) }, recordState: "ACTIVE", lastUpdated: now });
  const folder = (_id, name, org, parentId = null, extra = {}) =>
    ({ _id, name, type: "FOLDER", parentId, timeCreated: now, ...owned(org), ...extra });
  const item = (name, org, folderId, type) =>
    ({ _id: id(), name, type, folderId: String(folderId), timeCreated: now, ...owned(org) });

  const M = id(), C1 = id(), PHY = id(), D1 = id(), D2 = id(), D3 = id(), EXTRA = id(), SPHY = id(), RCHEM = id();
  await db.collection("organizations").insertMany([
    { _id: P, name: "Master Org" }, { _id: S, name: "Scholar Spectra", slug: "spectra", recordState: "ACTIVE" }, { _id: S2, name: "Fresh Institute" },
  ]);
  await db.collection("folders").insertMany([
    folder(M, "Chemistry XI", P), folder(C1, "1.Some Basic Concepts", P, String(M)), folder(PHY, "Physics XI", P),
    folder(D1, "Chemistry XI", S, null, { timeCreated: now - 3000 }),
    folder(D2, "Chemistry XI", S, null, { timeCreated: now - 2000 }),
    folder(D3, "chemistry  xi", S, null, { timeCreated: now - 1000 }),
    folder(EXTRA, "Extra Practice", S, String(D2)), folder(SPHY, "Physics XI", S),
    folder(RCHEM, "Chemistry XI", S, null, { timeCreated: now - 5000 }),
  ]);
  await db.collection("books").insertOne(item("Master NCERT Book", P, C1, "BOOK"));
  await db.collection("videos").insertOne(item("Master Lecture 1", P, C1, "VIDEO"));
  await db.collection("documents").insertOne(item("Spectra Worksheet", S, EXTRA, "DOCUMENT"));
  await db.collection("orgcoursegrants").insertOne({
    providerOrgId: String(P), subscriberOrgId: String(S), courseId: String(M), programNames: ["NEET Online"], recordState: "ACTIVE",
  });

  const CENTER = id(), PROG = id(), OTHER_PROG = id(), SEC1 = id(), SEC2 = id(), OTHER_SEC = id(), REP = id(), REP_SEC = id();
  await db.collection("orgcenters").insertOne({ _id: CENTER, orgId: String(S), name: "Puducherry", recordState: "ACTIVE" });
  await db.collection("orgprograms").insertMany([
    { _id: PROG, orgId: String(S), name: "Scholar Regular JEE XI", courseIds: [], recordState: "ACTIVE" },
    { _id: OTHER_PROG, orgId: String(S), name: "Unrelated Program", courseIds: [], recordState: "ACTIVE" },
    { _id: REP, orgId: String(S), name: "Scholar Repeater JEE", courseIds: [String(RCHEM)], ownContent: true, recordState: "ACTIVE" },
  ]);
  await db.collection("orgsections").insertMany([
    { _id: SEC1, orgId: String(S), programId: String(PROG), centerId: String(CENTER), name: "Sec A", courseIds: [String(D1), String(SPHY)], recordState: "ACTIVE" },
    { _id: SEC2, orgId: String(S), programId: String(PROG), centerId: String(CENTER), name: "Sec B", courseIds: [String(M)], recordState: "ACTIVE" },
    { _id: OTHER_SEC, orgId: String(S), programId: String(OTHER_PROG), centerId: String(CENTER), name: "Other Sec", courseIds: [], recordState: "ACTIVE" },
    // No center at all — like JEE/NEET Online's live "Section A".
    { _id: id(), orgId: String(S), programId: String(OTHER_PROG), name: "Online Sec A", courseIds: [], recordState: "ACTIVE" },
    { _id: REP_SEC, orgId: String(S), programId: String(REP), centerId: String(CENTER), name: "Rep Sec", courseIds: [String(RCHEM), String(M)], recordState: "ACTIVE" },
  ]);
  const ST1 = id(), ST2 = id(), ST3 = id();
  await db.collection("orgmembers").insertMany([
    { _id: ST1, orgId: String(S), profile: "STUDENT", recordState: "ACTIVE", programMemberships: [{ programId: String(PROG), centerId: String(CENTER), sectionId: String(SEC1) }] },
    { _id: ST2, orgId: String(S), profile: "STUDENT", recordState: "ACTIVE", programMemberships: [{ programId: String(PROG), centerId: String(CENTER), sectionId: String(SEC2) }] },
    { _id: ST3, orgId: String(S), profile: "STUDENT", recordState: "ACTIVE", programMemberships: [{ programId: String(REP), centerId: String(CENTER), sectionId: String(REP_SEC) }] },
  ]);

  const q = (org, text) => ({ _id: id(), content: text, type: "SCQ", options: ["a", "b"], hasAns: true, boardIds: [], ...owned(org) });
  const QM = q(P, "Master Q: mole concept"), QS = q(S, "Spectra Q: stoichiometry"), QX = q(id(), "Unrelated org Q");
  await db.collection("questions").insertMany([QM, QS, QX]);
  await db.collection("answers").insertMany([QM, QS, QX].map((x) => ({ qId: String(x._id) })));

  // Seller groups + an access code for the SD-card activation checks.
  // Own chapter (under master Physics XI) so these don't change any other check's counts.
  // Spectra's own e-books made for a subject but uploaded at the CMDS root
  // (shared chapters are read-only) and board-tagged — one with a chapter tag
  // whose name was already resolved, one subject-only. Assigned to the
  // Repeater section, not yet visible; checks.mjs group 11 publishes them.
  const TB1 = id(), TB2 = id();
  await db.collection("books").insertMany([
    { _id: TB1, name: "Tagged Chapter Book", type: "BOOK", folderId: null, subject: "Chemistry XI", boardIds: ["bn-sub", "bn-c1"],
      boardNames: { "bn-sub": "Chemistry XI", "bn-c1": "Some Basic Concepts of Chemistry" }, boardNamesKey: "bn-sub,bn-c1",
      sectionIds: [String(REP_SEC)], timeCreated: now, ...owned(S) },
    { _id: TB2, name: "Tagged Subject Book", type: "BOOK", folderId: null, subject: "Chemistry XI", boardIds: [],
      sectionIds: [String(REP_SEC)], timeCreated: now, ...owned(S) },
  ]);

  const G1 = id(), G2 = id(), T1 = id(), V1 = id(), PCH = id();
  await db.collection("folders").insertOne(folder(PCH, "1.Units and Measurement", P, String(PHY)));
  await db.collection("tests").insertOne({ _id: T1, name: "Smoke Chapter Test", folderId: String(PCH), ...owned(P) });
  await db.collection("videos").insertOne({ _id: V1, name: "Smoke Card Video", folderId: String(PCH), url: "/uploads/none.mp4", ...owned(P) });
  await db.collection("sellergroups").insertMany([
    { _id: G1, name: "JEE Online", orgId: String(P), encryptionKey: Buffer.alloc(32, 7).toString("base64"), contentIds: [String(T1), String(V1)] },
    { _id: G2, name: "JEE XI", orgId: String(P), encryptionKey: Buffer.alloc(32, 9).toString("base64") },
  ]);
  // A program-made group (snapshot of V1 only) whose program has a book filed
  // after the group was made — the e-books add-on (group 9) must pick it up.
  const JP = id(), G3 = id();
  await db.collection("orgprograms").insertOne({ _id: JP, orgId: String(P), name: "JEE Online", courseIds: [String(PHY)], recordState: "ACTIVE" });
  await db.collection("sellergroups").insertOne({ _id: G3, name: "JEE Online", orgId: String(P), programId: String(JP), programName: "JEE Online", contentIds: [String(V1)], courseGroups: [] });
  await db.collection("accesscodes").insertOne({
    _id: id(), orgId: String(P), code: "SMOKE1", groupId: String(G2), groupName: "JEE XI",
    buyerEmail: "buyer@smoke.local", deviceIds: [], timeCreated: now, lastUpdated: now,
  });

  // Test analytics fixture: a 2-subject Spectra test (+4/-1). ST1 scores 7 on
  // the first try and 0 on a retake (best 7); ST2 scores 3. A staff attempt
  // (non-member id) must be ignored. No contentSrc, so content lists ignore it.
  const AT = id(), AQ1 = String(id()), AQ2 = String(id()), AQ3 = String(id());
  const mk = { positive: 4, negative: 1 };
  await db.collection("tests").insertOne({ _id: AT, name: "Smoke Analytics Test", metadata: [
    { name: "Physics", qIds: [AQ1, AQ2], marks: { [AQ1]: mk, [AQ2]: mk } },
    { name: "Chemistry", qIds: [AQ3], marks: { [AQ3]: mk } },
  ] });
  const attempt = async (userId, t0, verdicts) => {
    const _id = id();
    await db.collection("userentityattempts").insertOne({ _id, orgId: String(S), userId, entity: { type: "TEST", id: String(AT) }, finished: true, timeCreated: t0, endTime: t0 + 600000 });
    await db.collection("userquestionattempts").insertMany(Object.entries(verdicts).map(([qId, v]) =>
      ({ attemptId: String(_id), qId, isJudgeable: true, isCorrect: v, answerGiven: ["a"], timeTaken: 30 })));
  };
  await attempt(String(ST1), now - 9e6, { [AQ1]: "CORRECT", [AQ2]: "INCORRECT", [AQ3]: "CORRECT" });
  await attempt(String(ST1), now - 5e6, { [AQ1]: "INCORRECT" });
  await attempt(String(ST2), now - 8e6, { [AQ1]: "CORRECT", [AQ3]: "INCORRECT" });
  await attempt("u-spectra", now - 7e6, { [AQ1]: "CORRECT", [AQ2]: "CORRECT", [AQ3]: "CORRECT" });

  // Exam-lock fixture: a 3-hour test ST3 has not taken yet.
  const LT = id();
  await db.collection("tests").insertOne({ _id: LT, name: "Smoke Lock Test", duration: 3 * 3600e3, metadata: [] });

  const out = { P, S, S2, M, C1, PHY, D1, D2, D3, EXTRA, SPHY, RCHEM, CENTER, PROG, OTHER_PROG, SEC1, SEC2, OTHER_SEC, REP, REP_SEC, ST1, ST2, ST3, QM: QM._id, QS: QS._id, QX: QX._id, G1, G2, T1, V1, PCH, TB1, TB2, JP, G3, AT, LT };
  console.log(JSON.stringify(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, String(v)]))));
  await c.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
