// Pre-deploy smoke checks — the minimum every change must not break. Runs
// against a local production build on a throwaway database seeded by
// seed.cjs; see run.sh. Exits non-zero if anything fails.
//
// Add a check here whenever a fix lands for something that broke live, so it
// stays fixed.
import crypto from "node:crypto";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import http from "node:http";

const BASE = process.env.SMOKE_BASE || "http://localhost:3457";
const SECRET = process.env.SESSION_SECRET;
const ids = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

// Same HMAC cookie format as lib/auth-session.ts.
const b64 = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const token = (p, secret = SECRET) => {
  const body = b64(JSON.stringify({ memberId: null, isSuperAdmin: false, exp: Date.now() + 3.6e6, ...p }));
  return `${body}.${b64(crypto.createHmac("sha256", secret).update(body).digest())}`;
};
const as = {
  master: token({ id: "u-master", orgId: ids.P, profile: "MANAGER", isSuperAdmin: true }),
  spectra: token({ id: "u-spectra", orgId: ids.S, profile: "MANAGER" }),
  fresh: token({ id: "u-fresh", orgId: ids.S2, profile: "MANAGER" }),
  st1: token({ id: ids.ST1, memberId: ids.ST1, orgId: ids.S, profile: "STUDENT" }),
  st2: token({ id: ids.ST2, memberId: ids.ST2, orgId: ids.S, profile: "STUDENT" }),
  st3: token({ id: ids.ST3, memberId: ids.ST3, orgId: ids.S, profile: "STUDENT" }),
  forged: token({ id: "x", orgId: ids.S, profile: "MANAGER" }, "wrong-secret"),
  none: null,
};

async function call(who, path, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (as[who]) headers.cookie = `uprep_auth=${as[who]}`;
  if (init.body && typeof init.body === "string") headers["content-type"] = "application/json";
  const r = await fetch(BASE + path, { redirect: "manual", ...init, headers });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  return { status: r.status, j, location: r.headers.get("location") || "" };
}
const json = (method, body) => ({ method, body: JSON.stringify(body) });
const upload = (who, name, folderId, kind = "book") => {
  const f = new FormData();
  f.set("kind", kind);
  f.set("name", name);
  if (folderId) f.set("folderId", folderId);
  f.set("file", new Blob(["%PDF-1.4 smoke"], { type: "application/pdf" }), "smoke.pdf");
  return call(who, "/api/cmds/upload", { method: "POST", body: f });
};
const titles = (rows) => (rows || []).map((r) => r.title || r.name).sort();
const has = (rows, name) => titles(rows).includes(name);
const adminList = async (who, qs) => (await call(who, `/api/cmds/content?${qs}`)).j?.resources || [];
const studentFolder = async (who, folderId) => (await call(who, `/api/learn/courses?folderId=${folderId}`)).j || {};
const rootSubjects = async (who) =>
  (await adminList(who, "type=FOLDER")).map((r) => `${r.title}${r.granted ? " [Shared]" : ""}${r.linked ? " [Linked]" : ""}`).sort();

// Minimal legacy org service (ORG_SERVICE_URL, see run.sh): Spectra's one
// program and one center, with NO program↔center link — the live NEET Online
// case. Anything else answers with an error, as an unreachable service would.
const orgStub = http.createServer((req, res) => {
  const action = (req.url || "").split("/").pop();
  const result = {
    getDepartments: { list: [] },
    getPrograms: { list: [{ id: ids.PROG, name: "Scholar Regular JEE XI" }, { id: ids.OTHER_PROG, name: "Unrelated Program" }] },
    getCenters: { list: [{ id: ids.CENTER, name: "Puducherry" }] },
    getProgramCenters: { list: [] },
    getSections: { list: [] },
  }[action];
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(result ? { result } : { errorCode: "SMOKE_STUB" }));
});
await new Promise((r) => orgStub.listen(3458, "127.0.0.1", r));

let pass = 0;
const failures = [];
function check(label, ok, detail = "") {
  if (ok) pass++;
  else failures.push(label);
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? `  — ${detail}` : ""}`);
}
async function group(name, fn) {
  console.log(`\n${name}`);
  try {
    await fn();
  } catch (e) {
    check(`${name}: crashed`, false, e?.stack || String(e));
  }
}

await group("1. Pages & access control", async () => {
  for (const p of ["/", "/login"]) check(`GET ${p} → 200`, (await call("none", p)).status === 200);
  const cmds = await call("none", "/cmds");
  check("signed-out /cmds → redirected to login", cmds.status === 307 && cmds.location.includes("/login"));
  check("signed-out CMDS API → 401", (await call("none", "/api/cmds/content")).status === 401);
  check("forged session cookie → 401", (await call("forged", "/api/cmds/content")).status === 401);
  check("student on CMDS API → 403", (await call("st1", "/api/cmds/content")).status === 403);
  check("student course list loads", (await call("st1", "/api/learn/courses")).status === 200);
  check("student library loads", (await call("st1", "/api/library")).status === 200);
});

await group("2. Institute Resources: folder + book lifecycle", async () => {
  check("admin resource list loads", (await call("spectra", "/api/cmds/content")).status === 200);
  const f = await call("spectra", "/api/cmds/content", json("POST", { kind: "folder", name: "Smoke Chapter", parentId: ids.SPHY }));
  check("create chapter folder", f.status === 200, JSON.stringify(f.j));
  const chap = f.j?.id;
  const up = await upload("spectra", "Smoke Book", chap);
  check("upload book into it", up.status === 200, JSON.stringify(up.j));
  const book = up.j?.id;
  check("admin sees the book in the folder", has(await adminList("spectra", `parentId=${chap}`), "Smoke Book"));
  check("enrolled student sees the book", has((await studentFolder("st1", chap)).items, "Smoke Book"));
  check("rename book", (await call("spectra", "/api/cmds/content", json("PATCH", { id: book, type: "BOOK", action: "rename", name: "Smoke Book v2" }))).status === 200);
  check("renamed title shows", has(await adminList("spectra", `parentId=${chap}`), "Smoke Book v2"));
  check("hide book", (await call("spectra", "/api/cmds/content", json("PATCH", { id: book, type: "BOOK", action: "visibility", hidden: true }))).status === 200);
  check("hidden book not shown to student", !has((await studentFolder("st1", chap)).items, "Smoke Book v2"));
  await call("spectra", "/api/cmds/content", json("PATCH", { id: book, type: "BOOK", action: "visibility", hidden: false }));
  check("unhidden book back for student", has((await studentFolder("st1", chap)).items, "Smoke Book v2"));
  check("delete book", (await call("spectra", `/api/cmds/content?id=${book}&type=BOOK`, { method: "DELETE" })).status === 200);
  check("deleted book gone for admin + student",
    !has(await adminList("spectra", `parentId=${chap}`), "Smoke Book v2") && !has((await studentFolder("st1", chap)).items, "Smoke Book v2"));
  check("student NOT in a section with this subject can't open it", (await call("st2", `/api/learn/courses?folderId=${chap}`)).status === 403);
  check("another org's admin can't edit this org's folder",
    (await call("fresh", "/api/cmds/content", json("PATCH", { id: chap, type: "FOLDER", action: "rename", name: "hijack" }))).status >= 400);
});

await group("3. Program page + section publishing", async () => {
  const pr = await call("spectra", `/api/cmds/programs/${ids.PROG}`);
  check("program page data loads", pr.status === 200 && pr.j?.program?.name === "Scholar Regular JEE XI");
  // The Content tab filters centers/sections client-side by programId — the
  // API must keep tagging each section with it (bug: "No sections" shown).
  const mine = (pr.j?.sections || []).filter((s) => s.programId === ids.PROG);
  check("program's sections carry programId + centerId", mine.length === 2 && mine.every((s) => s.centerId === ids.CENTER));
  check("section's subjects resolve to names", mine.every((s) => s.courses.every((c) => c.name !== "(unknown course)")));
  const up = await upload("spectra", "Section Sample Book", null);
  const bulk = (action) => call("spectra", "/api/cmds/content/bulk", json("POST", { items: [{ id: up.j?.id, type: "BOOK" }], action, sectionId: ids.SEC1 }));
  check("add loose book to Sec A", (await bulk("addToSection")).status === 200);
  check("Content tab lists it for Sec A", has(await adminList("spectra", `sectionId=${ids.SEC1}`), "Section Sample Book"));
  const inLib = async (who) => JSON.stringify((await call(who, "/api/library")).j).includes("Section Sample Book");
  check("hidden from Sec A student until Make Visible", !(await inLib("st1")));
  check("Make Visible", (await bulk("visible")).status === 200);
  check("Sec A student sees it", await inLib("st1"));
  check("Sec B student does not", !(await inLib("st2")));
  // What the Digital Library's "Shared with your class" strip lists — only
  // section/student grants, never content already inside a subject.
  const shared = async (who) => (await call(who, "/api/library?onlyLoose=1")).j?.items || [];
  check("'Shared with your class' lists it for Sec A", has(await shared("st1"), "Section Sample Book"));
  check("…not for Sec B", !has(await shared("st2"), "Section Sample Book"));
  check("…and no subject content in that list", !has(await shared("st1"), "Master Lecture 1"));
});

await group("3b. Add Student picker: program with no linked center", async () => {
  // Found live: NEET Online's Center dropdown was empty — its centers came
  // only from the org service's program↔center links, which it didn't have.
  const r = await call("spectra", "/api/cmds/tools/academic");
  check("academic structure loads", r.status === 200, JSON.stringify(r.j).slice(0, 200));
  const prog = r.j?.programs?.find((p) => p.id === ids.PROG);
  check("program's center comes from its sections", (prog?.centerIds || []).includes(ids.CENTER), JSON.stringify(prog));
  const secs = (r.j?.sections || []).filter((s) => s.programId === ids.PROG).map((s) => s.id).sort();
  check("…and its sections are listed under that center", JSON.stringify(secs) === JSON.stringify([ids.SEC1, ids.SEC2].sort()) &&
    r.j.sections.filter((s) => s.programId === ids.PROG).every((s) => s.centerId === ids.CENTER), JSON.stringify(r.j?.sections));
  check("every center is offered", (r.j?.centers || []).some((c) => c.id === ids.CENTER));
  // Live: JEE/NEET Online's "Section A" has no center, so no center's list had it.
  const online = (r.j?.sections || []).find((s) => s.name === "Online Sec A");
  check("section with no center is still listed (center left open)", online?.programId === ids.OTHER_PROG && online?.centerId == null, JSON.stringify(online));
});

await group("4. Shared subjects: Link Shared Subjects tool", async () => {
  check("before: duplicates + Shared copy (the bug)", (await rootSubjects("spectra")).filter((s) => /chemistry/i.test(s)).length === 5);
  check("tool refused for non-super-admin", (await call("spectra", "/api/cmds/tools/course-links")).status === 403);
  const plan = (await call("master", "/api/cmds/tools/course-links")).j?.plans?.find((p) => p.subscriberOrgId === ids.S);
  check("preview keeps the duplicate that has content", plan?.keeper?.id === ids.D2);
  check("preview merges the others — the own-content program's copy too",
    plan?.duplicates.map((d) => d.id).sort().join() === [ids.D1, ids.D3, ids.RCHEM].sort().join());
  check("preview changes nothing", (await rootSubjects("spectra")).filter((s) => /chemistry/i.test(s)).length === 5);
  check("apply", (await call("master", "/api/cmds/tools/course-links", { method: "POST" })).status === 200);
  check("after: exactly one Chemistry XI (the common subject), Linked",
    (await rootSubjects("spectra")).filter((s) => /chemistry/i.test(s)).join() === "Chemistry XI [Linked]");
  const rep = (await call("spectra", `/api/cmds/programs/${ids.REP}`)).j?.sections?.find((s) => s.id === ids.REP_SEC);
  check("own-content program's section now uses the common subject",
    rep?.courses.map((c) => c.id).join() === ids.D2, JSON.stringify(rep?.courses));
  // Own-content program: common subject, but only Spectra's own content in it.
  const chem3 = (await call("st3", "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2);
  check("own-content student: Chemistry XI shows only Spectra's chapter, no master videos/books",
    chem3?.chapterCount === 1 && chem3?.videoCount === 0 && chem3?.bookCount === 0 && chem3?.documentCount === 1, JSON.stringify(chem3));
  const in3 = await studentFolder("st3", ids.D2);
  check("own-content student: browsing lists only Spectra's chapter", (in3.subfolders || []).map((f) => f.name).join() === "Extra Practice");
  check("own-content student: master chapter blocked", (await call("st3", `/api/learn/courses?folderId=${ids.C1}`)).status === 403);
  check("normal-program student still gets master content",
    ((await call("st1", "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2)?.videoCount || 0) >= 1);
  const prev = (await call("spectra", "/api/learn/courses")).j || {};
  const pc = prev.courses?.find((c) => c.id === ids.D2);
  check("staff preview: own-content program flagged, its card gets own-only counts",
    prev.programGroups?.find((g) => g.id === ids.REP)?.ownContent === true && pc?.own?.videoCount === 0 && pc?.videoCount >= 1, JSON.stringify(pc));
  check("staff preview: opening from that card (own=1) hides master chapters",
    ((await call("spectra", `/api/learn/courses?folderId=${ids.D2}&own=1`)).j?.subfolders || []).map((f) => f.name).join() === "Extra Practice");
  const again = (await call("master", "/api/cmds/tools/course-links")).j?.plans || [];
  check("re-run preview: nothing left to do",
    again.every((p) => p.keeper?.alreadyLinked && !p.duplicates.length && Object.values(p.refs).every((n) => n === 0)));
});

await group("5. Linked subject: admin + student content", async () => {
  const inside = await adminList("spectra", `parentId=${ids.D2}`);
  check("admin: master chapter (read-only) + own chapter listed",
    titles(inside).join() === "1.Some Basic Concepts,Extra Practice" && inside.find((r) => r.title === "1.Some Basic Concepts")?.granted);
  const ch = await call("spectra", `/api/cmds/content?parentId=${ids.C1}`);
  check("admin: master chapter shows master's book + video", titles(ch.j?.resources).join() === "Master Lecture 1,Master NCERT Book");
  check("admin: breadcrumb goes back to own subject", ch.j?.folder?.parentId === ids.D2);
  check("book into own linked subject → OK", (await upload("spectra", "Spectra Subject Book", ids.D2)).status === 200);
  check("book into MASTER chapter → blocked", (await upload("spectra", "Sneaky Book", ids.C1)).status === 403);
  const loose = await upload("spectra", "Loose Book", null);
  check("move own book into MASTER chapter → blocked",
    (await call("spectra", "/api/cmds/content", json("PATCH", { id: loose.j?.id, type: "BOOK", action: "move", folderId: ids.C1 }))).status === 403);
  check("move own book into own chapter → OK",
    (await call("spectra", "/api/cmds/content", json("PATCH", { id: loose.j?.id, type: "BOOK", action: "move", folderId: ids.EXTRA }))).status === 200);
  for (const who of ["st1", "st2"]) {
    const chem = (await call(who, "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2);
    check(`${who}: Chemistry XI shows master + own content (not 0)`,
      chem?.chapterCount === 2 && chem?.bookCount === 3 && chem?.videoCount === 1, JSON.stringify(chem));
  }
  const subj = await studentFolder("st1", ids.D2);
  check("student: both chapters listed", (subj.subfolders || []).map((f) => f.name).sort().join() === "1.Some Basic Concepts,Extra Practice");
  check("student: subject-level book listed", has(subj.items, "Spectra Subject Book"));
  check("student: master chapter opens with master content", titles((await studentFolder("st1", ids.C1)).items).join() === "Master Lecture 1,Master NCERT Book");
  check("master adds a book", (await upload("master", "Master New Book", ids.C1)).status === 200);
  check("student sees master's new book immediately", has((await studentFolder("st1", ids.C1)).items, "Master New Book"));
});

await group("6. Tests", async () => {
  const pick = (await call("spectra", "/api/cmds/tests")).j?.questions || [];
  check("question picker: own + shared, not unrelated orgs",
    pick.map((q) => q.id).sort().join() === [ids.QM, ids.QS].sort().join(), pick.map((q) => q.text).join(" | "));
  const mk = (who, name, folderId, qIds) => call(who, "/api/cmds/tests", json("POST", { name, durationMin: 10, questionIds: qIds, folderId }));
  check("master creates test in its chapter", (await mk("master", "Master Chapter Test", ids.C1, [ids.QM])).status === 200);
  const mixed = await mk("spectra", "Spectra Mixed Test", ids.D2, [ids.QM, ids.QS]);
  check("institute creates test from shared + own questions", mixed.status === 200, JSON.stringify(mixed.j));
  check("test into MASTER chapter → blocked", (await mk("spectra", "Sneaky Test", ids.C1, [ids.QS])).status === 403);
  check("question from unrelated org → rejected", (await mk("spectra", "Foreign Test", ids.D2, [ids.QX])).status === 400);
  const chem = (await call("st1", "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2);
  check("student card counts both tests", chem?.testCount === 2, `testCount=${chem?.testCount}`);
  check("student sees master test in master chapter", has((await studentFolder("st1", ids.C1)).items, "Master Chapter Test"));
  // Legacy's Difficulty enum is EASY/MODERATE/TOUGH/UNKNOWN; anything else
  // crashes getTestQuestions (WT-17: Bulk Import saved "MEDIUM").
  for (const [given, want] of [["MEDIUM", "MODERATE"], ["HARD", "TOUGH"], ["weird", "UNKNOWN"]]) {
    const made = await call("spectra", "/api/cmds/questions", json("POST", {
      type: "SCQ", content: `Difficulty ${given}`, options: ["a", "b"], correct: [0], difficulty: given,
    }));
    const qid = made.j?.id || made.j?.question?.id;
    const got = qid ? (await call("spectra", `/api/cmds/questions/${qid}`)).j?.question?.difficulty : null;
    check(`question difficulty "${given}" saved as ${want}`, got === want, `status=${made.status} got=${got}`);
  }
});

await group("7. Sharing lifecycle", async () => {
  check("revoke share", (await call("master", "/api/cmds/tools/org-grants", json("POST", { subscriberOrgId: ids.S, courseIds: [] }))).status === 200);
  check("after revoke: master chapter blocked for student", (await call("st1", `/api/learn/courses?folderId=${ids.C1}`)).status === 403);
  const subj = await studentFolder("st1", ids.D2);
  check("after revoke: institute's own items remain",
    (subj.subfolders || []).map((f) => f.name).join() === "Extra Practice" && has(subj.items, "Spectra Subject Book"));
  await call("master", "/api/cmds/tools/org-grants", json("POST", { subscriberOrgId: ids.S, courseIds: [ids.M] }));
  check("re-share reuses the same folder (no new duplicate)",
    (await rootSubjects("spectra")).filter((s) => /chemistry/i.test(s)).join() === "Chemistry XI [Linked]");
  check("after re-share: master chapter visible again", (await call("st1", `/api/learn/courses?folderId=${ids.C1}`)).status === 200);
  await call("master", "/api/cmds/tools/org-grants", json("POST", { subscriberOrgId: ids.S2, courseIds: [ids.M, ids.PHY] }));
  check("share to institute with no folders → linked subjects created",
    (await rootSubjects("fresh")).join() === "Chemistry XI [Linked],Physics XI [Linked]");
});

await group("8. SD-card activation (seller verify)", async () => {
  const verify = (groupId, deviceId = "dev-1") =>
    call("none", "/api/seller/verify", json("POST", { code: "smoke1", email: "buyer@smoke.local", deviceId, userId: "u1", groupId }));
  const wrong = await verify(ids.G1);
  check("code for another group → refused, names its group",
    wrong.status === 409 && wrong.j?.error === "CODE_FOR_DIFFERENT_CARD" && wrong.j?.groupName === "JEE XI", JSON.stringify(wrong.j));
  const right = await verify(ids.G2, "dev-2");
  check("refused attempt didn't bind the code — right card on another device still activates",
    right.status === 200 && right.j?.groupId === ids.G2 && !!right.j?.encryptionKey, JSON.stringify(right.j));
  const legacy = await call("none", "/api/seller/verify", json("POST", { code: "smoke1", email: "buyer@smoke.local", deviceId: "dev-2", userId: "u1" }));
  check("older apps (no groupId) still verify", legacy.status === 200 && legacy.j?.groupId === ids.G2);
  // Reinstalled / replaced tablet: admin releases the code, the new device can activate.
  check("new tablet refused before release", (await verify(ids.G2, "dev-3")).j?.error === "ITEM_ALREADY_VERIFIED_WITH_DIFFERENT_DEVICE");
  const codeRow = (await call("master", "/api/cmds/tools/seller/access-codes")).j?.codes?.find((c) => c.code === "SMOKE1");
  check("another institute can't release it",
    (await call("spectra", "/api/cmds/tools/seller/access-codes", json("PATCH", { id: codeRow?.id, action: "releaseDevice" }))).status === 404);
  check("admin releases the device",
    (await call("master", "/api/cmds/tools/seller/access-codes", json("PATCH", { id: codeRow?.id, action: "releaseDevice" }))).status === 200);
  check("new tablet activates after release", (await verify(ids.G2, "dev-3")).status === 200);
  check("…and the old one is now refused", (await verify(ids.G2, "dev-2")).j?.error === "ITEM_ALREADY_VERIFIED_WITH_DIFFERENT_DEVICE");
});

await group("9. Tests add-on package", async () => {
  const start = await call("master", `/api/cmds/tools/seller/groups/${ids.G1}/package?mode=encrypted&part=tests`);
  check("tests add-on job starts", start.status === 200 && !!start.j?.jobId, JSON.stringify(start.j));
  let job = null;
  for (let i = 0; i < 30; i++) {
    job = (await call("master", `/api/cmds/tools/seller/groups/${ids.G1}/package/status?jobId=${start.j?.jobId}`)).j;
    if (job?.status === "done" || job?.status === "failed") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  check("job finishes", job?.status === "done", JSON.stringify(job));
  // The packager always writes under the app's own public/uploads/packages.
  const zipPath = `public/uploads/packages/${start.j?.jobId}.zip`;
  const listing = fs.existsSync(zipPath) ? execFileSync("unzip", ["-Z1", zipPath]).toString().trim().split("\n") : [];
  check("zip holds tests-manifest.json, not manifest.json", listing.includes("tests-manifest.json") && !listing.includes("manifest.json"), listing.join(","));
  const m = listing.includes("tests-manifest.json") ? JSON.parse(execFileSync("unzip", ["-p", zipPath, "tests-manifest.json"]).toString()) : null;
  const t = m?.items?.find((i) => i.id === ids.T1);
  check("only the test is in it (no videos), filed under its chapter", m?.items?.length === 1 && t?.folderId === ids.PCH, JSON.stringify(m?.items));
  check("unreachable question service → listed with a reason, not a broken package", t?.includedAsFile === false && /Couldn't package this test/.test(t?.reason || ""));
  check("chapter tree included for the test", (m?.folders || []).some((f) => f.id === ids.PCH));
  fs.rmSync(zipPath, { force: true });
});

await group("9b. E-books add-on package", async () => {
  // Found live: JEE Online's group (made from the program) had no e-books —
  // books filed into the program after the group was made never reached it.
  const up = await upload("master", "Smoke Late Book", ids.PCH);
  check("book filed into the program's chapter", up.status === 200, JSON.stringify(up.j));
  const start = await call("master", `/api/cmds/tools/seller/groups/${ids.G3}/package?mode=encrypted&part=books`);
  let job = null;
  for (let i = 0; i < 30 && start.j?.jobId; i++) {
    job = (await call("master", `/api/cmds/tools/seller/groups/${ids.G3}/package/status?jobId=${start.j.jobId}`)).j;
    if (job?.status === "done" || job?.status === "failed") break;
    await new Promise((r) => setTimeout(r, 500));
  }
  check("e-books add-on job finishes", job?.status === "done", JSON.stringify(job));
  const zipPath = `public/uploads/packages/${start.j?.jobId}.zip`;
  const listing = fs.existsSync(zipPath) ? execFileSync("unzip", ["-Z1", zipPath]).toString().trim().split("\n") : [];
  const m = listing.includes("books-manifest.json") ? JSON.parse(execFileSync("unzip", ["-p", zipPath, "books-manifest.json"]).toString()) : null;
  const b = m?.items?.find((i) => i.id === up.j?.id);
  check("only the new book is in it, encrypted, under its chapter",
    m?.items?.length === 1 && b?.includedAsFile === true && b?.folderId === ids.PCH && listing.includes(`content/${b?.encryptedFileName}`) && !listing.includes("manifest.json"),
    JSON.stringify({ listing, items: m?.items }));
  check("same group id as the card, so the app merges it", m?.groupId === ids.G3);
  const g = (await call("master", "/api/cmds/tools/seller/groups")).j?.groups?.find((x) => x.id === ids.G3);
  check("book added to the group for later full packages", g?.itemCount === 2, JSON.stringify(g));
  fs.rmSync(zipPath, { force: true });
});

await group("10. Institute subdomains", async () => {
  const ask = async (d) => (await call("none", `/api/tls/allowed?domain=${d}`)).status;
  check("certificate gate: app.edunora.ai allowed", (await ask("app.edunora.ai")) === 200);
  check("certificate gate: a real institute's subdomain allowed", (await ask("spectra.edunora.ai")) === 200);
  check("certificate gate: unknown institute refused", (await ask("nosuchinstitute.edunora.ai")) === 404);
  check("certificate gate: reserved name refused", (await ask("api.edunora.ai")) === 404);
  check("certificate gate: other domains / deeper names refused",
    (await ask("evil.com")) === 404 && (await ask("a.spectra.edunora.ai")) === 404);
  const r = await call("spectra", "/api/cmds/tools/organization/slug", json("POST", { slug: "app" }));
  check("reserved slug can't be taken", r.status === 400, JSON.stringify(r.j));
});

await group("11. Board-tagged content published to an own-content program", async () => {
  // Found live: a Spectra e-book tagged Chemistry XI › chapter and published
  // to Scholar Repeater JEE showed only under "Shared with your class".
  const items = [{ id: ids.TB1, type: "BOOK" }, { id: ids.TB2, type: "BOOK" }];
  const before = (await call("st3", "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2);
  check("not shown before Make Visible", !has((await studentFolder("st3", ids.D2)).items, "Tagged Subject Book") && before?.chapterCount === 1);
  check("Make Visible for the Repeater section",
    (await call("spectra", "/api/cmds/content/bulk", json("POST", { items, action: "visible", sectionId: ids.REP_SEC }))).status === 200);
  const chem = (await call("st3", "/api/learn/courses")).j?.courses?.find((c) => c.id === ids.D2);
  check("subject card counts both books + the tagged chapter",
    chem?.bookCount === before?.bookCount + 2 && chem?.chapterCount === 2 && chem?.videoCount === 0, JSON.stringify([before, chem]));
  const subj = await studentFolder("st3", ids.D2);
  check("subject lists the tagged chapter next to Spectra's own",
    (subj.subfolders || []).map((f) => f.name).sort().join() === "1.Some Basic Concepts,Extra Practice", JSON.stringify(subj.subfolders));
  check("subject-only tag sits at the subject", has(subj.items, "Tagged Subject Book") && !has(subj.items, "Tagged Chapter Book"));
  const chap = await studentFolder("st3", ids.C1);
  check("tagged chapter opens with ONLY Spectra's book (no master content)", titles(chap.items).join() === "Tagged Chapter Book", JSON.stringify(chap));
  check("…and its card count agrees", (subj.subfolders || []).find((f) => f.id === ids.C1)?.bookCount === 1);
  check("not duplicated in 'Shared with your class'",
    !has((await call("st3", "/api/library?onlyLoose=1")).j?.items, "Tagged Chapter Book"));
  check("other sections' students don't get it", !has((await studentFolder("st1", ids.D2)).items, "Tagged Subject Book"));
});

await group("12. Individual student scores in analytics", async () => {
  const sheet = (await call("spectra", `/api/cmds/tests/analytics?testId=${ids.AT}`)).j?.resultSheet || [];
  const s1 = sheet.find((r) => r.userId === ids.ST1);
  check("result sheet: every student, best attempt, staff ignored",
    sheet.length === 2 && s1?.score === 7 && s1?.rank === 1 && s1?.attempts === 2, JSON.stringify(sheet.map((r) => [r.name, r.score, r.rank])));

  const prog = (await call("spectra", `/api/cmds/programs/${ids.PROG}/analytics`)).j || {};
  const col = (prog.tests || []).findIndex((t) => t.id === ids.AT);
  const row = (uid) => (prog.students || []).find((x) => x.userId === uid);
  check("program analytics lists each student's score per test",
    col >= 0 && row(ids.ST1)?.scores?.[col]?.score === 7 && row(ids.ST2)?.scores?.[col]?.score === 3 &&
      row(ids.ST1)?.rank === 1 && row(ids.ST2)?.rank === 2,
    JSON.stringify(prog.students));

  const list = (await call("spectra", "/api/cmds/students/analytics")).j?.students || [];
  check("student analytics: list of students who took tests",
    list.length === 2 && list.find((x) => x.userId === ids.ST1)?.avgPercent === 58.3, JSON.stringify(list));

  const d = (await call("spectra", `/api/cmds/students/analytics?userId=${ids.ST1}`)).j || {};
  const t = d.tests?.find((x) => x.testId === ids.AT);
  const phy = t?.sections?.find((x) => x.name === "Physics");
  check("student analytics: score, rank, subject-wise vs class",
    t?.score === 7 && t?.rank === 1 && t?.totalStudents === 2 && t?.attempts === 2 && t?.correct === 2 && t?.wrong === 1 &&
      phy?.score === 3 && phy?.classAvg === 3.5 && d.subjects?.length === 2,
    JSON.stringify(t));

  const other = (await call("fresh", `/api/cmds/students/analytics?userId=${ids.ST1}`)).j || {};
  check("another institute sees nothing of this student", (other.tests || []).length === 0 && other.student?.name === "Student");
  check("students can't open staff analytics", (await call("st1", "/api/cmds/students/analytics")).status !== 200);
});

await group("14. Student-wise test report and My Analytics", async () => {
  // Fixture (seed.cjs AT): ST1 best = Physics 4-1 = 3, Chemistry 4 -> 7/12,
  // rank 1 of 2; ST2 = Physics 4, Chemistry -1 -> 3.
  const r = (await call("spectra", `/api/cmds/tests/${ids.AT}/report?userId=${ids.ST1}`)).j || {};
  const sec = (n) => r.sections?.find((s) => s.name === n);
  check("institute report: score, rank, subject ranks, best attempt",
    r.overall?.score === 7 && r.overall?.rank === 1 && r.overall?.totalStudents === 2 && r.overall?.attempts === 2 &&
      sec("Physics")?.score === 3 && sec("Physics")?.rank === 2 && sec("Chemistry")?.rank === 1 && r.overall?.topper?.score === 7,
    JSON.stringify({ overall: r.overall, sections: r.sections }));
  check("institute report: every question with verdict, marks and time",
    r.questions?.length === 3 && r.questions[0].verdict === "CORRECT" && r.questions[1].verdict === "INCORRECT" &&
      r.questions[1].marks === -1 && r.questions[1].chosen?.[0] === "0" && r.questions[0].timeSec === 30,
    JSON.stringify(r.questions));
  check("another institute can't open the report",
    (await call("fresh", `/api/cmds/tests/${ids.AT}/report?userId=${ids.ST1}`)).status === 404);
  check("students can't open the staff report", (await call("st1", `/api/cmds/tests/${ids.AT}/report?userId=${ids.ST2}`)).status !== 200);

  const mine = (await call("st1", `/api/tests/${ids.AT}/report`)).j || {};
  check("student sees their own report (same numbers)",
    mine.student?.userId === ids.ST1 && mine.overall?.score === 7 && mine.overall?.rank === 1);
  const theirs = (await call("st2", `/api/tests/${ids.AT}/report?userId=${ids.ST1}`)).j || {};
  check("a student can't read another student's report", theirs.student?.userId === ids.ST2 && theirs.overall?.score === 3);
  check("report needs a login", (await call("none", `/api/tests/${ids.AT}/report`)).status === 401);

  const a = (await call("st1", "/api/learn/analytics")).j || {};
  const res = a.results?.find((x) => x.entityId === ids.AT);
  const pt = a.trend?.find((x) => x.testId === ids.AT);
  check("My Analytics: % from section marks, rank, class average and highest",
    res?.percent === 58.3 && res?.totalMarks === 12 && res?.rank === 1 && pt?.avg === 41.7 && pt?.high === 58.3 &&
      pt?.subjects?.Physics?.pct === 37.5 && a.summary?.avgScore === 58.3,
    JSON.stringify({ res, pt, summary: a.summary }));
});

await group("13. Aira stays closed while a test is paused", async () => {
  // Found on review: pause, ask Aira, resume could be done by waiting a day,
  // by deleting the saved progress, or by sending "0 s left" then the real
  // time back — and a student could add time to their own clock.
  const P = `/api/tests/${ids.LT}/progress`;
  const locked = async () => (await call("st3", "/api/learn/exam-lock")).j?.locked === true;
  await call("st3", P, json("PUT", { answers: { q1: 1 }, remaining: 7200, currentQId: "q2" }));
  check("paused test closes Aira", (await locked()) && (await call("st3", "/api/learn/doubts")).status === 423);
  check("can't delete own progress mid-test", (await call("st3", P, { method: "DELETE" })).status === 409 && (await locked()));
  await call("st3", P, json("PUT", { answers: { q1: 1 }, remaining: 0 }));
  check("'0 s left' by hand doesn't open Aira", await locked());
  await call("st3", P, json("PUT", { answers: { q1: 1 }, remaining: 999999 }));
  // The server fixes the deadline when the exam starts (lib/examClock): what
  // the page reports is ignored, so neither "0 s" nor extra time sticks.
  const left = (await call("st3", P)).j?.progress?.remaining;
  check("…and the clock is the server's, whatever the page sends", left > 10700 && left <= 10800, String(left));
  await call("spectra", "/api/cmds/tests/attempts", json("POST", { action: "end", testId: ids.LT, userId: ids.ST3 }));
  await call("st3", P, json("PUT", { answers: {}, remaining: 999999 }));
  check("clock capped at the test's duration", (await call("st3", P)).j?.progress?.remaining === 10800);
  await call("spectra", "/api/cmds/tests/attempts", json("POST", { action: "end", testId: ids.LT, userId: ids.ST3 }));
  check("admin End reopens Aira", !(await locked()));
});

orgStub.close();
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("Failed:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
