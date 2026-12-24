"use client";

import katex from "katex";
import "katex/contrib/mhchem";
import { cleanChars, repairMath } from "@/lib/mathRepair";
import { latexToText } from "@/lib/latexToText";
import { useMemo } from "react";

// Renders text containing LaTeX. Supports both delimiter conventions found in
// the actual question bank: $$...$$ / $...$ (the ones this originally
// handled) AND \[...\] / \(...\) — the AI transcription pipeline used for
// equation-heavy PDFs (bulk import) outputs the backslash style almost
// exclusively, so questions using it were rendering as literal text with
// visible backslashes and parens instead of math. Falls back to the raw
// source if KaTeX can't parse a segment.
const MATH_SPLIT = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\$[^$\n]+?\$|\\\([\s\S]*?\\\))/g;

// Pictures in questions/options/solutions: markdown-style `![alt](url)`
// (written by Bulk Import for pictures in PDFs, and by the question editor's
// "Add picture"). Only files uploaded to this site (/uploads/<name>) are
// shown — anything else stays as plain text, so question text can never
// load outside content.
const IMAGE_SPLIT = /(!\[[^\]\n]*\]\([^)\s]*\))/g;
const IMAGE_ONE = /^!\[([^\]\n]*)\]\((\/uploads\/[A-Za-z0-9._-]+)\)$/;

function imageHtml(token: string): string | null {
  const m = token.match(IMAGE_ONE);
  if (!m) return null;
  const alt = (m[1] || "picture").replace(/[<>"&]/g, "");
  return `<img src="${m[2]}" alt="${alt}" loading="lazy" style="display:block;max-width:100%;height:auto;margin:6px 0" />`;
}

// HTML codes that sometimes come in with imported or pasted questions (18&deg;C,
// a&nbsp;b, 5 &times; 3). The page shows plain text as typed, so decode the common
// ones to the real character first. Anything unknown is left exactly as it is.
const ENTITIES: Record<string, string> = {
  deg: "°", nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", times: "×", divide: "÷", plusmn: "±", minus: "−",
  micro: "µ", middot: "·", bull: "•", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", Theta: "Θ", iota: "ι", kappa: "κ", lambda: "λ", Lambda: "Λ",
  mu: "μ", nu: "ν", xi: "ξ", pi: "π", Pi: "Π", rho: "ρ", sigma: "σ", Sigma: "Σ", tau: "τ", phi: "φ", Phi: "Φ", chi: "χ", psi: "ψ", Psi: "Ψ", omega: "ω", Omega: "Ω",
  le: "≤", ge: "≥", ne: "≠", asymp: "≈", rarr: "→", larr: "←", harr: "↔", infin: "∞", sup2: "²", sup3: "³", frac12: "½", frac14: "¼",
};
function decodeEntities(s: string): string {
  if (!s || s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,7});/g, (m, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : m;
  });
}

function renderToHtml(input: string): string {
  if (!input) return "";
  if (input.includes("![")) {
    return input
      .split(IMAGE_SPLIT)
      .map((part) => (part.startsWith("![") ? imageHtml(part) ?? renderMath(part) : renderMath(part)))
      .join("");
  }
  return renderMath(input);
}

function renderMath(input: string): string {
  if (!input) return "";
  input = cleanChars(input);
  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const out: string[] = [];
  for (const part of input.split(MATH_SPLIT)) {
    if (!part) continue;
    let tex: string | null = null;
    let displayMode = false;
    if (part.startsWith("$$") && part.endsWith("$$") && part.length >= 4) {
      tex = part.slice(2, -2);
      displayMode = true;
    } else if (part.startsWith("\\[") && part.endsWith("\\]") && part.length >= 4) {
      tex = part.slice(2, -2);
      displayMode = true;
    } else if (part.startsWith("\\(") && part.endsWith("\\)") && part.length >= 4) {
      tex = part.slice(2, -2);
      displayMode = false;
    } else if (part.startsWith("$") && part.endsWith("$") && part.length >= 2) {
      tex = part.slice(1, -1);
      displayMode = false;
    }

    if (tex !== null) {
      try {
        out.push(katex.renderToString(repairMath(decodeEntities(tex)), { displayMode, throwOnError: true }));
      } catch {
        out.push(escapeHtml(decodeEntities(part)));
      }
    } else {
      // LaTeX typed outside $...$ (\\section*{..}, \\quad, \\begin{aligned}): readable symbols, not code
      out.push(escapeHtml(/\\[a-zA-Z]{2,}/.test(part) ? latexToText(decodeEntities(part)) : decodeEntities(part)));
    }
  }
  return out.join("");
}

export default function MathText({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  const html = useMemo(() => renderToHtml(children || ""), [children]);
  return (
    <span
      className={className}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
