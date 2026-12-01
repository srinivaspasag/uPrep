// The AI sometimes writes LaTeX without the $ signs the screen needs, so
// students see code such as (I_2,V_2)=(2\text{ A},8\text{ V}). These helpers
// repair that; they are used for Aira's chat only, not the question bank.

// Already marked maths, and pictures, are left exactly as they are.
const KEEP = /(\$\$[\s\S]+?\$\$|\$[^$]+?\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|!\[[^\]\n]*\]\([^)\s]*\))/g;

// Characters that can sit inside a formula (besides commands and {groups}).
const SYMBOL = /^[0-9=+\-\/<>|().,\[\]^_ '·×÷±≤≥≈≠→°ΩμπθλΔαβγ%!]$/;
const TRIGGER = /\\[a-zA-Z]|[A-Za-z0-9)\]}][\^_](\{|[A-Za-z0-9(+\-])/;

// Index just after the {group} starting at i, or -1 if it never closes.
function groupEnd(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return j + 1;
  }
  return -1;
}

const count = (s: string, c: string) => s.split(c).length - 1;

// Wraps one formula-like run in $…$, leaving punctuation and any unmatched
// brackets of the surrounding sentence outside.
function wrapRun(run: string): string {
  if (!TRIGGER.test(run)) return run;
  let a = 0;
  let b = run.length;
  const lead = run.match(/^\s*(\d+[.)]\s+|-\s+)/); // list marker
  if (lead) a = lead[0].length;
  for (;;) {
    const m = run.slice(a, b);
    if (!m) return run;
    const open = count(m, "(") - count(m, ")");
    if (/^[\s.,=]/.test(m) || (m[0] === "(" && open > 0) || (m[0] === ")" && open < 0)) a++;
    else if (/[\s.,=(]$/.test(m) || (m.endsWith(")") && open < 0)) b--;
    else break;
  }
  const core = run.slice(a, b);
  return TRIGGER.test(core) ? `${run.slice(0, a)}$${core}$${run.slice(b)}` : run;
}

function wrapLine(line: string): string {
  // A stray $ or a multi-line environment: adding more $ would make it worse.
  if (!TRIGGER.test(line) || line.includes("$") || line.includes("\\begin")) return line;
  let out = "";
  let run = "";
  const flush = () => {
    out += wrapRun(run);
    run = "";
  };
  for (let i = 0; i < line.length; ) {
    const rest = line.slice(i);
    const command = rest.match(/^\\([a-zA-Z]+|[,;:!%{}])/);
    const word = rest.match(/^[A-Za-z]{2,}/);
    let end = i + 1;
    let inMath = true;
    if (command) {
      end = i + command[0].length;
      while (line[end] === "{" && groupEnd(line, end) > 0) end = groupEnd(line, end);
    } else if (line[i] === "{" && groupEnd(line, i) > 0) {
      end = groupEnd(line, i);
    } else if (word) {
      end = i + word[0].length;
      // "mc^2" belongs to the formula; an ordinary word ends it.
      inMath = word[0].length <= 3 && /^[\^_]/.test(line.slice(end));
    } else {
      inMath = SYMBOL.test(line[i]) || /^[A-Za-z]$/.test(line[i]);
    }
    if (inMath) run += line.slice(i, end);
    else {
      flush();
      out += line.slice(i, end);
    }
    i = end;
  }
  flush();
  return out;
}

export function wrapBareMath(input: string): string {
  return String(input || "")
    .split(KEEP)
    .map((part, i) => (i % 2 ? part : part.split("\n").map(wrapLine).join("\n")))
    .join("");
}

// A model that puts "\frac" in JSON with one backslash gets it decoded as a
// control character followed by "rac"; put the backslash back.
export function fixLatexEscapes(s: string): string {
  return String(s || "")
    .replace(/\f(?=[a-z])/g, "\\f")
    .replace(/\x08(?=[a-z])/g, "\\b")
    .replace(/\t(?=(ext|imes|heta|au\b|an\b|riangle|ilde|o\b))/g, "\\t")
    .replace(/\r(?=(ight|ho\b|angle))/g, "\\r")
    .replace(/\n(?=abla)/g, "\\n");
}
