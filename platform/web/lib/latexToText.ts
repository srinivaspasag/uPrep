// Turns the LaTeX in an answer into plain readable symbols, for clients that can only
// draw text (the Android app shows answers as plain text, so \frac{1+\sqrt{5}}{2}
// appeared as code). The website draws formulas properly and never uses this.
//   \frac{1+\sqrt{5}}{2}  ->  (1+√5)/2        \mu_0  ->  μ₀        R^{2}  ->  R²
//   \vec B  ->  B           \Omega  ->  Ω         H2O inside \ce{} -> H₂O

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const SYMBOLS: Record<string, string> = {
  pm: "±", mp: "∓", times: "×", cdot: "·", div: "÷", approx: "≈", neq: "≠", ne: "≠", leq: "≤", le: "≤", geq: "≥", ge: "≥",
  ll: "≪", gg: "≫", infty: "∞", rightarrow: "→", to: "→", longrightarrow: "→", Rightarrow: "⇒", leftarrow: "←", Leftarrow: "⇐",
  leftrightarrow: "↔", Leftrightarrow: "⇔", rightleftharpoons: "⇌", mapsto: "↦", circ: "°", degree: "°", angle: "∠", perp: "⊥",
  parallel: "∥", sum: "∑", prod: "∏", int: "∫", oint: "∮", partial: "∂", nabla: "∇", propto: "∝", because: "∵", therefore: "∴",
  ldots: "…", dots: "…", cdots: "⋯", hbar: "ħ", ell: "ℓ", sim: "~", simeq: "≃", cong: "≅", equiv: "≡", in: "∈", notin: "∉",
  subset: "⊂", cup: "∪", cap: "∩", forall: "∀", exists: "∃", emptyset: "∅", oplus: "⊕", uparrow: "↑", downarrow: "↓", minus: "−",
  langle: "⟨", rangle: "⟩", prime: "′", bullet: "•", star: "★", Box: "□", lbrace: "{", rbrace: "}", vert: "|", lvert: "|", rvert: "|",
  mid: "|", lt: "<", gt: ">", iff: "⇔", implies: "⇒", vdots: "⋮", ddots: "⋱", colon: ":", wedge: "∧", vee: "∨", varnothing: "∅", Re: "Re", Im: "Im",
  angstrom: "Å", AA: "Å", dagger: "†", odot: "⊙", otimes: "⊗", cdotp: "·", ast: "*", setminus: "∖", neg: "¬", land: "∧", lor: "∨",
};
const FUNCS = new Set(["sin", "cos", "tan", "cot", "sec", "csc", "sinh", "cosh", "tanh", "log", "ln", "exp", "lim", "max", "min", "det", "arcsin", "arccos", "arctan", "deg", "gcd", "mod", "Pr", "ker", "dim"]);
const WRAPPERS = new Set(["vec", "overrightarrow", "text", "textrm", "textbf", "textit", "textsf", "texttt", "mathrm", "mathbf", "mathit", "mathcal", "mathsf", "mathbb", "mathtt", "boldsymbol", "bm", "operatorname", "mbox", "mathnormal", "displaystyle", "scriptstyle", "limits", "nolimits"]);
const DROP = new Set(["section", "subsection", "subsubsection", "chapter", "paragraph", "noindent", "par", "newline", "hfill", "centering", "large", "Large", "LARGE", "small", "tiny", "normalsize", "bf", "it", "rm", "left", "right", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "displaystyle", "textstyle", "scriptstyle", "limits", "nolimits", "nonumber", "notag", "hline", "relax"]);
const MARKS: Record<string, string> = { hat: "̂", bar: "̄", overline: "̄", underline: "̲", dot: "̇", ddot: "̈", tilde: "̃", widehat: "̂", widetilde: "̃" };

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", h: "ₕ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ" };

function mapAll(s: string, table: Record<string, string>): string | null {
  if (!s) return "";
  let out = "";
  for (const ch of Array.from(s)) {
    const m = table[ch];
    if (m === undefined) return null;
    out += m;
  }
  return out;
}

// the brace group starting at s[i] (which must be "{"): [inner, indexAfter]
function group(s: string, i: number): [string, number] | null {
  if (s[i] !== "{") return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === "\\") { j++; continue; }
    if (s[j] === "{") depth++;
    else if (s[j] === "}" && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return [s.slice(i + 1), s.length]; // cut-off formula: take what there is
}

// the argument that follows a command: a {group}, a \command, or one character
function arg(s: string, i: number): [string, number] {
  while (s[i] === " ") i++;
  const g = group(s, i);
  if (g) return g;
  if (s[i] === "\\") {
    const m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
    if (m) return [m[0], i + m[0].length];
  }
  return [s.charAt(i), Math.min(s.length, i + 1)];
}

// one number, or one letter (with a sub/superscript or prime): needs no brackets in a fraction
const simple = (t: string) => /^[0-9.]+$/.test(t) || /^[A-Za-zΑ-Ωα-ω][₀-₉⁰-⁹ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ′″]*$/.test(t) || t.length <= 1;
const wrap = (t: string) => (simple(t) ? t : `(${t})`);

function conv(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+)\*?/.exec(s.slice(i));
      if (!m) {
        const n = s[i + 1] ?? "";
        i += 2;
        if (n === "\\") out += "\n";
        else if (",;:! ".includes(n)) out += n === "!" ? "" : " ";
        else if ("%$#&_{}|".includes(n)) out += n;
        else out += n;
        continue;
      }
      const name = m[1];
      i += m[0].length;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [a, i2] = arg(s, i);
        const [b, i3] = arg(s, i2);
        out += `${wrap(conv(a))}/${wrap(conv(b))}`;
        i = i3;
      } else if (name === "sqrt") {
        let root = "";
        while (s[i] === " ") i++;
        if (s[i] === "[") {
          const e = s.indexOf("]", i);
          if (e > 0) { root = s.slice(i + 1, e); i = e + 1; }
        }
        const [a, i2] = arg(s, i);
        const inner = conv(a);
        out += (root === "3" ? "∛" : root === "4" ? "∜" : root ? `${mapAll(root, SUP) ?? `^(${root})`}√` : "√") + (simple(inner) ? inner : `(${inner})`);
        i = i2;
      } else if (name in MARKS) {
        const [a, i2] = arg(s, i);
        const inner = conv(a);
        out += name === "overline" && inner.length > 1 ? `${inner}̄` : `${inner}${MARKS[name]}`;
        i = i2;
      } else if (name === "boxed") {
        const [a, i2] = arg(s, i);
        out += `[ ${conv(a)} ]`;
        i = i2;
      } else if (name === "ce" || name === "pu") {
        const [a, i2] = arg(s, i);
        out += chem(a);
        i = i2;
      } else if (name === "vspace" || name === "hspace" || name === "label" || name === "ref" || name === "cite" || name === "footnotesize") {
        i = arg(s, i)[1];
      } else if (name === "begin" || name === "end") {
        const [, i2] = arg(s, i);
        if (name === "end") out += "\n";
        i = i2;
        if (name === "begin" && s[i] === "{") i = group(s, i)![1]; // {cc} style column spec
      } else if (WRAPPERS.has(name)) {
        const [a, i2] = arg(s, i);
        out += conv(a);
        i = i2;
      } else if (name in GREEK) out += GREEK[name];
      else if (name in SYMBOLS) out += SYMBOLS[name];
      else if (FUNCS.has(name)) out += name;
      else if (DROP.has(name)) {
        // \left( \right) \big[ ... : the delimiter after it stays; \left. disappears
        if (s[i] === ".") i++;
      } else if (name === "quad" || name === "qquad") out += "  ";
      else out += name; // unknown command: keep its name rather than a stray backslash
      continue;
    }
    if (c === "^" || c === "_") {
      const [a, i2] = arg(s, i + 1);
      const inner = conv(a);
      // letters as small subscripts only when short (R_s, I_fs stay readable); digits always
      const mapped = c === "_" && /[A-Za-z]{3,}/.test(inner) ? null : mapAll(inner, c === "^" ? SUP : SUB);
      out += mapped !== null ? mapped : /^[A-Za-z0-9.]+$/.test(inner) ? `${c}${inner}` : `${c}(${inner})`;
      i = i2;
      continue;
    }
    if (c === "{" || c === "}") { i++; continue; } // grouping braces
    if (c === "&") { out += " "; i++; continue; } // alignment mark
    if (c === "~") { out += " "; i++; continue; }
    out += c;
    i++;
  }
  return out;
}

// \ce{H2SO4 + 2NaOH -> Na2SO4 + 2H2O}
function chem(src: string): string {
  let t = src.replace(/<=>/g, "⇌").replace(/<->/g, "⇌").replace(/->/g, "→").replace(/<-/g, "←");
  t = t.replace(/([A-Za-z)\]])(\d+)/g, (_m, a: string, n: string) => a + (mapAll(n, SUB) ?? n));
  t = t.replace(/\^\{?([0-9+\-]+)\}?/g, (_m, n: string) => mapAll(n, SUP) ?? `^${n}`);
  t = t.replace(/\^\{?([0-9]*[+-])\}?/g, (_m, n: string) => mapAll(n, SUP) ?? `^${n}`);
  return t.replace(/[{}]/g, "").replace(/ +/g, " ");
}

const MATH_SPAN = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;
const HAS_LATEX = /\\[a-zA-Z]+|[\^_]\{/;

// Plain-text version of a whole answer. Pictures (![photo](/uploads/..)) are left untouched.
// The simple HTML the model sometimes writes (<b>word</b>, H<sub>2</sub>O, <br>, <ul><li>..): the
// Android app cannot draw it, so it becomes plain text.
function htmlToText(t: string): string {
  return t
    .replace(/<sub>([^<]*)<\/sub>/gi, (_m, x: string) => mapAll(x, SUB) ?? `_${x}`)
    .replace(/<sup>([^<]*)<\/sup>/gi, (_m, x: string) => mapAll(x, SUP) ?? `^${x}`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:p|ul|ol)>/gi, "\n")
    .replace(/<li>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<\/?(?:b|i|u|em|strong|code)>/gi, "");
}

// bold/italic marks the app's own cleanup leaves behind (**a *b***, *word*); 2*3 stays
function dropMarks(t: string): string {
  return t
    .replace(/\*{2,3}(?=\S)/g, "")
    .replace(/(?<=\S)\*{2,3}(?=$|[\s)\].,;:!?])/gm, "")
    .replace(/(?<![\w*])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?![\w*])/g, "$1");
}

export function latexToText(input: string): string {
  if (!input) return input;
  let s = htmlToText(String(input)).replace(/\\\\(?=[a-zA-Z,;:!])/g, "\\"); // a doubled backslash: \\Omega -> \Omega
  return s
    .split(/(!\[[^\]\n]*\]\([^)\s]*\))/g)
    .map((part) => {
      if (part.startsWith("![")) return part;
      const spans = part.replace(MATH_SPAN, (_m, a, b, c, d) => conv((a ?? b ?? c ?? d ?? "").trim()));
      // formulas written without $...$: convert any line that still has LaTeX in it
      return spans
        .split("\n")
        .map((line) => (HAS_LATEX.test(line) ? conv(line) : line))
        .join("\n")
        .replace(/\$(?!\d)/g, "") // a $ left over (a formula cut off by the AI), not a price like $5
        .replace(/^(.*)$/gm, (line) => dropMarks(line));
    })
    .join("");
}
