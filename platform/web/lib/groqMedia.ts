// Ask Aira by photo or by voice, through the same Groq account as Aira:
//  - readQuestion: a picture-reading model checks the photo is fine for a
//    school platform, writes out the question in it (maths as $…$) and
//    describes any diagram or object, since Aira only receives text
//  - transcribe: speech → text (Whisper)
import { fixLatexEscapes } from "@/lib/bareMath";

const KEY = process.env.GROQ_API_KEY || "";
const BASE = (process.env.GROQ_URL || "https://api.groq.com/openai/v1/chat/completions").replace(/\/chat\/completions$/, "");
const VISION_MODEL = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
const SPEECH_MODEL = process.env.GROQ_SPEECH_MODEL || "whisper-large-v3-turbo";

export const groqMediaConfigured = () => !!KEY;

export const FIGURE_RULE =
  "figure: when the picture has a diagram, graph, circuit, chemical structure, apparatus, specimen or an object a " +
  "student could be studying, describe it completely enough for a tutor who cannot see it — what it is, every label, " +
  "value, unit and arrow, and how the parts are connected or arranged. Otherwise (plain text, people, selfies or " +
  "unrelated photos) figure is an empty string.";

// What Aira is asked, from the written question and/or the figure.
export function composeQuestion(text: string, figure: string): string {
  const t = fixLatexEscapes(text).trim();
  const f = fixLatexEscapes(figure).trim();
  if (!f) return t;
  return t ? `${t}\n\nFigure: ${f}` : `Explain what this picture shows and the idea behind it.\n\nIn the picture: ${f}`;
}

const REVIEW =
  "A student uploaded this to a study-help chat to ask a question about it. Reply with JSON only: " +
  '{"isAppropriate": boolean, "extractedText": string, "figure": string, "reason": string}. ' +
  "isAppropriate is false for sexual/adult content, nudity, graphic violence, hate symbols or anything else unsuitable " +
  "for school students — even if it also has a question. Only when appropriate, extractedText is the academic question " +
  "written out exactly as the student would type it, including all options; write every formula as LaTeX between $ signs " +
  "(e.g. $\\frac{a}{b}$, $x^2$). If there is no written question, extractedText is an empty string. " + FIGURE_RULE +
  " reason: one short sentence.";

export async function readQuestion(input: { image?: { mime: string; base64: string }; text?: string }) {
  const content: any[] = [{ type: "text", text: REVIEW + (input.text ? `\n\nDocument content:\n${input.text.slice(0, 12000)}` : "") }];
  if (input.image) content.push({ type: "image_url", image_url: { url: `data:${input.image.mime};base64,${input.image.base64}` } });
  let last = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({ model: VISION_MODEL, max_tokens: 1500, temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "user", content }] }),
    });
    const body = await r.text();
    if (r.status === 429 || r.status >= 500) {
      last = `Groq ${r.status}`;
      await new Promise((ok) => setTimeout(ok, 2000 * attempt));
      continue;
    }
    if (!r.ok) throw new Error(`Groq ${r.status}: ${body.slice(0, 200)}`);
    const msg = String(JSON.parse(body).choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "");
    const json = msg.slice(msg.indexOf("{"), msg.lastIndexOf("}") + 1);
    try {
      const v = JSON.parse(json);
      return { isAppropriate: v.isAppropriate === true, text: composeQuestion(typeof v.extractedText === "string" ? v.extractedText : "", typeof v.figure === "string" ? v.figure : ""), reason: String(v.reason || "") };
    } catch {
      last = "reply was not JSON";
    }
  }
  throw new Error(`Couldn't read the picture: ${last}`);
}

export async function transcribe(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("file", file, file.name || "voice.webm");
  fd.append("model", SPEECH_MODEL);
  fd.append("temperature", "0");
  fd.append("response_format", "json");
  // a hint of what to expect helps with subject words and Indian English
  fd.append("prompt", "A student asking a physics, chemistry, biology or maths doubt.");
  const r = await fetch(`${BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}` },
    signal: AbortSignal.timeout(60_000),
    body: fd,
  });
  const body = await r.text();
  if (!r.ok) throw new Error(`Groq ${r.status}: ${body.slice(0, 200)}`);
  return String(JSON.parse(body).text || "").trim();
}
