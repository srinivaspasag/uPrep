// Repairs for the kinds of formula errors seen in real Aira answers, applied
// just before KaTeX draws them (the stored answer is never changed).
//   \minus                      -> "-"            (not a KaTeX command)
//   \text{A \rightleftharpoons B} -> \text{A }\rightleftharpoons\text{ B}  (a command cannot sit inside \text)
//   unicode subscripts (H₂O)    -> H_{2}O         (KaTeX has no glyph for them)
//   ′ (prime)                   -> '
//   Japanese / Chinese text     -> \text{...}     (not valid maths)
// \ce{...} (chemical equations) is handled by KaTeX's mhchem add-on, loaded in AnswerText.

const SUB: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "-" };
const SUP: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "-" };

// Whole answer (outside and inside formulas): characters that no font here draws.
export function cleanChars(s: string): string {
  return s
    // a literal backslash-n typed where a line break was meant (not \nu, \neq, \nabla ...)
    .replace(/\\n(?!(?:u|eq|e|abla|ot|otin|i|mid|leq|geq|less|gtr|ewline|rightarrow|leftarrow|earrow|warrow|sim|cong|parallel|subseteq|supseteq|exists)(?![a-zA-Z]))/g, "\n")
    // a JSON-style escape that ate the start of a LaTeX command (\beta, \frac, \vec, \approx, \text ...)
    .replace(/\x07(?=[a-z])/g, "\\a")
    .replace(/\x08(?=[a-z])/g, "\\b")
    .replace(/\f(?=[a-z])/g, "\\f")
    .replace(/\x0b(?=[a-z])/g, "\\v")
    .replace(/[‐‑⁃]/g, "-").replace(/[    ]/g, " ").replace(/[​⁠﻿]/g, "");
}

export function repairMath(tex: string): string {
  let s = tex;
  s = s.replace(/\\minus\b/g, "-");
  s = s.replace(/\\arc(cot|sec|csc)\b/g, "\\operatorname{arc$1}");
  s = s.replace(/\\textsuperscript\{([^{}]*)\}/g, "^{$1}").replace(/\\textsubscript\{([^{}]*)\}/g, "_{$1}");
  s = s.replace(/\\earth\b/g, "\\oplus");
  // a command inside \text{...}: close the text around it
  s = s.replace(/\\text\{([^{}]*\\[a-zA-Z]+[^{}]*)\}/g, (_m, inner: string) =>
    inner
      .split(/(\\[a-zA-Z]+)/)
      .map((part) => (/^\\[a-zA-Z]+$/.test(part) ? part : part ? `\\text{${part}}` : ""))
      .join("")
  );
  // H_2SO_4, mol^{-1} typed inside \text{...}: close the text around the script
  s = fixTextScripts(s);
  // "#" and a lone "&" are not allowed in math
  if (!/\\ce\s*\{/.test(s)) s = s.replace(/(^|[^\\])#/g, "$1\\#");
  if (!/\\begin\{/.test(s)) s = s.replace(/(^|[^\\])&/g, "$1\\&");
  // sub/superscripts typed as unicode characters inside \text{...}: close the text around them
  s = s.replace(/\\text\{([^{}]*[₀-₉₊₋⁰¹²³⁴-⁹⁺⁻][^{}]*)\}/g, (_m, inner: string) =>
    inner
      .split(/([₀-₉₊₋]+|[⁰¹²³⁴-⁹⁺⁻]+)/)
      .map((part) => {
        if (!part) return "";
        if (/^[₀-₉₊₋]+$/.test(part)) return `_{${Array.from(part).map((c) => SUB[c]).join("")}}`;
        if (/^[⁰¹²³⁴-⁹⁺⁻]+$/.test(part)) return `^{${Array.from(part).map((c) => SUP[c]).join("")}}`;
        return `\\text{${part}}`;
      })
      .join("")
  );
  // a unicode subscript/superscript right after _ or ^ (r_₂, x^²) is the script itself: no second _ or ^
  s = s.replace(/_([₀-₉₊₋]+)/g, (_m, x: string) => `_{${Array.from(x).map((c) => SUB[c]).join("")}}`);
  s = s.replace(/\^([⁰-⁹⁺⁻]+)/g, (_m, x: string) => `^{${Array.from(x).map((c) => SUP[c]).join("")}}`);
  s = s.replace(/[₀-₉₊₋]+/g, (m) => `_{${Array.from(m).map((c) => SUB[c]).join("")}}`);
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, (m) => `^{${Array.from(m).map((c) => SUP[c]).join("")}}`);
  s = s.replace(/[′ʹ]/g, "'");
  s = s.replace(/[぀-ヿ㐀-鿿＀-￯]+/g, (m) => `\\text{${m}}`);
  return s;
}

// \text{H_2SO_4} -> \text{H}_2\text{SO}_4   (also handles nested braces)
function fixTextScripts(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const at = src.indexOf("\\text{", i);
    if (at < 0) break;
    let j = at + 6;
    let depth = 1;
    while (j < src.length && depth > 0) {
      const ch = src[j];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      j++;
    }
    if (depth !== 0) break; // cut-off formula: leave as is
    const inner = src.slice(at + 6, j - 1);
    out += src.slice(i, at);
    if (/[_^]/.test(inner) && !/\\[a-zA-Z]/.test(inner)) {
      out += inner
        .split(/(_\{[^{}]*\}|_[A-Za-z0-9+\-]|\^\{[^{}]*\}|\^[A-Za-z0-9+\-])/)
        .map((part) => {
          if (!part) return "";
          if (/^[_^]/.test(part)) return part.length === 2 ? `${part[0]}{${part[1]}}` : part;
          return `\\text{${part}}`;
        })
        .join("");
    } else {
      out += src.slice(at, j);
    }
    i = j;
  }
  return out + src.slice(i);
}
