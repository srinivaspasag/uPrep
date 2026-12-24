// Parsing for CMDS Bulk Import (app/cmds/questions/import). Pure functions,
// no React, so they can be exercised directly against real papers.
//
// Supported question-paper shapes:
//   "1] text a) .. b) .. c) .. d) .."           (original format)
//   "1. text (1) .. (2) .. (3) .. (4) .."       (AIIMS-style)
//   "1. text 1) .. 2) .. 3) .. 4) .."           (e.g. Scholar Spectra DT papers)
// In the last shape "1)" is an OPTION marker, not a question number, so the
// question splitter has to work out which numbering style marks questions.

export const LETTERS = ["a", "b", "c", "d"];

// Line-start "N)" markers whose numbers never go past 4 and keep restarting
// at 1 are options, not questions — only when questions have their own
// "N." / "N]" numbering to fall back on.
function parenIsOptionStyle(text: string): boolean {
  const paren = Array.from(text.matchAll(/(?:^|\n)\s*(\d{1,3})\s*\)\s+/g)).map((m) => parseInt(m[1], 10));
  // question numbers in another style: "12." "12]" "Q12" "Q.12"
  const other = Array.from(text.matchAll(/(?:^|\n)\s*(?:Q\.?\s*\d{1,3}\s*[.):]?|\d{1,3}\s*[.\]])\s+/gi)).length;
  if (paren.length < 4 || other < 2) return false;
  const small = paren.filter((n) => n >= 1 && n <= 4).length;
  const restarts = paren.filter((n) => n === 1).length;
  return small / paren.length >= 0.9 && restarts >= 2;
}

// Subject / section headings printed on papers: "PHYSICS - SECTION A",
// "CHEMISTRY - SECTION", "SECTION B", "PART - A", "Section-A (Physics)".
// Upper-case only, so "Section : REPEATERS" in the paper's header (and the
// word "section" inside a question) never counts.
const SUBJECTS = ["PHYSICS", "CHEMISTRY", "MATHEMATICS", "MATHS", "BIOLOGY", "BOTANY", "ZOOLOGY"];
const HEADING_LINE = new RegExp(`^\\s*(?:(?:${SUBJECTS.join("|")})\\b[^\\n]{0,40}|(?:SECTION|PART)\\s*[-–:]?\\s*[A-Z0-9]{0,3}\\b[^\\n]{0,30})$`);
export function isSectionHeading(line: string): boolean {
  const t = line.trim();
  return !!t && t.length <= 60 && t === t.toUpperCase() && HEADING_LINE.test(t) && !/^\(?\d/.test(t) && !/\bEND\b|ALL THE BEST/.test(t);
}

// "PHYSICS - SECTION A" -> { subject: "Physics", section: "Section A", label: "Physics · Section A" }
export function sectionInfo(heading: string | null | undefined): { subject: string; section: string; label: string } | null {
  if (!heading) return null;
  const t = heading.replace(/\s+/g, " ").trim().toUpperCase();
  const subj = SUBJECTS.find((x) => new RegExp(`\\b${x}\\b`).test(t));
  const subject = subj ? (subj === "MATHS" ? "Mathematics" : subj[0] + subj.slice(1).toLowerCase()) : "";
  const sm = t.match(/\b(SECTION|PART)\s*[-–:]?\s*([A-Z]|\d{1,2}|I{1,3}|IV)?\b/);
  const section = sm ? `${sm[1][0]}${sm[1].slice(1).toLowerCase()}${sm[2] ? " " + sm[2] : ""}` : "";
  // a bare "Section" next to a subject adds nothing
  const sec = section === "Section" || section === "Part" ? "" : section;
  const label = [subject, sec].filter(Boolean).join(" · ") || heading.trim();
  return { subject, section: sec, label };
}

export function splitQuestionBlocks(text: string): { num: number; text: string; section?: string }[] {
  // "." / ")" delimited numbers require a line break before them (running
  // prose has plenty of "2. " and "b) " that aren't question boundaries).
  // "]" is a much rarer marker in this content, so it only needs to be
  // preceded by whitespace — important because OCR'd/copy-pasted text (e.g.
  // from Google Docs) often loses hard line breaks and runs questions
  // together as one paragraph, e.g. "...E of S 21] A vehicle...".
  // "Q12." / "Q.12" / "Q12)" / "Q12" are always question numbers.
  // Groups: 1 = "Q12." / "Question 12." (prefixed), 2 = bare "12." / "12)",
  // 3 = "12]", 4 = "(12)" at a line start (only a question marker when the
  // numbers climb past 4 — otherwise it is an option label, see below).
  const re = parenIsOptionStyle(text)
    ? /(?:^|\n)\s*(?:Q\.?|Question)\s*(\d{1,3})\s*[.):]?\s+|(?:^|\n)\s*(\d{1,3})\s*[.]\s+|(?:^|\s)(\d{1,3})\]\s+|(?:^|\n)\s*\((\d{1,3})\)\s+/gi
    : /(?:^|\n)\s*(?:Q\.?|Question)\s*(\d{1,3})\s*[.):]?\s+|(?:^|\n)\s*(\d{1,3})\s*[.)]\s+|(?:^|\s)(\d{1,3})\]\s+|(?:^|\n)\s*\((\d{1,3})\)\s+/gi;
  type RawQ = { num: number; digits: string; index: number; length: number; kind: "pfx" | "bare" | "br" | "pp" };
  let raw: RawQ[] = Array.from(text.matchAll(re)).map((m) => {
    const kind: RawQ["kind"] = m[1] != null ? "pfx" : m[2] != null ? "bare" : m[3] != null ? "br" : "pp";
    const d = String(m[1] ?? m[2] ?? m[3] ?? m[4]);
    return { num: parseInt(d, 10), digits: d, index: m.index ?? 0, length: m[0].length, kind };
  });
  // Zero-padded paper ("01." … "30.", options "1." … "4."): a plain "1." is an
  // option, not question 1 — only "01." starts a question below 10.
  if (raw.filter((m) => m.digits.length === 2 && m.digits[0] === "0").length >= 3) {
    raw = raw.filter((m) => m.num >= 10 || m.digits.startsWith("0"));
  }
  // "(1)" is only a question number when the numbers go past 4 (options are
  // 1-4); otherwise it is an option label and must not split questions.
  const ppAll = raw.filter((m) => m.kind === "pp");
  const ppIsQuestion = ppAll.filter((m) => m.num >= 5).length >= 2;
  raw = raw.filter((m) => m.kind !== "pp" || ppIsQuestion);
  // "Q1. …" / "Question 1. …" papers: bare "1." lines are the options.
  const pfxCount = raw.filter((m) => m.kind === "pfx").length;
  if (pfxCount >= 3) raw = raw.filter((m) => m.kind === "pfx" || m.kind === "br");
  // "1] …" questions: "]" is rare in prose, so bare "1." lines are options.
  else if (raw.filter((m) => m.kind === "br").length >= 3) raw = raw.filter((m) => m.kind === "br" || m.kind === "pfx");
  // "(1) …" questions: bare "1." lines are options too.
  else if (ppIsQuestion) raw = raw.filter((m) => m.kind === "pp" || m.kind === "br" || m.kind === "pfx");
  // Questions and options numbered the SAME way ("1. Question" then "1. a 2. b
  // 3. c 4. d"): the option runs 1,2,3,4 are removed when what is left counts
  // 1,2,3… — never when the paper is just questions 1,2,3,4 with no options.
  {
    const dropRuns = (kind: RawQ["kind"]) => {
      const L = raw.filter((m) => m.kind === kind);
      const keep: RawQ[] = [];
      const runIdx = new Set<RawQ>();
      for (let i = 0; i < L.length; ) {
        if (L[i].num === 1 && L[i + 1]?.num === 2 && L[i + 2]?.num === 3 && L[i + 3]?.num === 4) {
          for (let k = 0; k < 4; k++) runIdx.add(L[i + k]);
          i += 4;
        } else if (L[i].num === 1 && L[i + 1]?.num === 3) {
          // 2x2 grid: "1. a   2. b" / "3. c   4. d" — only 1. and 3. start lines
          runIdx.add(L[i]);
          runIdx.add(L[i + 1]);
          i += 2;
        } else {
          keep.push(L[i]);
          i++;
        }
      }
      if (runIdx.size >= 8 && keep.length >= 3 && keep[0].num === 1 && keep.every((m, i) => i === 0 || m.num > keep[i - 1].num)) {
        raw = raw.filter((m) => !runIdx.has(m));
      }
    };
    dropRuns("bare");
    dropRuns("pp");
  }
  // Section headings, with their position in the text.
  const heads: { index: number; end: number; text: string }[] = [];
  {
    let pos = 0;
    for (const line of text.split("\n")) {
      if (isSectionHeading(line)) heads.push({ index: pos, end: pos + line.length, text: line.replace(/\s+/g, " ").trim() });
      pos += line.length + 1;
    }
  }
  // Keep only strictly increasing question numbers — guards against a stray
  // bracketed number (e.g. a "[21]" source citation) being mistaken for a
  // new question boundary and splitting mid-question. Numbering may restart
  // at 1 under a new section heading (papers that number each subject 1…45).
  const filtered: typeof raw = [];
  let last = 0;
  for (const m of raw) {
    const prev = filtered[filtered.length - 1];
    const restart = m.num === 1 && prev && heads.some((h) => h.index > prev.index && h.index < m.index);
    if (m.num > last || restart) {
      filtered.push(m);
      last = m.num;
    }
  }
  const blocks: { num: number; text: string; section?: string }[] = [];
  for (let i = 0; i < filtered.length; i++) {
    const start = filtered[i].index + filtered[i].length;
    let end = i + 1 < filtered.length ? filtered[i + 1].index : text.length;
    // a heading between two questions belongs to neither
    const h = heads.find((x) => x.index >= start && x.index < end);
    if (h) end = h.index;
    let section: string | undefined;
    for (const x of heads) if (x.index < filtered[i].index) section = x.text;
    blocks.push({ num: filtered[i].num, text: text.slice(start, end).trim(), section });
  }
  return blocks;
}

// Option marker sets, all mapped positionally onto a/b/c/d. Bare "a)" / "1)"
// must not be part of "(a)" / "(1)" or a longer word/number, so statement
// labels like "(a) Darwin's finches" inside the question are not mistaken for
// options.
type MarkerSet = { markers: [string, string, string, string]; bare: boolean };
// Matching is on lower-cased text, so "(A)" / "A)" / "A." are covered too.
const OPTION_MARKER_SETS: MarkerSet[] = [
  { markers: ["a)", "b)", "c)", "d)"], bare: true },
  { markers: ["(a)", "(b)", "(c)", "(d)"], bare: false },
  { markers: ["[a]", "[b]", "[c]", "[d]"], bare: false },
  { markers: ["a.", "b.", "c.", "d."], bare: true },
  { markers: ["(1)", "(2)", "(3)", "(4)"], bare: false },
  { markers: ["1)", "2)", "3)", "4)"], bare: true },
  // "1. Option  2. Option …" — papers that number options with dots and their
  // questions "01." … "30." (found live: DT-65 BOTANY). Last in the list, so
  // a)–d) / 1)–4) papers are unaffected unless this run starts later.
  { markers: ["1.", "2.", "3.", "4."], bare: true },
  // roman numerals: "(i) (ii) (iii) (iv)" and "i) ii) iii) iv)"
  { markers: ["(i)", "(ii)", "(iii)", "(iv)"], bare: false },
  { markers: ["i)", "ii)", "iii)", "iv)"], bare: true },
];

// Index of the last occurrence of `marker` starting before `before`.
function lastMarker(low: string, marker: string, bare: boolean, before: number): number {
  let idx = low.lastIndexOf(marker, before);
  while (idx !== -1) {
    const prev = idx > 0 ? low[idx - 1] : "";
    const next = low[idx + marker.length] ?? " ";
    const dotOk = !marker.endsWith(".") || /\s/.test(next);
    if ((!bare || !/[\w(.]/.test(prev)) && dotOk) return idx;
    idx = idx > 0 ? low.lastIndexOf(marker, idx - 1) : -1;
  }
  return -1;
}

// Finds the options run at the end of a block: the last occurrence of each
// of the four markers. They don't have to appear in order — on 2x2 option
// grids the PDF baseline of "4)" can sit a hair above "3)", so the text comes
// out "… 4) X 3) Y". Each option is the text from its marker to the next
// marker. When more than one marker style fits (statements labelled a)-d)
// followed by options 1)-4), or the reverse), the run that starts LATEST is
// the options.
// Picture tokens ("![image](/uploads/x.png)") are masked out before looking
// for option labels, so a URL or placeholder ending in "1)" is never taken
// for an option marker. Same length, so positions still line up.
export const IMAGE_TOKEN = /!\[[^\]\n]*\]\([^)\s]*\)/g;
const maskImages = (s: string) => s.replace(IMAGE_TOKEN, (m) => "#".repeat(m.length));

export function splitOptions(block: string): { question: string; options: string[] } | null {
  const low = maskImages(block).toLowerCase();
  // Labels in print order — allowing the "4) X 3) Y" swap of a 2x2 grid —
  // beat a scrambled set: "(a) and (b) are correct" written inside options
  // labelled 1)–4) gives (a)…(d) last occurrences out of order (NEET Q176,
  // Q108's "(d) → (b) → (e)" chains), and must not win just because it
  // starts later.
  const ordered = (pos: number[]) => {
    const seq = [0, 1, 2, 3].sort((a, b) => pos[a] - pos[b]).join("");
    return seq === "0123" || seq === "0132";
  };
  let best: { set: MarkerSet; pos: number[]; inOrder: boolean } | null = null;
  for (const set of OPTION_MARKER_SETS) {
    const pos = set.markers.map((mk) => lastMarker(low, mk, set.bare, low.length));
    if (pos.some((p) => p === -1)) continue;
    if (new Set(pos).size !== 4) continue;
    const inOrder = ordered(pos);
    if (!best || (inOrder && !best.inOrder) || (inOrder === best.inOrder && Math.min(...pos) > Math.min(...best.pos)))
      best = { set, pos, inOrder };
  }
  if (!best) return null;
  const { set, pos } = best;
  const order = [0, 1, 2, 3].sort((a, b) => pos[a] - pos[b]);
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const options = ["", "", "", ""];
  order.forEach((k, i) => {
    const start = pos[k] + set.markers[k].length;
    const end = i + 1 < order.length ? pos[order[i + 1]] : block.length;
    options[k] = clean(block.slice(start, end));
  });
  return { question: clean(block.slice(0, pos[order[0]])), options };
}

// Answer key -> { questionNumber: "a" | "b" | "c" | "d" }. Accepts:
//   "1] c", "1)c", "1. (c)" anywhere (loose — solution paragraphs start the same way)
//   one answer per line with a number 1-4: "1) 3", "1 - (3)", "1. 3"
//   spreadsheet rows (uploaded .xlsx/.csv come through as tab-separated
//   lines), e.g. "1<TAB>2<TAB>B" — a letter cell wins over a number cell.
export function parseAnswerKey(text: string): Record<number, string> {
  const map: Record<number, string> = {};
  const toLetter = (v: string): string => {
    const t = v.trim().replace(/^\(|\)$/g, "").trim().toLowerCase();
    if (/^[a-d]$/.test(t)) return t;
    if (/^[1-4]$/.test(t)) return LETTERS[parseInt(t, 10) - 1];
    return "";
  };

  // Spreadsheet / table rows first: they are unambiguous.
  for (const line of text.split(/\r?\n/)) {
    // typed / pasted "21] 52", "21. 52", "21) -0.5", "21 - 52" (one per line)
    const typed = line.trim().match(/^(\d{1,3})\s*[\].):\-]?\s*\(?(-?\d+(?:\.\d+)?)\)?$/);
    if (typed && !line.includes("\t")) {
      map[parseInt(typed[1], 10)] = typed[2];
      continue;
    }
    if (!line.includes("\t") && !line.includes(",")) continue;
    const cells = line.split(/\t|,/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 2 || !/^\d{1,3}$/.test(cells[0])) continue;
    const rest = cells.slice(1);
    const letter = rest.map((c) => c.replace(/^\(|\)$/g, "").trim().toLowerCase()).find((c) => /^[a-d]$/.test(c));
    const ans = letter || toLetter(rest[0]);
    if (ans) map[parseInt(cells[0], 10)] = ans;
  }

  // "1.c" "1) (a)" "1-A" "Q1: C" "Q.1) b" "Ans 1: b" — number, separator, letter.
  const re = /(?:^|[^\w])(?:Q\.?\s*|Ans(?:wer)?\.?\s*)?(\d{1,3})\s*[.)\]:\-–]\s*\(?([a-dA-D])\)?(?![a-zA-Z])/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const n = parseInt(m[1], 10);
    if (!map[n]) map[n] = m[2].toLowerCase();
  }
  // Space only — "1 A", "Q.1 (B)", key grids "1 A    11 C    21 B": a capital
  // or a bracketed letter, at a line start or after a wide gap, so prose
  // ("by 2 a factor") never adds answers.
  const spaced = /(?:^|\n|\t| {2,})(?:Q\.?\s*|Ans(?:wer)?\.?\s*)?(\d{1,3})\s+(?:\(([a-dA-D])\)|([A-D]))(?=[ \t]|$|\n)/gim;
  while ((m = spaced.exec(text))) {
    const n = parseInt(m[1], 10);
    if (!map[n]) map[n] = (m[2] || m[3]).toLowerCase();
  }
  // Two-row tables: a row of question numbers, then a row of answers
  // ("Q 1 2 3 4" / "Ans A C B D", or the same with 1-4).
  const rows = text.split(/\r?\n/).map((l) => l.trim().split(/\s+/).filter(Boolean));
  for (let i = 0; i + 1 < rows.length; i++) {
    const nums = rows[i].filter((t, k) => !(k === 0 && /^(q|q\.?\s*no\.?|qno|question|s\.?\s*no\.?)$/i.test(t)));
    const ans = rows[i + 1].filter((t, k) => !(k === 0 && /^(ans|answer|key|ans\.)$/i.test(t)));
    if (nums.length < 3 || nums.length !== ans.length || !nums.every((t) => /^\d{1,3}$/.test(t))) continue;
    if (!ans.every((t) => /^\(?([a-dA-D]|[1-4])\)?$/.test(t))) continue;
    nums.forEach((t, k) => {
      const v = toLetter(ans[k]);
      if (v && !map[+t]) map[+t] = v;
    });
  }

  // Several answers per line, given as option numbers: "1) 4 2) 3 3) 2 …"
  // (Scholar Spectra key sheets). Only trusted when it reads like a key —
  // many hits in a row — so a stray "2) 3" in prose can't add answers.
  const inline = Array.from(text.matchAll(/(?:^|\s)(\d{1,3})\s*[.)\]:]\s*\(?([1-4])\)?(?=\s|$)/g));
  if (inline.length >= 5)
    for (const m of inline) {
      const n = parseInt(m[1], 10);
      if (!map[n]) map[n] = LETTERS[parseInt(m[2], 10) - 1];
    }

  for (const line of text.split(/\r?\n/)) {
    const nm = line.match(/^\s*(?:q\.?\s*)?(\d{1,3})\s*(?:[.)\]:\-]\s*|\s+)\(?([1-4])\)?\s*$/i);
    if (nm) {
      const n = parseInt(nm[1], 10);
      if (!map[n]) map[n] = LETTERS[parseInt(nm[2], 10) - 1];
    }
  }
  return map;
}

// Answer key split by the same section headings as the paper — for papers
// whose numbering restarts in each section (each part keyed 1…N). One map
// per heading, in order; a key without headings gives a single map.
export function parseAnswerKeySections(text: string): Record<number, string>[] {
  const parts: string[] = [];
  let cur: string[] = [];
  let seenHeading = false;
  for (const line of text.split(/\r?\n/)) {
    if (isSectionHeading(line)) {
      if (seenHeading || cur.some((l) => l.trim())) parts.push(cur.join("\n"));
      cur = [];
      seenHeading = true;
      continue;
    }
    cur.push(line);
  }
  parts.push(cur.join("\n"));
  return parts.map(parseAnswerKey).filter((m) => Object.keys(m).length);
}

// Numerical answers from a spreadsheet key: rows whose answer is a number and
// carry no letter, e.g. WT-17 JEE "23<TAB>4<TAB>4" or "50<TAB>267.0<TAB>267.0".
// Only used for questions printed without options — parseAnswerKey would
// read a 1-4 there as an option letter (23 → "d"), which is wrong for them.
export function parseNumericKey(text: string): Record<number, string> {
  const map: Record<number, string> = {};
  for (const line of text.split(/\r?\n/)) {
    // typed / pasted "21] 52", "21. 52", "21) -0.5", "21 - 52" (one per line)
    const typed = line.trim().match(/^(\d{1,3})\s*[\].):\-]?\s*\(?(-?\d+(?:\.\d+)?)\)?$/);
    if (typed && !line.includes("\t")) {
      map[parseInt(typed[1], 10)] = typed[2];
      continue;
    }
    if (!line.includes("\t") && !line.includes(",")) continue;
    const cells = line.split(/\t|,/).map((c) => c.trim()).filter(Boolean);
    if (cells.length < 2 || !/^\d{1,3}$/.test(cells[0])) continue;
    const rest = cells.slice(1);
    if (rest.some((c) => /^\(?[a-dA-D]\)?$/.test(c))) continue;
    const last = rest[rest.length - 1];
    if (/^-?\d+(\.\d+)?$/.test(last)) map[parseInt(cells[0], 10)] = last;
  }
  return map;
}

// Solutions sheet -> { questionNumber: { text, key? } }. Handles the common
// coaching format "12. [3] explanation…" (Scholar Spectra DT papers) as well
// as "12] (c) …", "12. Ans: 3 …" and plain "12. explanation…". The key found
// at the start (1-4 / a-d) is returned separately so it can be cross-checked
// against the answer-key file, and used when no key file is given.
// Line breaks from the PDF are joined into readable sentences (the site
// shows solutions as running text).
export function parseSolutions(text: string): Record<number, { text: string; key: string }> {
  const out: Record<number, { text: string; key: string }> = {};
  // Sheets that print the answer with each solution ("12. [3] …") are split
  // on exactly that marker — reliable even when the PDF's reading order puts
  // a solution slightly out of sequence (WT-17's A3 sheet). Otherwise fall
  // back to plain "12." numbering, strictly increasing so numbered steps
  // inside a solution ("1. Tendrils of…" under Q5) don't start a new one.
  const bracketed = Array.from(text.matchAll(/(?:^|\n)\s*(\d{1,3})\s*\.\s*(?=\[\s*[1-4a-dA-D]\s*\])/g)).map((m) => ({
    num: parseInt(m[1], 10),
    index: m.index ?? 0,
    len: m[0].length,
  }));
  let kept: { num: number; index: number; len: number }[] = [];
  if (bracketed.length >= 3) {
    const seen = new Set<number>();
    kept = bracketed.filter((h) => (seen.has(h.num) ? false : (seen.add(h.num), true)));
  } else {
    const re = /(?:^|\n)\s*(\d{1,3})\s*[.\])]\s+/g;
    const hits = Array.from(text.matchAll(re)).map((m) => ({ num: parseInt(m[1], 10), index: m.index ?? 0, len: m[0].length }));
    let last = 0;
    for (const h of hits) {
      if (h.num === last + 1 || (last === 0 && h.num >= 1)) {
        kept.push(h);
        last = h.num;
      }
    }
  }
  kept.sort((a, b) => a.index - b.index);
  kept.forEach((h, i) => {
    let body = text.slice(h.index + h.len, i + 1 < kept.length ? kept[i + 1].index : text.length).trim();
    let key = "";
    const km = body.match(/^(?:\[\s*([1-4a-dA-D])\s*\]|\(\s*([1-4a-dA-D])\s*\)|ans(?:wer)?\s*[:.\-]?\s*\(?([1-4a-dA-D])\)?)\s*/i);
    if (km) {
      const k = (km[1] || km[2] || km[3]).toLowerCase();
      key = /[1-4]/.test(k) ? LETTERS[parseInt(k, 10) - 1] : k;
      body = body.slice(km[0].length);
    }
    out[h.num] = { text: joinLines(body), key };
  });
  return out;
}

function joinLines(raw: string): string {
  const lines = raw
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && !/^[∙•·]$/.test(s));
  let t = "";
  for (const l of lines) {
    if (l === "=") {
      t += " =";
      continue;
    }
    if (!t) t = l;
    else if (/^!\[/.test(l) || /^!\[/.test(t.split(" ").pop() || "")) t += " " + l;
    else if (/^[a-z]/.test(l) || /[,(–=-]$/.test(t) || /\b(and|of|the|to|for|by|a|an|in|than|with|as|from|which|is|are|or)$/i.test(t)) t += " " + l;
    else t += /[.:;!?]$/.test(t) ? " " + l : "; " + l;
  }
  return t.replace(/\s+/g, " ").trim();
}
