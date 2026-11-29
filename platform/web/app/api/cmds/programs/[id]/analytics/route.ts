import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/mongo";
import { resolveOrgId } from "@/lib/org-scope";
import { ObjectId } from "mongodb";
import { memberInfo, pctOf, scoresByTest } from "@/lib/studentScores";
import { sectionInfo } from "@/lib/questionImport";
import { resolveChapterNames } from "@/lib/legacyBoard";
import { withSubjectNames } from "@/lib/sectionSubject";
import { marksMap, questionMarks } from "@/lib/testScore";

export const dynamic = "force-dynamic";

// Program-level Analytics — legacy's Institute.java:1070 testAnalytics(), the
// "select a program, see overall analytics" screen (tests-over-time graph +
// per-test topper). Legacy scopes this to the institute (orgId); this
// rebuild has no direct test<->program link, so the equivalent scope is
// "tests attempted by students enrolled in this program" — the same join
// key programMemberships already establishes everywhere else in this app.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const orgId = await resolveOrgId(req, req.nextUrl.searchParams.get("orgId"));
  const programId = params.id;

  try {
    const db = await getDb();

    // Center / section filter (legacy's Center-Level and Section-Level
    // analytics): the program's sections, each under its center.
    const sectionDocs: any[] = await db
      .collection("orgsections")
      .find({ orgId, recordState: "ACTIVE", programId })
      .project({ name: 1, centerId: 1 })
      .toArray();
    const centerIds = Array.from(new Set(sectionDocs.map((s) => s.centerId).filter((c) => c && ObjectId.isValid(c))));
    const centerDocs: any[] = centerIds.length
      ? await db.collection("orgcenters").find({ _id: { $in: centerIds.map((c) => new ObjectId(c)) } }).project({ name: 1 }).toArray()
      : [];
    const centerName = new Map(centerDocs.map((c) => [String(c._id), c.name || "Center"]));
    const filters = {
      centers: centerDocs.map((c) => ({ id: String(c._id), name: c.name || "Center" })),
      sections: sectionDocs.map((s) => ({
        id: String(s._id),
        name: s.name || "Section",
        centerId: s.centerId || null,
        centerName: s.centerId ? centerName.get(String(s.centerId)) || null : null,
      })),
    };
    const sectionLabel = new Map(
      filters.sections.map((s) => [s.id, s.centerName ? `${s.centerName} – ${s.name}` : s.name])
    );
    const wantSection = req.nextUrl.searchParams.get("sectionId");
    const wantCenter = req.nextUrl.searchParams.get("centerId");
    const allowedSections = wantSection
      ? new Set([wantSection])
      : wantCenter
      ? new Set(filters.sections.filter((s) => String(s.centerId) === wantCenter).map((s) => s.id))
      : null;

    const memberDocs: any[] = await db
      .collection("orgmembers")
      .find({ orgId, recordState: "ACTIVE", profile: "STUDENT", "programMemberships.programId": programId })
      .project({ _id: 1, programMemberships: 1 })
      .toArray();
    // Which of this program's sections each student is in.
    const sectionOf = new Map<string, string | null>();
    for (const m of memberDocs) {
      const pm = (m.programMemberships || []).find((x: any) => String(x.programId) === programId);
      sectionOf.set(String(m._id), pm?.sectionId ? String(pm.sectionId) : null);
    }
    const studentIds = memberDocs
      .map((m) => String(m._id))
      .filter((id) => !allowedSections || allowedSections.has(String(sectionOf.get(id))));

    if (studentIds.length === 0) {
      return NextResponse.json({ tests: [], students: [], studentCount: 0, filters, orgId });
    }

    // Tests this program's students attempted, scored for every institute
    // student (so the per-test rank is the institute rank, matching the Test
    // Analytics result sheet), then narrowed to this program's students.
    const testIds = (
      await db
        .collection("userentityattempts")
        .distinct("entity.id", { orgId, "entity.type": "TEST", finished: true, userId: { $in: studentIds } })
    ).map(String);
    if (testIds.length === 0) {
      return NextResponse.json({ tests: [], students: [], studentCount: studentIds.length, filters, orgId });
    }
    const enrolled = new Set(studentIds);
    const scored = (await scoresByTest(db, orgId, testIds))
      .map((t) => ({ ...t, rows: t.rows.filter((r) => enrolled.has(r.userId)) }))
      .filter((t) => t.rows.length > 0);
    const info = await memberInfo(db, orgId, studentIds);

    // Topics (chapters) per subject of each test, from its questions' tags.
    const testDocs: any[] = await Promise.all(
      (
        await db
          .collection("tests")
          .find({ _id: { $in: scored.map((t) => new ObjectId(t.testId)) } })
          .project({ metadata: 1, name: 1 })
          .toArray()
      ).map((t) => withSubjectNames(db, orgId, t as any))
    );
    const qIdsOf = (t: any) => (t.metadata || []).flatMap((m: any) => (Array.isArray(m?.qIds) ? m.qIds.map(String) : []));
    const allQ = Array.from(new Set(testDocs.flatMap(qIdsOf))).filter((id) => ObjectId.isValid(id as string)) as string[];
    const qBoard: any[] = allQ.length
      ? await db.collection("questions").find({ _id: { $in: allQ.map((id) => new ObjectId(id)) } }).project({ boardIds: 1 }).toArray()
      : [];
    const chapterOfQ = new Map(
      qBoard.map((q) => [String(q._id), Array.isArray(q.boardIds) && q.boardIds.length ? String(q.boardIds[q.boardIds.length - 1]) : ""])
    );
    const chapterNames = await resolveChapterNames(orgId, Array.from(new Set(Array.from(chapterOfQ.values()).filter(Boolean))));
    const subjectOf = (name: string) => sectionInfo(name)?.subject || name;
    const topicsByTest = new Map<string, { subject: string; topics: string[] }[]>();
    for (const t of testDocs) {
      const bySubject = new Map<string, Set<string>>();
      for (const m of t.metadata || []) {
        const subj = subjectOf(m?.name || "Section");
        const set = bySubject.get(subj) || new Set<string>();
        for (const q of m?.qIds || []) {
          const name = chapterNames[chapterOfQ.get(String(q)) || ""];
          if (name) set.add(name);
        }
        bySubject.set(subj, set);
      }
      topicsByTest.set(
        String(t._id),
        Array.from(bySubject.entries()).map(([subject, set]) => ({ subject, topics: Array.from(set) }))
      );
    }

    // Per topic (chapter) of each test: every student's % on that topic's
    // questions (best attempt), for the graph's topic filter.
    const bestAttemptIds = scored.flatMap((t) => t.rows.map((r) => r.attemptId));
    const qRows: any[] = bestAttemptIds.length
      ? await db
          .collection("userquestionattempts")
          .find({ attemptId: { $in: bestAttemptIds } })
          .project({ attemptId: 1, qId: 1, isCorrect: 1, isJudgeable: 1, answerGiven: 1 })
          .toArray()
      : [];
    const rowsOf = new Map<string, Map<string, any>>();
    for (const r of qRows) {
      const k = String(r.attemptId);
      if (!rowsOf.has(k)) rowsOf.set(k, new Map());
      if (!rowsOf.get(k)!.has(String(r.qId))) rowsOf.get(k)!.set(String(r.qId), r);
    }
    const testDocById = new Map(testDocs.map((d) => [String(d._id), d]));
    const topicStatsOf = (t: (typeof scored)[number]) => {
      const doc = testDocById.get(t.testId);
      if (!doc) return {};
      const mk = marksMap(doc);
      // topic -> its questions (and subject)
      const qs = new Map<string, { subject: string; qIds: string[] }>();
      for (const m of doc.metadata || []) {
        const subj = subjectOf(m?.name || "Section");
        for (const q of m?.qIds || []) {
          const name = chapterNames[chapterOfQ.get(String(q)) || ""];
          if (!name) continue;
          const e = qs.get(name) || { subject: subj, qIds: [] };
          e.qIds.push(String(q));
          qs.set(name, e);
        }
      }
      const out: Record<string, { subject: string; avg: number; high: number; avgScore: number; totalMarks: number }> = {};
      for (const [name, e] of Array.from(qs.entries())) {
        const max = e.qIds.reduce((s, q) => s + (Number(mk[q]?.positive) || 0), 0);
        if (!max) continue;
        const scores = t.rows.map((r) => e.qIds.reduce((s, q) => s + questionMarks(rowsOf.get(r.attemptId)?.get(q), mk[q]), 0));
        const pcts = scores.map((sc) => pctOf(sc, max));
        out[name] = {
          subject: e.subject,
          avg: Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10,
          high: Math.max(...pcts),
          avgScore: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10,
          totalMarks: max,
        };
      }
      return out;
    };

    const tests = scored.map((t) => {
      const avg = t.rows.reduce((s, r) => s + r.percent, 0) / t.rows.length;
      const top = t.rows[0];
      // Per subject: class average % and highest % on this test.
      const subjects: Record<string, { avg: number; high: number; avgScore: number; totalMarks: number }> = {};
      const names = Array.from(new Set(t.rows.flatMap((r) => r.summary.sections.map((x) => subjectOf(x.name)))));
      for (const name of names) {
        let total = 0;
        const scores = t.rows.map((r) => {
          let sc = 0, mk = 0;
          for (const x of r.summary.sections) if (subjectOf(x.name) === name) { sc += x.score; mk += x.totalMarks; }
          total = mk;
          return sc;
        });
        const pcts = scores.map((sc) => pctOf(sc, total));
        subjects[name] = {
          avg: Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10,
          high: Math.max(...pcts),
          avgScore: Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10,
          totalMarks: total,
        };
      }
      const groups = Array.from(
        new Set(t.rows.map((r) => sectionLabel.get(String(sectionOf.get(r.userId))) || "").filter(Boolean))
      );
      return {
        highPercent: top ? top.percent : 0,
        subjects,
        topics: topicsByTest.get(t.testId) || [],
        topicStats: topicStatsOf(t),
        avgScore: Math.round((t.rows.reduce((s, r) => s + r.score, 0) / t.rows.length) * 10) / 10,
        groups,
        id: t.testId,
        name: t.name,
        date: t.date,
        totalMarks: t.totalMarks,
        attempts: t.rows.reduce((s, r) => s + r.attempts, 0),
        students: t.rows.length,
        avgPercent: Math.round(avg * 10) / 10,
        topperName: top ? info.get(top.userId)?.name || "Student" : null,
        topperPercent: top ? top.percent : null,
      };
    });

    // Student-wise scores: every enrolled student, one cell per test
    // (null = did not take it), ranked by average % over the tests taken.
    const studentRows = studentIds
      .map((uid) => {
        const cells = scored.map((t) => {
          const r = t.rows.find((x) => x.userId === uid);
          return r ? { testId: t.testId, score: r.score, percent: r.percent, rank: r.rank, totalStudents: r.totalStudents } : null;
        });
        const taken = cells.filter((c): c is NonNullable<typeof c> => c !== null);
        return {
          userId: uid,
          name: info.get(uid)?.name || "Student",
          memberId: info.get(uid)?.memberId || "",
          scores: cells,
          testsTaken: taken.length,
          totalScore: Math.round(taken.reduce((s, c) => s + c.score, 0) * 100) / 100,
          avgPercent: taken.length ? Math.round((taken.reduce((s, c) => s + c.percent, 0) / taken.length) * 10) / 10 : null,
          rank: null as number | null,
        };
      })
      .sort((a, b) => (b.avgPercent ?? -1) - (a.avgPercent ?? -1) || a.name.localeCompare(b.name));
    let rank = 1;
    studentRows.forEach((s, i) => {
      if (s.avgPercent === null) return;
      if (i > 0 && s.avgPercent !== studentRows[i - 1].avgPercent) rank = i + 1;
      s.rank = rank;
    });

    return NextResponse.json({ tests, students: studentRows, studentCount: studentIds.length, filters, orgId });
  } catch (e: any) {
    return NextResponse.json({ tests: [], error: e?.message || "Failed to load program analytics" }, { status: 500 });
  }
}
