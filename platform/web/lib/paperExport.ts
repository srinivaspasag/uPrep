import type { Paper, PaperQuestion } from "@/lib/testPaper";
import { loadLogo, save, excelBanner } from "@/lib/resultSheetExport";

// Download a test as Word or Excel: question paper, answer key, solutions,
// or all three. (PDF is the printable page's Print → Save as PDF.)
// Questions are text with LaTeX ($…$) and pictures (![…](/uploads/…)).
// Word gets real, editable equations; Excel gets readable text and the
// pictures placed in their cells.

export type PaperMode = "question" | "key" | "solution" | "all";
export const MODE_LABEL: Record<PaperMode, string> = {
  question: "Question Paper",
  key: "Answer Key",
  solution: "Solutions",
  all: "Paper, Key and Solutions",
};
const LETTERS = "ABCDEFGH";

export const optionLabel = (i: number) => `(${i + 1})`;
export function answerLabel(q: PaperQuestion): string {
  if (!q.answer.length) return q.type === "SUBJECTIVE" ? "Manually graded" : "—";
  if (q.type === "NUMERIC" || !q.options.length) return q.answer.join(" or ");
  return q.answer
    .map((a) => {
      const n = Number(a);
      return Number.isInteger(n) && n >= 0 && n < 8 ? `${n + 1} (${LETTERS[n]})` : a;
    })
    .join(", ");
}
export function fileBase(p: Paper, mode: PaperMode) {
  return `${p.test.name} - ${MODE_LABEL[mode]}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
}

// ---- splitting content into text / math / pictures ----
type Seg = { kind: "text"; text: string } | { kind: "math"; tex: string; display: boolean } | { kind: "img"; url: string };
const IMG = /!\[[^\]\n]*\]\(([^)\s]*)\)/g;
const MATH = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^$\n]+?\$|\\\([\s\S]*?\\\))/g;
export function segments(src: string): Seg[] {
  const out: Seg[] = [];
  const text = String(src || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ");
  let last = 0;
  for (const m of Array.from(text.matchAll(IMG))) {
    pushMath(out, text.slice(last, m.index));
    if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(m[1])) out.push({ kind: "img", url: m[1] });
    last = (m.index || 0) + m[0].length;
  }
  pushMath(out, text.slice(last));
  return out;
}
function pushMath(out: Seg[], t: string) {
  for (const part of t.split(MATH)) {
    if (!part) continue;
    if (part.startsWith("$$") && part.endsWith("$$") && part.length >= 4) out.push({ kind: "math", tex: part.slice(2, -2), display: true });
    else if ((part.startsWith("\\[") || part.startsWith("\\(")) && part.length >= 4) out.push({ kind: "math", tex: part.slice(2, -2), display: part.startsWith("\\[") });
    else if (part.startsWith("$") && part.endsWith("$") && part.length >= 2) out.push({ kind: "math", tex: part.slice(1, -1), display: false });
    else out.push({ kind: "text", text: part });
  }
}

// ---- LaTeX → symbols ----
const SYM: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥",
  geq: "≥", neq: "≠", ne: "≠", approx: "≈", equiv: "≡", sim: "∼", simeq: "≃", propto: "∝", infty: "∞", to: "→", rightarrow: "→",
  leftarrow: "←", Rightarrow: "⇒", Leftarrow: "⇐", leftrightarrow: "↔", Leftrightarrow: "⇔", rightleftharpoons: "⇌",
  uparrow: "↑", downarrow: "↓", circ: "°", degree: "°", angle: "∠", perp: "⊥", parallel: "∥", int: "∫", oint: "∮", sum: "∑",
  prod: "∏", partial: "∂", nabla: "∇", in: "∈", notin: "∉", subset: "⊂", cup: "∪", cap: "∩", forall: "∀", exists: "∃",
  therefore: "∴", because: "∵", ldots: "…", cdots: "⋯", dots: "…", hbar: "ℏ", ell: "ℓ", prime: "′", lt: "<", gt: ">",
  langle: "⟨", rangle: "⟩", quad: " ", qquad: "  ", ",": " ", ";": " ", ":": " ", "!": "", " ": " ", "%": "%", "{": "{",
  "}": "}", "&": "&", "#": "#", _: "_", $: "$", "|": "‖", backslash: "\\", vert: "|", Vert: "‖", lbrace: "{", rbrace: "}",
  left: "", right: "", big: "", Big: "", bigg: "", Bigg: "", displaystyle: "", limits: "", nolimits: "",
};
const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "exp", "lim", "max", "min", "sinh", "cosh", "tanh", "det", "arcsin", "arccos", "arctan"]);
const ACCENT: Record<string, string> = { vec: "⃗", hat: "̂", bar: "̅", overline: "̅", dot: "̇", ddot: "̈", tilde: "̃", overrightarrow: "⃗" };
const TEXTY = new Set(["text", "mathrm", "mathbf", "textbf", "mathit", "operatorname", "mbox", "textrm", "mathsf", "boldsymbol", "mathcal", "mathbb"]);

type Tok = { t: "cmd"; v: string } | { t: "ch"; v: string };
function tokenize(tex: string): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < tex.length; i++) {
    const c = tex[i];
    if (c === "\\") {
      const m = tex.slice(i + 1).match(/^([A-Za-z]+|.)/);
      if (m) {
        out.push({ t: "cmd", v: m[1] });
        i += m[1].length;
        // a space after a word command is just a separator
        if (/^[A-Za-z]/.test(m[1])) while (tex[i + 1] === " ") i++;
      }
    } else out.push({ t: "ch", v: c });
  }
  return out;
}

// A tiny LaTeX tree: runs, fractions, roots, scripts.
type Node =
  | { k: "run"; s: string }
  | { k: "frac"; n: Node[]; d: Node[] }
  | { k: "sqrt"; x: Node[]; deg?: Node[] }
  | { k: "sup"; b: Node[]; s: Node[] }
  | { k: "sub"; b: Node[]; s: Node[] }
  | { k: "subsup"; b: Node[]; sub: Node[]; sup: Node[] };

function parseTex(tex: string): Node[] {
  const toks = tokenize(tex);
  let i = 0;
  const rawUntilClose = (): string => {
    // text inside \text{…}: take characters up to the matching }
    let depth = 0, s = "";
    if (toks[i]?.v !== "{") return toks[i] ? (i++, toks[i - 1].t === "cmd" ? SYM[toks[i - 1].v] ?? toks[i - 1].v : toks[i - 1].v) : "";
    i++;
    while (i < toks.length) {
      const k = toks[i++];
      if (k.t === "ch" && k.v === "{") depth++;
      else if (k.t === "ch" && k.v === "}") {
        if (depth-- === 0) break;
      }
      s += k.t === "cmd" ? SYM[k.v] ?? k.v : k.v;
    }
    return s;
  };
  const group = (): Node[] => {
    if (i >= toks.length) return [];
    if (toks[i].t === "ch" && toks[i].v === "{") {
      i++;
      return merge(seq(true));
    }
    return atom();
  };
  const atom = (): Node[] => {
    const k = toks[i++];
    if (!k) return [];
    if (k.t === "ch") return k.v === "}" ? [] : [{ k: "run", s: k.v === "~" ? " " : k.v }];
    const v = k.v;
    if (v === "frac" || v === "dfrac" || v === "tfrac") return [{ k: "frac", n: group(), d: group() }];
    if (v === "sqrt") {
      let deg: Node[] | undefined;
      if (toks[i]?.v === "[") {
        i++;
        const start = i;
        while (i < toks.length && toks[i].v !== "]") i++;
        deg = parseTex(toks.slice(start, i).map((t) => (t.t === "cmd" ? "\\" + t.v : t.v)).join(""));
        i++;
      }
      return [{ k: "sqrt", x: group(), deg }];
    }
    if (TEXTY.has(v)) return [{ k: "run", s: rawUntilClose() }];
    if (ACCENT[v]) {
      const inner = group();
      const s = inner.map(flat).join("");
      return [{ k: "run", s: s + ACCENT[v] }];
    }
    if (FUNCS.has(v)) return [{ k: "run", s: v }];
    if (v in SYM) return SYM[v] ? [{ k: "run", s: SYM[v] }] : [];
    return [{ k: "run", s: v }];
  };
  const seq = (untilClose: boolean): Node[] => {
    const out: Node[] = [];
    while (i < toks.length) {
      const k = toks[i];
      if (k.t === "ch" && k.v === "}") {
        i++;
        if (untilClose) return out;
        continue;
      }
      if (k.t === "ch" && (k.v === "^" || k.v === "_")) {
        i++;
        const base = out.length ? [out.pop()!] : [{ k: "run", s: "" } as Node];
        const first = group();
        let sub: Node[] | null = k.v === "_" ? first : null;
        let sup: Node[] | null = k.v === "^" ? first : null;
        const nx = toks[i];
        if (nx && nx.t === "ch" && (nx.v === "^" || nx.v === "_") && nx.v !== k.v) {
          i++;
          if (nx.v === "^") sup = group();
          else sub = group();
        }
        // ^\circ → degree sign
        if (sup && !sub && sup.length === 1 && sup[0].k === "run" && sup[0].s === "°") out.push(...base, { k: "run", s: "°" });
        else if (sub && sup) out.push({ k: "subsup", b: base, sub, sup });
        else if (sup) out.push({ k: "sup", b: base, s: sup });
        else out.push({ k: "sub", b: base, s: sub! });
        continue;
      }
      out.push(...atom());
    }
    return out;
  };
  return merge(seq(false));
}
function merge(ns: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of ns) {
    const last = out[out.length - 1];
    if (n.k === "run" && last?.k === "run") last.s += n.s;
    else out.push(n);
  }
  return out.map((n) => (n.k === "run" ? { ...n, s: n.s.replace(/\s+/g, " ") } : n));
}

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", o: "ₒ", x: "ₓ", h: "ₕ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", p: "ₚ", s: "ₛ", t: "ₜ", i: "ᵢ", r: "ᵣ", u: "ᵤ", v: "ᵥ" };
const wrap = (s: string) => (s.length > 1 && !/^[\w.]+$/.test(s) ? `(${s})` : s);
function flat(n: Node): string {
  switch (n.k) {
    case "run":
      return n.s;
    case "frac":
      return `${wrap(n.n.map(flat).join(""))}/${wrap(n.d.map(flat).join(""))}`;
    case "sqrt":
      return `${n.deg ? n.deg.map(flat).join("") : ""}√${((x) => (x.length > 1 ? `(${x})` : x))(n.x.map(flat).join(""))}`;
    case "sup": {
      const s = n.s.map(flat).join("");
      return n.b.map(flat).join("") + (Array.from(s).every((c) => SUP[c]) ? Array.from(s).map((c) => SUP[c]).join("") : `^${wrap(s)}`);
    }
    case "sub": {
      const s = n.s.map(flat).join("");
      return n.b.map(flat).join("") + (Array.from(s).every((c) => SUB[c]) ? Array.from(s).map((c) => SUB[c]).join("") : `_${wrap(s)}`);
    }
    case "subsup":
      return flat({ k: "sup", b: [{ k: "sub", b: n.b, s: n.sub }], s: n.sup });
  }
}
// LaTeX → readable text (Excel)
export function latexToPlain(tex: string): string {
  try {
    return parseTex(tex).map(flat).join("").trim();
  } catch {
    return tex;
  }
}
export function plainText(src: string): string {
  return segments(src)
    .map((s) => (s.kind === "text" ? s.text : s.kind === "math" ? latexToPlain(s.tex) : "[picture]"))
    .join("")
    .replace(/[ \t]+/g, " ")
    .trim();
}

// ---- pictures ----
const picCache = new Map<string, Promise<{ bytes: Uint8Array; b64: string; w: number; h: number } | null>>();
function picture(url: string) {
  if (!picCache.has(url))
    picCache.set(
      url,
      loadLogo(url).then((p) => {
        if (!p) return null;
        const b64 = p.dataUrl.split(",")[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { bytes, b64, w: p.w, h: p.h };
      })
    );
  return picCache.get(url)!;
}
async function preload(p: Paper) {
  const urls = new Set<string>();
  for (const s of p.sections)
    for (const q of s.questions)
      for (const t of [q.paragraph, q.content, q.solution, ...q.options]) for (const g of segments(t)) if (g.kind === "img") urls.add(g.url);
  // a few at a time
  const list = Array.from(urls);
  for (let i = 0; i < list.length; i += 8) await Promise.all(list.slice(i, i + 8).map(picture));
}

// ---- Word ----
export async function downloadWord(p: Paper, mode: PaperMode) {
  const d: any = await import("docx");
  const { Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, AlignmentType, HeadingLevel, PageBreak } = d;
  const { Math: OMath, MathRun, MathFraction, MathRadical, MathSuperScript, MathSubScript, MathSubSuperScript } = d;
  await preload(p);

  const mathOf = (ns: Node[]): any[] =>
    ns.map((n) => {
      switch (n.k) {
        case "run":
          return new MathRun(n.s);
        case "frac":
          return new MathFraction({ numerator: mathOf(n.n), denominator: mathOf(n.d) });
        case "sqrt":
          return new MathRadical({ children: mathOf(n.x), ...(n.deg ? { degree: mathOf(n.deg) } : {}) });
        case "sup":
          return new MathSuperScript({ children: mathOf(n.b), superScript: mathOf(n.s) });
        case "sub":
          return new MathSubScript({ children: mathOf(n.b), subScript: mathOf(n.s) });
        case "subsup":
          return new MathSubSuperScript({ children: mathOf(n.b), subScript: mathOf(n.sub), superScript: mathOf(n.sup) });
      }
    });
  const MAXW = 600; // px across the page
  const img = async (url: string, scale = 0.64) => {
    const pic = await picture(url);
    if (!pic) return new TextRun({ text: "[picture]", italics: true });
    const f = Math.min(scale, MAXW / pic.w);
    return new ImageRun({ type: "png", data: pic.bytes, transformation: { width: Math.round(pic.w * f), height: Math.round(pic.h * f) } });
  };
  // inline children for one piece of content (text, equations, pictures)
  const runs = async (src: string, opts: { bold?: boolean } = {}) => {
    const out: any[] = [];
    for (const s of segments(src)) {
      if (s.kind === "text") {
        s.text.split("\n").forEach((line, i) => out.push(new TextRun({ text: line, bold: opts.bold, ...(i ? { break: 1 } : {}) })));
      } else if (s.kind === "math") {
        try {
          out.push(new OMath({ children: mathOf(parseTex(s.tex)) }));
        } catch {
          out.push(new TextRun({ text: latexToPlain(s.tex) }));
        }
      } else out.push(await img(s.url));
    }
    return out;
  };
  const P = (children: any[], extra: any = {}) => new Paragraph({ children, spacing: { after: 80 }, ...extra });

  const body: any[] = [];
  body.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: p.org.name || "", bold: true, size: 28 })] }));
  body.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: p.test.name, bold: true, size: 26 })] }));
  body.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: [MODE_LABEL[mode], p.test.durationMin ? `Time: ${p.test.durationMin} min` : "", `Questions: ${p.test.totalQuestions}`, `Total marks: ${p.test.totalMarks}`].filter(Boolean).join("   ·   "),
          size: 20,
          color: "555555",
        }),
      ],
    })
  );

  const questionBlock = async (q: PaperQuestion, withAnswer: boolean, withSolution: boolean) => {
    if (q.paragraph) body.push(P(await runs(q.paragraph), { indent: { left: 360 } }));
    // a question that starts with a picture: number on its own line above it
    if (segments(q.content)[0]?.kind === "img") {
      body.push(P([new TextRun({ text: `${q.n}.`, bold: true })], { keepNext: true }));
      body.push(P(await runs(q.content), { keepNext: true, indent: { left: 360 } }));
    } else body.push(P([new TextRun({ text: `${q.n}. `, bold: true }), ...(await runs(q.content))], { keepNext: true }));
    for (let i = 0; i < q.options.length; i++) body.push(P([new TextRun({ text: `${optionLabel(i)} ` }), ...(await runs(q.options[i]))], { indent: { left: 360 } }));
    if (withAnswer) body.push(P([new TextRun({ text: "Answer: ", bold: true, color: "047857" }), new TextRun({ text: answerLabel(q), bold: true, color: "047857" })], { indent: { left: 360 } }));
    if (withSolution && q.solution) body.push(P([new TextRun({ text: "Solution: ", bold: true }), ...(await runs(q.solution))], { indent: { left: 360 } }));
    body.push(P([]));
  };
  const paperPart = async (withAnswer: boolean, withSolution: boolean, title?: string) => {
    if (title) body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, children: [new TextRun({ text: title })] }));
    for (const s of p.sections) {
      body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 120 }, children: [new TextRun({ text: s.name.toUpperCase() })] }));
      for (const q of s.questions) await questionBlock(q, withAnswer, withSolution);
    }
  };
  const keyPart = (title?: string) => {
    if (title) body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, children: [new TextRun({ text: title })] }));
    const PER = 5;
    const cell = (text: string, bold = false, shade = false) =>
      new TableCell({
        width: { size: 1000, type: WidthType.DXA },
        shading: shade ? { fill: "F1F5F9" } : undefined,
        children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text, bold, size: 20 })] })],
      });
    for (const s of p.sections) {
      body.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 120 }, children: [new TextRun({ text: s.name.toUpperCase() })] }));
      const rows: any[] = [];
      for (let i = 0; i < s.questions.length; i += PER) {
        const chunk = s.questions.slice(i, i + PER);
        const cells: any[] = [];
        for (let j = 0; j < PER; j++) {
          const q = chunk[j];
          cells.push(cell(q ? `Q${q.n}` : "", true, true), cell(q ? answerLabel(q) : ""));
        }
        rows.push(new TableRow({ children: cells }));
      }
      body.push(new Table({ width: { size: 10000, type: WidthType.DXA }, columnWidths: Array(PER * 2).fill(1000), rows }));
    }
  };

  if (mode === "question") await paperPart(false, false);
  else if (mode === "key") keyPart();
  else if (mode === "solution") await paperPart(true, true);
  else {
    await paperPart(false, false, "Question Paper");
    body.push(new Paragraph({ children: [new PageBreak()] }));
    keyPart("Answer Key");
    body.push(new Paragraph({ children: [new PageBreak()] }));
    await paperPart(true, true, "Solutions");
  }

  const doc = new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 900, right: 900 } } }, children: body }],
  });
  save(await Packer.toBlob(doc), fileBase(p, mode) + ".docx");
}

// ---- Excel ----
export async function downloadExcel(p: Paper, mode: PaperMode) {
  const ExcelJS: any = (await import("exceljs")).default;
  await preload(p);
  const wb = new ExcelJS.Workbook();
  const all = p.sections.flatMap((s) => s.questions.map((q) => ({ s: s.name, q })));
  const logo = await loadLogo(p.org.logoUrl);
  let OFF = 0; // rows taken by the logo banner above the header row
  const head = (ws: any, cols: { header: string; width: number }[]) => {
    ws.columns = cols.map((c) => ({ width: c.width }));
    OFF = excelBanner(wb, ws, logo) ? 1 : 0;
    ws.addRow(cols.map((c) => c.header));
    const r = ws.getRow(1 + OFF);
    r.font = { bold: true, color: { argb: "FFFFFFFF" } };
    r.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    r.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    ws.views = [{ state: "frozen", ySplit: 1 + OFF }];
  };

  // Answer Key — always
  const key = wb.addWorksheet("Answer Key");
  head(key, [
    { header: "Q.No", width: 7 },
    { header: "Section", width: 16 },
    { header: "Type", width: 10 },
    { header: "Answer", width: 14 },
    { header: "Marks (+)", width: 10 },
    { header: "Marks (−)", width: 10 },
  ]);
  for (const { s, q } of all) key.addRow([q.n, s, q.type === "NUMERIC" ? "Numerical" : q.type === "MCQ" ? "Multi-correct" : q.type === "SCQ" ? "Single" : q.type, answerLabel(q), q.positive, q.negative]);
  key.eachRow((r: any, i: number) => i > 1 + OFF && (r.alignment = { horizontal: "center" }));

  if (mode !== "key") {
    const withAns = mode !== "question";
    const withSol = mode === "solution" || mode === "all";
    const ws = wb.addWorksheet(mode === "question" ? "Questions" : "Questions & Solutions");
    const cols = [
      { header: "Q.No", width: 7, get: (q: PaperQuestion) => String(q.n) }, // written as text; fine for display
      { header: "Section", width: 14, get: () => "" },
      { header: "Question", width: 70, get: (q: PaperQuestion) => [q.paragraph, q.content].filter(Boolean).join("\n") },
      ...[0, 1, 2, 3].map((i) => ({ header: `Option ${i + 1}`, width: 28, get: (q: PaperQuestion) => q.options[i] || "" })),
      ...(withAns ? [{ header: "Answer", width: 12, get: (q: PaperQuestion) => answerLabel(q) }] : []),
      ...(withSol ? [{ header: "Solution", width: 70, get: (q: PaperQuestion) => q.solution }] : []),
    ];
    head(ws, cols);
    const PX = 7; // px per column-width unit (approx.)
    let rowNo = 1 + OFF;
    for (const { s, q } of all) {
      rowNo++;
      const row = ws.getRow(rowNo);
      // first: text and picture sizes per cell → the row height; then place
      // the pictures (stacked, scaled to the column width)
      let rowH = 20; // px
      const place: { c: number; y: number; w: number; h: number; b64: string }[] = [];
      for (let c = 0; c < cols.length; c++) {
        const src = c === 1 ? s : cols[c].get(q);
        const segs: Seg[] = c >= 2 && cols[c].header !== "Answer" ? segments(src) : [{ kind: "text", text: src }];
        const text = segs.map((g) => (g.kind === "text" ? g.text : g.kind === "math" ? latexToPlain(g.tex) : "")).join("").replace(/[ \t]+/g, " ").trim();
        const cell = row.getCell(c + 1);
        cell.value = text || null;
        cell.alignment = { vertical: "top", wrapText: true, horizontal: c < 2 ? "center" : "left" };
        const colPx = cols[c].width * PX - 8;
        let y = text ? Math.min(200, Math.ceil(text.length / (cols[c].width * 1.1)) * 16) + 4 : 2;
        for (const g of segs) {
          if (g.kind !== "img") continue;
          const pic = await picture(g.url);
          if (!pic) continue;
          const f = Math.min(1, colPx / pic.w, 0.7);
          const w = Math.round(pic.w * f), h = Math.round(pic.h * f);
          place.push({ c, y, w, h, b64: pic.b64 });
          y += h + 4;
        }
        rowH = Math.max(rowH, y + 4);
      }
      rowH = Math.min(540, rowH);
      row.height = Math.min(409, rowH * 0.75);
      for (const im of place) {
        const id = wb.addImage({ base64: im.b64, extension: "png" });
        ws.addImage(id, { tl: { col: im.c + 0.05, row: rowNo - 1 + Math.min(0.95, im.y / rowH) }, ext: { width: im.w, height: im.h } });
      }
    }
  }
  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileBase(p, mode) + ".xlsx");
}
