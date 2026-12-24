// Parent report for one student — one test, or all their tests (progress
// report) — as PDF, Excel or Word, built in the browser from
// /api/cmds/tests/analytics/student. One report model, three renderers, so
// the three files always say the same thing. Libraries load on click.

import { loadLogo, save, makeWatermark, stampWatermark } from "@/lib/resultSheetExport";

export type ReportSubject = { name: string; score: number; totalMarks: number; correct: number; wrong: number; left: number; rank: number | null };
export type ReportTest = {
  testId: string;
  name: string;
  category: string;
  date: number;
  totalMarks: number;
  totalQuestions: number;
  score: number;
  percent: number;
  rank: number;
  outOf: number;
  classAvg: number;
  highest: number;
  timeSec: number;
  subjects: ReportSubject[];
  questions?: { label: string; verdict: string; timeSec: number }[];
};
export type ReportData = {
  student: { name: string; memberId: string; batch: string };
  org: { name: string; logoUrl: string; watermarkUrl?: string };
  tests: ReportTest[];
};

type Table = { title: string; head: string[]; rows: (string | number)[][] };
type Report = {
  orgName: string;
  logoUrl: string;
  watermarkUrl?: string;
  title: string;
  info: [string, string][];
  summary: [string, string][];
  tables: Table[];
  note: string;
  fileBase: string;
};

const fmtDate = (ms: number) =>
  ms ? new Date(ms).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const fmtTime = (sec: number) => {
  if (!sec) return "—";
  const h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
const VERDICT: Record<string, string> = { CORRECT: "Correct", INCORRECT: "Wrong", PARTIAL: "Partly correct", UNGRADED: "Not graded" };

function testReport(d: ReportData): Report {
  const t = d.tests[0];
  const answered = new Set((t.questions || []).map((q) => q.label));
  const qRows: (string | number)[][] = [];
  for (let i = 1; i <= t.totalQuestions; i++) {
    const q = (t.questions || []).find((x) => x.label === `Q${i}`);
    qRows.push([`Q${i}`, q ? VERDICT[q.verdict] || q.verdict : "Not answered", q && q.timeSec ? `${q.timeSec}s` : "—"]);
  }
  void answered;
  return {
    orgName: d.org.name,
    logoUrl: d.org.logoUrl,
    watermarkUrl: d.org.watermarkUrl,
    title: "Test Report",
    info: [
      ["Student", d.student.name],
      ["Roll No.", d.student.memberId],
      ["Batch", d.student.batch || "—"],
      ["Test", t.name],
      ["Date", fmtDate(t.date)],
    ],
    summary: [
      ["Score", `${t.score} / ${t.totalMarks}  (${t.percent}%)`],
      ["Rank", `${t.rank} of ${t.outOf} students`],
      ["Class average", `${t.classAvg} / ${t.totalMarks}`],
      ["Highest score", `${t.highest} / ${t.totalMarks}`],
      ["Time taken", fmtTime(t.timeSec)],
    ],
    tables: [
      {
        title: "Subject-wise performance",
        head: ["Subject", "Score", "Out of", "%", "Correct", "Wrong", "Not answered", "Subject rank"],
        rows: t.subjects.map((s) => [s.name, s.score, s.totalMarks, pct(s.score, s.totalMarks), s.correct, s.wrong, s.left, s.rank ?? "—"]),
      },
      { title: "Question-wise result", head: ["Question", "Result", "Time spent"], rows: qRows },
    ],
    note: "Rank is among the students of the institute who took this test.",
    fileBase: clean(`${d.student.name} - ${t.name} - Report`),
  };
}

function progressReport(d: ReportData): Report {
  const tests = d.tests;
  const avg = tests.length ? Math.round((tests.reduce((s, t) => s + t.percent, 0) / tests.length) * 10) / 10 : 0;
  const best = tests.reduce((b, t) => (t.percent > (b?.percent ?? -1) ? t : b), null as ReportTest | null);
  const last = tests[tests.length - 1];
  // trend: average of the latest 3 tests vs the 3 before them
  const lastN = tests.slice(-3),
    prevN = tests.slice(-6, -3);
  const mean = (a: ReportTest[]) => a.reduce((s, t) => s + t.percent, 0) / (a.length || 1);
  const trend = prevN.length
    ? mean(lastN) - mean(prevN) > 2
      ? "Improving"
      : mean(lastN) - mean(prevN) < -2
      ? "Needs attention (scores dropping)"
      : "Steady"
    : "—";
  const subj = new Map<string, { score: number; max: number; tests: number; c: number; w: number; l: number }>();
  for (const t of tests)
    for (const s of t.subjects) {
      const x = subj.get(s.name) || { score: 0, max: 0, tests: 0, c: 0, w: 0, l: 0 };
      x.score += s.score;
      x.max += s.totalMarks;
      x.tests++;
      x.c += s.correct;
      x.w += s.wrong;
      x.l += s.left;
      subj.set(s.name, x);
    }
  return {
    orgName: d.org.name,
    logoUrl: d.org.logoUrl,
    watermarkUrl: d.org.watermarkUrl,
    title: "Student Progress Report",
    info: [
      ["Student", d.student.name],
      ["Roll No.", d.student.memberId],
      ["Batch", d.student.batch || "—"],
      ["Period", tests.length ? `${fmtDate(tests[0].date)} – ${fmtDate(last.date)}` : "—"],
    ],
    summary: [
      ["Tests taken", String(tests.length)],
      ["Average score", `${avg}%`],
      ["Best test", best ? `${best.name} (${best.percent}%)` : "—"],
      ["Latest test", last ? `${last.name}: ${last.percent}%, rank ${last.rank} of ${last.outOf}` : "—"],
      ["Trend", trend],
    ],
    tables: [
      {
        title: "All tests",
        head: ["Date", "Test", "Type", "Score", "Out of", "%", "Rank", "Class avg", "Highest"],
        rows: tests.map((t) => [fmtDate(t.date), t.name, t.category || "—", t.score, t.totalMarks, t.percent, `${t.rank} / ${t.outOf}`, t.classAvg, t.highest]),
      },
      {
        title: "Subject-wise (all tests)",
        head: ["Subject", "Tests", "Average %", "Correct", "Wrong", "Not answered"],
        rows: Array.from(subj.entries()).map(([n, x]) => [n, x.tests, pct(x.score, x.max), x.c, x.w, x.l]),
      },
    ],
    note: "Ranks are among the students of the institute who took each test. Scores include negative marking.",
    fileBase: clean(`${d.student.name} - Progress Report`),
  };
}

export function buildReport(d: ReportData, scope: "test" | "all"): Report {
  return scope === "test" ? testReport(d) : progressReport(d);
}

// ---------- PDF ----------
async function toPdf(r: Report) {
  const { jsPDF } = await import("jspdf");
  const autoTable: any = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  let y = 40;
  const logo = await loadLogo(r.logoUrl);
  const wm = await makeWatermark(r.watermarkUrl, logo, r.orgName);
  stampWatermark(doc, wm, 130); // below the logo / title block
  if (logo) {
    const h = 44,
      w = Math.min(160, (logo.w / logo.h) * h);
    doc.addImage(logo.dataUrl, "PNG", (W - w) / 2, y, w, h);
    y += h + 10;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  if (r.orgName) {
    doc.text(r.orgName, W / 2, y, { align: "center" });
    y += 20;
  }
  doc.setFontSize(13);
  doc.setTextColor(192, 0, 0);
  doc.text(r.title, W / 2, y, { align: "center" });
  doc.setTextColor(0, 0, 0);
  y += 14;
  autoTable(doc, {
    willDrawPage: () => stampWatermark(doc, wm, 40),
    startY: y,
    body: r.info,
    theme: "plain",
    styles: { fontSize: 10, cellPadding: 3 },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 90 } },
    margin: { left: 40, right: 40 },
  });
  y = (doc as any).lastAutoTable.finalY + 8;
  autoTable(doc, {
    willDrawPage: () => stampWatermark(doc, wm, 40),
    startY: y,
    head: [["Summary", ""]],
    body: r.summary,
    theme: "grid",
    headStyles: { fillColor: [31, 78, 121] },
    styles: { fontSize: 10, cellPadding: 4, fillColor: false as any },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 140 } },
    margin: { left: 40, right: 40 },
  });
  for (const t of r.tables) {
    y = (doc as any).lastAutoTable.finalY + 18;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(t.title, 40, y);
    autoTable(doc, {
    willDrawPage: () => stampWatermark(doc, wm, 40),
      startY: y + 6,
      head: [t.head],
      body: t.rows,
      theme: "grid",
      headStyles: { fillColor: [31, 78, 121], fontSize: 9 },
      styles: { fontSize: 9, cellPadding: 3, fillColor: false as any },
      margin: { left: 40, right: 40 },
    });
  }
  y = (doc as any).lastAutoTable.finalY + 16;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8);
  doc.text(`${r.note}  Generated ${fmtDate(Date.now())}.`, 40, Math.min(y, doc.internal.pageSize.getHeight() - 30));
  save(doc.output("blob"), `${r.fileBase}.pdf`);
}

// ---------- Excel ----------
async function toExcel(r: Report) {
  const ExcelJS: any = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Report");
  const bold = { bold: true };
  const head = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E79" } };
  let row = 1;
  const logo = await loadLogo(r.logoUrl);
  if (logo) {
    const h = 60;
    ws.addImage(wb.addImage({ base64: logo.dataUrl, extension: "png" }), { tl: { col: 0, row: 0.1 }, ext: { width: Math.round((logo.w / logo.h) * h), height: h } });
    ws.getRow(1).height = 48;
    row = 3;
  }
  if (r.orgName) {
    ws.getCell(row, 1).value = r.orgName;
    ws.getCell(row, 1).font = { bold: true, size: 14 };
    row++;
  }
  ws.getCell(row, 1).value = r.title;
  ws.getCell(row, 1).font = { bold: true, size: 12, color: { argb: "FFC00000" } };
  row += 2;
  for (const [k, v] of r.info) {
    ws.getCell(row, 1).value = k;
    ws.getCell(row, 1).font = bold;
    ws.getCell(row, 2).value = v;
    row++;
  }
  row++;
  ws.getCell(row, 1).value = "Summary";
  ws.getCell(row, 1).font = { bold: true, size: 12 };
  row++;
  for (const [k, v] of r.summary) {
    ws.getCell(row, 1).value = k;
    ws.getCell(row, 1).font = bold;
    ws.getCell(row, 2).value = v;
    row++;
  }
  for (const t of r.tables) {
    row++;
    ws.getCell(row, 1).value = t.title;
    ws.getCell(row, 1).font = { bold: true, size: 12 };
    row++;
    t.head.forEach((h, i) => {
      const c = ws.getCell(row, i + 1);
      c.value = h;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = head;
    });
    row++;
    for (const rr of t.rows) {
      rr.forEach((v, i) => (ws.getCell(row, i + 1).value = v));
      row++;
    }
  }
  row++;
  ws.getCell(row, 1).value = r.note;
  ws.getCell(row, 1).font = { italic: true, size: 9 };
  ws.columns.forEach((col: any, i: number) => (col.width = i === 0 ? 22 : i === 1 ? 34 : 14));
  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${r.fileBase}.xlsx`);
}

// ---------- Word ----------
async function toWord(r: Report) {
  const d: any = await import("docx");
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, HeadingLevel, ImageRun, ShadingType } = d;
  const cell = (text: string, opts: { bold?: boolean; head?: boolean } = {}) =>
    new TableCell({
      children: [new Paragraph({ children: [new TextRun({ text, bold: opts.bold || opts.head, color: opts.head ? "FFFFFF" : undefined, size: 20 })] })],
      shading: opts.head ? { type: ShadingType.CLEAR, fill: "1F4E79", color: "auto" } : undefined,
    });
  const grid = (head: string[] | null, rows: (string | number)[][], firstBold = false) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        ...(head ? [new TableRow({ tableHeader: true, children: head.map((h) => cell(h, { head: true })) })] : []),
        ...rows.map((rr) => new TableRow({ children: rr.map((v, i) => cell(String(v), { bold: firstBold && i === 0 })) })),
      ],
    });
  const children: any[] = [];
  const logo = await loadLogo(r.logoUrl);
  if (logo) {
    const bytes = Uint8Array.from(atob(logo.dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
    const h = 50;
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: "png", data: bytes, transformation: { width: Math.round((logo.w / logo.h) * h), height: h } })] }));
  }
  if (r.orgName) children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: r.orgName, bold: true, size: 30 })] }));
  children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: r.title, bold: true, size: 26, color: "C00000" })] }));
  children.push(grid(null, r.info, true));
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 80 }, children: [new TextRun({ text: "Summary" })] }));
  children.push(grid(null, r.summary, true));
  for (const t of r.tables) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 80 }, children: [new TextRun({ text: t.title })] }));
    children.push(grid(t.head, t.rows));
  }
  children.push(new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: `${r.note} Generated ${fmtDate(Date.now())}.`, italics: true, size: 16 })] }));
  const docx = new Document({ sections: [{ children }] });
  save(await Packer.toBlob(docx), `${r.fileBase}.docx`);
}

export async function downloadParentReport(d: ReportData, scope: "test" | "all", kind: "pdf" | "excel" | "word") {
  if (!d.tests.length) throw new Error("This student hasn't finished any test yet.");
  const r = buildReport(d, scope);
  if (kind === "pdf") return toPdf(r);
  if (kind === "excel") return toExcel(r);
  return toWord(r);
}
