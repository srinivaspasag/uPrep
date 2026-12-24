// Downloadable result sheet (Excel + PDF) in the institute's printed format:
//
//   <logo>
//   BATCH: <program>
//   <test name>
//   S.NO | NAME | ROLL NO. | PHYSICS(180): Score Rank Correct Wrong Left | … | TOTAL(720) | Rank
//
// Built in the browser from the same result rows the Result Sheet tab shows,
// so the files always match the screen. The libraries are loaded only when a
// download is clicked.

export type SheetSubject = { name: string; totalMarks: number };
export type SheetRow = {
  name: string;
  memberId: string;
  score: number;
  rank: number;
  subjects: { name: string; score: number; rank: number | null; correct: number; wrong: number; left: number }[];
};
export type SheetInput = {
  testName: string;
  totalMarks: number;
  orgName: string;
  logoUrl: string;
  watermarkUrl?: string; // PDF only
  batch: string;
  subjects: SheetSubject[];
  rows: SheetRow[];
};

const SUB_COLS = ["Score", "Rank", "Correct", "Wrong", "Left"] as const;
const RED = "C00000";
const TOTAL_FILL = "FFF2CC";

function fileBase(testName: string): string {
  return `${testName.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Test"} - Result Sheet`;
}

export function save(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// Logo as a PNG data URL (any format the browser can show — jpeg, webp…).
export async function loadLogo(url: string): Promise<{ dataUrl: string; w: number; h: number } | null> {
  if (!url) return null;
  try {
    const blob = await (await fetch(url)).blob();
    const src = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = src;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d")!.drawImage(img, 0, 0);
    URL.revokeObjectURL(src);
    return { dataUrl: c.toDataURL("image/png"), w: img.naturalWidth, h: img.naturalHeight };
  } catch {
    return null;
  }
}

// Faint watermark picture: the institute logo (or its name when there's no
// logo) at 18% opacity, ~70% of the page width, centred. Drawn once per page,
// behind the table text.
export type Watermark = { dataUrl: string; w: number; h: number };
export async function makeWatermark(watermarkUrl: string | undefined, logo: { dataUrl: string; w: number; h: number } | null, orgName: string): Promise<Watermark | null> {
  // The institute's own watermark picture (e.g. the crest) if uploaded, else the logo.
  const pic = (watermarkUrl ? await loadLogo(watermarkUrl) : null) || logo;
  return new Promise((ok) => {
    const done = (img: HTMLImageElement | null) => {
      try {
        const c = document.createElement("canvas");
        const ctx = c.getContext("2d")!;
        ctx.globalAlpha = 0.18;
        if (img) {
          const W = 1400;
          const w = Math.round(W * 0.7);
          const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
          c.width = W;
          c.height = Math.max(h, 10);
          ctx.globalAlpha = 0.18;
          ctx.drawImage(img, (W - w) / 2, 0, w, h);
        } else if (orgName) {
          c.width = 1400;
          c.height = 260;
          ctx.globalAlpha = 0.18;
          ctx.fillStyle = "#555";
          ctx.font = "bold 150px Helvetica, Arial, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(orgName.toUpperCase().slice(0, 18), 700, 130);
        } else return ok(null);
        ok({ dataUrl: c.toDataURL("image/png"), w: c.width, h: c.height });
      } catch {
        ok(null);
      }
    };
    if (!pic) return done(null);
    const i = new Image();
    i.onload = () => done(i);
    i.onerror = () => done(null);
    i.src = pic.dataUrl;
  });
}

const stamped = new WeakMap<object, Set<number>>();
// Stamp the watermark on the doc's current page once (safe to call repeatedly).
export function stampWatermark(doc: any, wm: Watermark | null, topY = 0) {
  if (!wm) return;
  const pg = doc.internal.getCurrentPageInfo().pageNumber;
  const set = stamped.get(doc) || stamped.set(doc, new Set()).get(doc)!;
  if (set.has(pg)) return;
  set.add(pg);
  const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
  // As in the institute's sample: the crest sits in the middle of the page,
  // behind the table, about 60% of the page width (the picture holds the logo
  // at 70% of its own width), and never taller than the page.
  let w = (pw * 0.6) / 0.7;
  let h = (wm.h / wm.w) * w;
  if (h > ph * 0.9) {
    h = ph * 0.9;
    w = (wm.w / wm.h) * h;
  }
  const cy = Math.max(topY, 0) > 0 ? ph / 2 : ph / 2;
  doc.addImage(wm.dataUrl, "PNG", (pw - w) / 2, cy - h / 2, w, h);
}

// Logo banner as the first row of an Excel sheet (call right after creating the
// sheet, before adding other rows). Returns false when there is no logo.
// Where to put a picture of width `w` px so it sits in the middle of the sheet
// (as in the institute's sample): walks the column widths to a col + fraction.
function centredTl(ws: any, w: number, row: number) {
  const px = (c: any) => Math.round(((c && c.width) || 8.43) * 7 + 5);
  const cols: any[] = ws.columns || [];
  const total = cols.reduce((t, c) => t + px(c), 0);
  let x = Math.max(0, (total - w) / 2);
  let i = 0;
  while (i < cols.length - 1 && x >= px(cols[i])) {
    x -= px(cols[i]);
    i++;
  }
  return { col: i + (cols.length ? x / px(cols[i]) : 0), row };
}

export function excelBanner(wb: any, ws: any, logo: { dataUrl: string; w: number; h: number } | null): boolean {
  if (!logo) return false;
  ws.addRow([]);
  ws.getRow(1).height = 54;
  const h = 48;
  const w = Math.min(560, Math.round((logo.w / logo.h) * h));
  const id = (wb.__logoId ??= wb.addImage({ base64: logo.dataUrl, extension: "png" }));
  ws.addImage(id, { tl: centredTl(ws, w, 0.08), ext: { width: w, height: h } });
  return true;
}

function subjectHeader(s: SheetSubject): string {
  return s.totalMarks ? `${s.name.toUpperCase()}(${s.totalMarks})` : s.name.toUpperCase();
}

// Column layout, as in the institute's printed sheet. A "<SUBJECT>-NUMERICALS"
// section is shown next to its subject: the subject gets "Score including
// numeric" + Rank, then its own score / Correct / Wrong / LEFT, and the
// numericals get Score / Correct / Wrong / LEFT. Other subjects keep Score,
// Rank, Correct, Wrong, LEFT.
type Col = { label: string; kind: "rank" | "bold" | "total" | "plain"; get: (r: SheetRow, i: number) => string | number };
type Group = { title: string; cols: Col[] };
const NUM_RE = /^(.*?)[\s\-_:]*numeric(?:al)?s?$/i;
const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");

function layout(input: SheetInput): Group[] {
  const sub = (r: SheetRow, name: string) => r.subjects.find((x) => x.name === name);
  const comp = new Map<string, SheetSubject>(); // base name -> numericals section
  const isComp = new Set<string>();
  for (const s of input.subjects) {
    const m = s.name.match(NUM_RE);
    if (!m) continue;
    const base = input.subjects.find((x) => x !== s && norm(x.name) === norm(m[1]));
    if (base && !comp.has(base.name)) {
      comp.set(base.name, s);
      isComp.add(s.name);
    }
  }
  // standard competition ranking on "score including numeric"
  const rankBy = (vals: number[]) => vals.map((v) => vals.filter((x) => x > v).length + 1);
  const groups: Group[] = [];
  for (const s of input.subjects) {
    if (isComp.has(s.name)) continue;
    const n = comp.get(s.name);
    if (!n) {
      groups.push({
        title: subjectHeader(s),
        cols: [
          { label: "Score", kind: "bold", get: (r) => sub(r, s.name)?.score ?? 0 },
          { label: "Rank", kind: "rank", get: (r) => sub(r, s.name)?.rank ?? "" },
          { label: "Correct", kind: "plain", get: (r) => sub(r, s.name)?.correct ?? 0 },
          { label: "Wrong", kind: "plain", get: (r) => sub(r, s.name)?.wrong ?? 0 },
          { label: "LEFT", kind: "plain", get: (r) => sub(r, s.name)?.left ?? 0 },
        ],
      });
      continue;
    }
    const incl = input.rows.map((r) => (sub(r, s.name)?.score ?? 0) + (sub(r, n.name)?.score ?? 0));
    const ranks = rankBy(incl);
    groups.push({
      title: subjectHeader(s),
      cols: [
        { label: "Score including numeric", kind: "bold", get: (_r, i) => Math.round(incl[i] * 10) / 10 },
        { label: "Rank", kind: "rank", get: (_r, i) => ranks[i] },
        { label: "score", kind: "plain", get: (r) => sub(r, s.name)?.score ?? 0 },
        { label: "Correct", kind: "plain", get: (r) => sub(r, s.name)?.correct ?? 0 },
        { label: "Wrong", kind: "plain", get: (r) => sub(r, s.name)?.wrong ?? 0 },
        { label: "LEFT", kind: "plain", get: (r) => sub(r, s.name)?.left ?? 0 },
      ],
    });
    groups.push({
      title: subjectHeader(n),
      cols: [
        { label: "Score", kind: "plain", get: (r) => sub(r, n.name)?.score ?? 0 },
        { label: "Correct", kind: "plain", get: (r) => sub(r, n.name)?.correct ?? 0 },
        { label: "Wrong", kind: "plain", get: (r) => sub(r, n.name)?.wrong ?? 0 },
        { label: "LEFT", kind: "plain", get: (r) => sub(r, n.name)?.left ?? 0 },
      ],
    });
  }
  groups.push({
    title: input.totalMarks ? `Total(${input.totalMarks})` : "Total",
    cols: [
      { label: "Score", kind: "total", get: (r) => r.score },
      { label: "Rank", kind: "rank", get: (r) => r.rank },
    ],
  });
  return groups;
}

export async function downloadResultExcel(input: SheetInput) {
  const ExcelJS: any = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Result Sheet", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    views: [{ state: "frozen", ySplit: 5, xSplit: 3 }],
  });
  const groups = layout(input);
  const flat = groups.flatMap((g) => g.cols);
  const nCols = 3 + flat.length;
  const thin = { style: "thin", color: { argb: "FF000000" } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };

  ws.columns = [
    { width: 6 },
    { width: 30 },
    { width: 12 },
    ...flat.map((c) => ({ width: c.label.length > 8 ? 11 : 8 })),
  ];

  // Row 1: logo (or the institute name), rows 2-3: batch + test name.
  const logo = await loadLogo(input.logoUrl);
  ws.mergeCells(1, 1, 1, nCols);
  ws.getRow(1).height = 60;
  if (logo) {
    const id = wb.addImage({ base64: logo.dataUrl, extension: "png" });
    const h = 70;
    const w = Math.round((logo.w / logo.h) * h);
    // centred across the sheet, as in the institute's sample
    ws.addImage(id, { tl: centredTl(ws, w, 0.1), ext: { width: w, height: h } });
  } else {
    const c = ws.getCell(1, 1);
    c.value = input.orgName;
    c.font = { bold: true, size: 20, color: { argb: "FF" + RED } };
    c.alignment = { horizontal: "center", vertical: "middle" };
  }
  ws.mergeCells(2, 1, 2, nCols);
  const b = ws.getCell(2, 1);
  b.value = input.batch
    ? { richText: [{ text: "BATCH: ", font: { bold: true, size: 12, color: { argb: "FF" + RED } } }, { text: input.batch, font: { bold: true, size: 12, color: { argb: "FF1E3CA0" } } }] }
    : "";
  b.font = { bold: true, size: 12 };
  b.alignment = { horizontal: "center" };
  b.border = border;
  ws.mergeCells(3, 1, 3, nCols);
  const t = ws.getCell(3, 1);
  t.value = input.testName;
  t.font = { bold: true, size: 14, color: { argb: "FF" + RED } };
  t.alignment = { horizontal: "center" };
  t.border = border;

  // Rows 4-5: two-level header.
  const h1 = 4, h2 = 5;
  const head = (r: number, c: number, v: string, extra: any = {}) => {
    const cell = ws.getCell(r, c);
    cell.value = v;
    cell.font = { bold: true, ...(extra.font || {}) };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = border;
    if (extra.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + extra.fill } };
  };
  [["SL.NO", 1], ["NAME", 2], ["ROLL NO.", 3]].forEach(([v, c]) => {
    ws.mergeCells(h1, c as number, h2, c as number);
    head(h1, c as number, v as string);
  });
  let c0 = 4;
  const totalFirst = nCols - 1; // "Score" of the Total group
  groups.forEach((g) => {
    const isTotal = c0 === totalFirst;
    ws.mergeCells(h1, c0, h1, c0 + g.cols.length - 1);
    head(h1, c0, g.title, isTotal ? { fill: TOTAL_FILL, font: { size: 12, color: { argb: "FF" + RED } } } : { font: { size: 12 } });
    g.cols.forEach((c, k) => head(h2, c0 + k, c.label, c.kind === "rank" ? { font: { color: { argb: "FF" + RED } } } : {}));
    c0 += g.cols.length;
  });
  ws.getRow(h2).height = flat.some((c) => c.label.length > 8) ? 48 : 18; // room for "Score including numeric"

  input.rows.forEach((r, i) => {
    const row = ws.getRow(6 + i);
    row.values = [i + 1, r.name, r.memberId, ...flat.map((c) => c.get(r, i))];
    row.eachCell({ includeEmpty: true }, (cell: any, col: number) => {
      cell.border = border;
      cell.alignment = { horizontal: col === 2 ? "left" : "center", vertical: "middle" };
      const k = col >= 4 ? flat[col - 4]?.kind : col === 3 ? "bold" : "plain";
      if (k === "rank") cell.font = { bold: true, color: { argb: "FF" + RED } };
      else if (k === "total") {
        cell.font = { bold: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + TOTAL_FILL } };
      } else if (k === "bold") cell.font = { bold: true };
    });
  });

  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase(input.testName)}.xlsx`);
}

export async function downloadResultPdf(input: SheetInput) {
  const { jsPDF } = await import("jspdf");
  const autoTable: any = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 20;
  let y = 18;

  const logo = await loadLogo(input.logoUrl);
  const wm = await makeWatermark(input.watermarkUrl, logo, input.orgName);
  // Framed header block, like the institute's own sheet: logo band, batch row,
  // test-name row, all boxed to the table's width.
  const bw = pageW - 2 * margin;
  doc.setDrawColor(0);
  doc.setLineWidth(0.8);
  let bandH = 30;
  if (logo) {
    const h = 44;
    const w = Math.min(bw - 20, (logo.w / logo.h) * h);
    const hh = (w / logo.w) * logo.h;
    bandH = hh + 12;
    doc.rect(margin, y, bw, bandH);
    doc.addImage(logo.dataUrl, "PNG", (pageW - w) / 2, y + 6, w, hh);
  } else {
    doc.rect(margin, y, bw, bandH);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(192, 0, 0);
    doc.text(input.orgName || "", pageW / 2, y + 20, { align: "center" });
  }
  y += bandH;
  if (input.batch) {
    doc.rect(margin, y, bw, 17);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 60, 160);
    const lab = "BATCH: ";
    const tw = doc.getTextWidth(lab + input.batch);
    const x0 = (pageW - tw) / 2;
    doc.setTextColor(192, 0, 0);
    doc.text(lab, x0, y + 12);
    doc.setTextColor(30, 60, 160);
    doc.text(input.batch, x0 + doc.getTextWidth(lab), y + 12);
    y += 17;
  }
  doc.rect(margin, y, bw, 19);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text(input.testName, pageW / 2, y + 13, { align: "center" });
  y += 19;
  stampWatermark(doc, wm, y); // page 1: below the header block

  const groups = layout(input);
  const flat = groups.flatMap((g) => g.cols);
  const nSub = groups.length - 1;
  const span = 2;
  const head = [
    [
      { content: "SL.NO", rowSpan: span },
      { content: "NAME", rowSpan: span },
      { content: "ROLL NO.", rowSpan: span },
      ...groups.map((g) => ({ content: g.title, colSpan: g.cols.length })),
    ],
    flat.map((c) => c.label),
  ];
  const body = input.rows.map((r, i) => [i + 1, r.name, r.memberId, ...flat.map((c) => c.get(r, i))]);
  const kindOf = (c: number) => (c >= 3 ? flat[c - 3]?.kind : c === 2 ? "bold" : "plain");
  const totalCol = 3 + flat.length - 2;

  autoTable(doc, {
    startY: y,
    head,
    body,
    theme: "grid",
    margin: { left: margin, right: margin },
    willDrawPage: () => stampWatermark(doc, wm, 20),
    styles: { fontSize: flat.length > 22 ? 6 : 7.5, cellPadding: 2, halign: "center", valign: "middle", lineColor: 0, lineWidth: 0.5, textColor: 0, fillColor: false as any },
    headStyles: { fillColor: false as any, textColor: 0, fontStyle: "bold", lineColor: 0, lineWidth: 0.5 },
    columnStyles: { 1: { halign: "left", cellWidth: 110 }, 2: { cellWidth: 48 } },
    didParseCell: (d: any) => {
      const c = d.column.index;
      if (d.section === "head") {
        // group title over the Total columns, and red Rank labels in row 2
        if (d.row.index === 0 && c >= totalCol) {
          d.cell.styles.textColor = [192, 0, 0];
          d.cell.styles.fillColor = [255, 242, 204];
        }
        if (d.row.index === 1 && kindOf(c) === "rank") d.cell.styles.textColor = [192, 0, 0];
        return;
      }
      const k = kindOf(c);
      if (k === "rank") {
        d.cell.styles.textColor = [192, 0, 0];
        d.cell.styles.fontStyle = "bold";
      } else if (k === "total") {
        d.cell.styles.fillColor = [255, 242, 204];
        d.cell.styles.fontStyle = "bold";
      } else if (k === "bold") d.cell.styles.fontStyle = "bold";
    },
  });

  save(doc.output("blob"), `${fileBase(input.testName)}.pdf`);
}
