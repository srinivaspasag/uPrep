import { ObjectId, type Db } from "mongodb";
import { DEFAULT_ORG_ID } from "@/lib/config";
import { resolveBoardNames } from "@/lib/legacyBoard";
import { fixLatexEscapes } from "@/lib/bareMath";

// Shared AI Tutor ("Aira") core — used both by the doubt-creation flow
// (auto-answers every new doubt) and any future manual re-ask affordance.
// Groq hosts open-weight models (Llama, Mixtral, ...) on custom hardware —
// fast enough for a synchronous request, and free-tier, unlike a paid
// frontier-model API. OpenAI-compatible chat-completions endpoint, so a
// plain fetch is enough — no SDK dependency needed.
const GROQ_API_KEY = process.env.GROQ_API_KEY || "";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const GROQ_URL = process.env.GROQ_URL || "https://api.groq.com/openai/v1/chat/completions"; // override only for local testing

export type AnswerStep = { title: string; body: string };
export type GuidedAnswer = { steps: AnswerStep[]; confidence: "high" | "low"; reasoning: string; offTopic?: boolean };

// Shown to a student who asks Aira something that is not a study question
// (NCERT / JEE / NEET: Physics, Chemistry, Biology, Mathematics).
export const OFF_TOPIC_WARNING =
  "WARNING MESSAGE – You are asking non-related questions. You are being monitored, and an alert and notification is going to the ADMIN and to the MANAGEMENT. Ask only NCERT, JEE or NEET study questions.";
export type AnswerMode = "detailed" | "short" | "guided";

const MODE_INSTRUCTIONS: Record<AnswerMode, string> = {
  guided:
    "Give a GUIDED, step-by-step walkthrough — the student clicks through your steps one at a time, so break " +
    "your reasoning into 2-6 genuinely separate steps (e.g. identify what's being asked, set up the approach, " +
    "work through it, state the result — adapt the actual steps to what the question needs) rather than one " +
    "long paragraph pretending to be a single step. Each step should teach one idea and build on the last.",
  detailed:
    "Give ONE thorough, in-depth explanation covering the full reasoning end to end — return exactly one step " +
    "(title can just describe the topic) whose body is the complete, detailed answer, well-organized with clear " +
    "paragraphs. This is read as a single block, not clicked through, so don't withhold parts of the reasoning " +
    "for a later step.",
  short:
    "Give ONE short, concise key-summary answer — return exactly one step (title can just describe the topic) " +
    "whose body is a brief answer: the essential result and the minimum reasoning needed to justify it, a few " +
    "sentences at most. No lengthy derivation.",
};

function toId(id: string): ObjectId | string {
  return ObjectId.isValid(id) ? new ObjectId(id) : id;
}

function stripHtml(s: unknown): string {
  if (typeof s !== "string") return "";
  return s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

export function aiTutorConfigured(): boolean {
  return !!GROQ_API_KEY;
}

// Fallback when the main model is rate-limited (separate limits on Groq).
const GROQ_FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || "openai/gpt-oss-20b";
const MAX_PARALLEL = Number(process.env.AIRA_MAX_PARALLEL || 4);
const DEADLINE_MS = 90_000; // give up on one answer after this long

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const SYSTEM_RULES =
  "SCOPE: Aira is for anything in the NCERT textbooks (all subjects, classes 6 to 12), the JEE syllabus and the NEET syllabus — Physics, Chemistry, Biology, Mathematics, English, Hindi and other languages, " +
  "History, Geography, Civics, Economics and every other NCERT subject — at school and exam level, and for help with a test or its solutions. " +
  "Set on_topic to true for those, and also for a plain greeting or thanks (just reply briefly and ask for the study question). " +
  "Anything a student could meet in an NCERT, JEE or NEET book is on topic: a question, an exercise, a passage or poem, a topic name, a word or phrase used in the textbook and its meaning " +
  "(e.g. a word from an English or Biology chapter such as \"hastened\" or \"pea pod\"), the meaning of a science term (a disease, organ, organism, hormone, drug, vitamin, apparatus, unit, scientist or process — " +
  "e.g. diabetes, mitosis, sulfoxide), health and disease in Biology, and everyday-life applications of science. " +
  "People who appear in school and exam books are on topic — historical figures, kings and queens, freedom fighters, leaders, scientists, mathematicians, authors, poets and characters from a textbook story " +
  "(e.g. \"who is Birbal\", \"who was Gandhi\", \"who is Shivaji\", \"who is Newton\", \"who is Nelson Mandela\"): answer \"who is / who was\" questions about them. " +
  "Questions about Aira itself (\"who are you\") are fine: answer briefly. " +
  "Requests for a diagram, figure, circuit, graph, map, structure, truth table, flow chart or labelled drawing are study questions (e.g. logic gates, ray diagrams, a human heart, a rectifier circuit): " +
  "answer them with a clear text description and tell the student what to draw. If the request is vague (\"give circuit diagram\"), it is still on topic — ask which one they mean. " +
  "When it could be from a school textbook or an exam syllabus, or you are not sure, treat it as on topic and answer it. " +
  "Set on_topic to false only when it is clearly not study — general knowledge unrelated to any textbook, careers, salaries, movies, anime, games, celebrities, sports stars, social media, shopping, " +
  "personal chat, or questions about film stars, singers, sports stars, influencers and other people who are not in any textbook — " +
  "for example \"what is movie\", \"today movie list\", \"who is Vijay\", \"who is Virat Kohli\", \"best anime\", \"how to play PUBG\" — and then do NOT answer it: give one step saying it is not a study question. " +
  "Never invent a formula, fact, or numeric result you are not sure of — if you are not confident in " +
  "the answer, say so plainly and set confidence to \"low\" rather than presenting a guess as fact. " +
  "If the doubt is only a topic name (e.g. \"periodic table\"), give a short helpful overview of the key " +
  "ideas of that topic instead of refusing. " +
  "$ $ / $$ $$ wrap ONLY the mathematical expression itself — never English words or phrases. Close " +
  "the $ immediately after the symbols end, before continuing in plain text; never leave a $ open " +
  "across a parenthetical remark or explanation. Correct: \"the sum is $\\frac{b}{a}$ (since the " +
  "coefficient of x is $-b$) and the product is $\\frac{c}{a}$.\" Wrong: \"the sum is " +
  "$\\frac{b}{a}(\\text{since the coefficient of x is} -b)\\text{and the product is}\\frac{c}{a}$.\" " +
  "Never use \\( \\) or \\[ \\] delimiters, the renderer only recognizes $ and $$.";

const FOLLOWUP_INSTRUCTIONS =
  "This is a FOLLOW-UP in an ongoing conversation: answer the student's latest message, using the earlier " +
  "messages as context (don't repeat what was already explained unless asked). Return exactly one step " +
  "whose body is the answer — clear and complete, but no longer than needed.";

const ANSWER_TOOL = {
  type: "function",
  function: {
    name: "provide_answer",
    description: "Provide a grounded answer to the student's doubt with a self-assessed confidence level.",
    parameters: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          minItems: 1,
          // no maxItems: the API rejects the whole answer when the model goes
          // over, so extra steps are joined afterwards (tidySteps) instead
          description: "One to six steps, per the instructions above for the requested answer style.",
          items: {
            type: "object",
            properties: {
              title: {
                type: "string",
                description:
                  "Short label for this step (3-6 words), e.g. \"Set up the equation\" — do NOT prefix with \"Step 1\" etc, the UI already numbers steps.",
              },
              body: { type: "string", description: "This step's explanation. Can include LaTeX math." },
            },
            required: ["title", "body"],
          },
        },
        on_topic: {
          type: "boolean",
          description:
            "true if this is a study question from any NCERT textbook, JEE or NEET (any subject, including a word or term from a textbook chapter) or a greeting; false for anything clearly not study, which must not be answered.",
        },
        confidence: {
          type: "string",
          enum: ["high", "low"],
          description:
            "\"high\" only if you are certain the answer is fully correct. \"low\" if there is any real doubt or ambiguity — low-confidence answers are shown with a warning and sent to a teacher to check.",
        },
        reasoning: { type: "string", description: "One or two sentences on why this confidence level was chosen." },
      },
      required: ["steps", "confidence", "reasoning", "on_topic"],
    },
  },
};

// A few Aira requests at a time — a class asking together queues up here
// instead of all hitting the API at once and all being rate-limited.
let running = 0;
const queue: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  while (running >= MAX_PARALLEL) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

// How long Groq says to wait: retry-after (seconds) or reset-tokens ("577ms", "7.6s", "1m2s").
function waitFor(res: Response): number {
  const ra = Number(res.headers.get("retry-after"));
  if (ra > 0) return ra * 1000;
  const t = res.headers.get("x-ratelimit-reset-tokens") || res.headers.get("x-ratelimit-reset-requests") || "";
  let ms = 0;
  for (const [, n, u] of Array.from(t.matchAll(/([\d.]+)(ms|s|m|h)/g))) ms += Number(n) * ({ ms: 1, s: 1000, m: 60000, h: 3600000 } as any)[u];
  return ms || 3000;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// (function replacements: in a replacement string "$$" means a single "$")
const denormalize = (s: string) =>
  fixLatexEscapes(s).replace(/\\\[/g, () => "$$").replace(/\\\]/g, () => "$$").replace(/\\\(/g, () => "$").replace(/\\\)/g, () => "$");
const stripStepPrefix = (s: string) => s.replace(/^\s*step\s*\d+\s*[:.\-–—]?\s*/i, "");
const plainAnswer = (text: string): GuidedAnswer => ({
  steps: [{ title: "Answer", body: text.trim() }],
  confidence: "low",
  reasoning: "Plain reply (not in the structured format).",
});

const MAX_STEPS = 6;

function tidySteps(steps: AnswerStep[]): AnswerStep[] {
  const all = steps.map((x) => ({ title: stripStepPrefix(denormalize(String(x.title || ""))), body: denormalize(String(x.body || "")) }));
  if (all.length <= MAX_STEPS) return all;
  const last = all.slice(MAX_STEPS - 1);
  return [...all.slice(0, MAX_STEPS - 1), { title: last[0].title, body: last.map((x) => x.body).join("\n\n") }];
}

// "Failed to parse tool call arguments as JSON" is nearly always LaTeX written
// with one backslash. Double those and read the answer anyway.
export function salvageAnswer(generation: string): GuidedAnswer | null {
  const repaired = generation.replace(/\\(\\|["\/]|u[0-9a-fA-F]{4}|n(?!abla|eq|ot\b|u\b))?/g, (m, ok) => (ok !== undefined ? m : "\\\\"));
  try {
    const outer = JSON.parse(repaired);
    const a = typeof outer.arguments === "string" ? JSON.parse(outer.arguments) : outer.arguments || outer;
    if (!Array.isArray(a.steps) || !a.steps.length) return null;
    return { steps: tidySteps(a.steps), confidence: a.confidence === "high" ? "high" : "low", reasoning: String(a.reasoning || "") };
  } catch {
    return null;
  }
}

// One answer from the model. Waits and retries when rate-limited (as Groq
// tells us to), switches to the fallback model if the main one stays busy,
// and accepts a plain-text reply instead of failing when the model doesn't
// use the answer format.
async function callModel(messages: ChatMessage[]): Promise<GuidedAnswer & { model: string }> {
  const started = Date.now();
  let limited = 0;
  let lastErr = "";
  for (let attempt = 1; Date.now() - started < DEADLINE_MS && attempt <= 8; attempt++) {
    const model = limited >= 2 && GROQ_FALLBACK_MODEL ? GROQ_FALLBACK_MODEL : GROQ_MODEL;
    let res: Response;
    try {
      res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_API_KEY}` },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
          messages,
          tools: [ANSWER_TOOL],
          tool_choice: { type: "function", function: { name: "provide_answer" } },
        }),
      });
    } catch (e: any) {
      lastErr = `network: ${e?.message || e}`;
      await sleep(2000);
      continue;
    }
    if (res.status === 429) {
      limited++;
      const ms = Math.min(waitFor(res), 20_000);
      lastErr = `rate limited (${model}), waited ${ms}ms`;
      console.warn(`[aiTutor] ${lastErr}`);
      await sleep(ms + 250);
      continue;
    }
    if (res.status >= 500) {
      lastErr = `Groq ${res.status}`;
      await sleep(2000);
      continue;
    }
    const text = await res.text();
    if (!res.ok) {
      lastErr = `Groq ${res.status}: ${text.slice(0, 200)}`;
      // "Tool choice is required, but model did not call a tool": the model
      // wrote a normal reply — use it rather than throwing it away.
      try {
        const fg = JSON.parse(text)?.error?.failed_generation;
        const saved = typeof fg === "string" ? salvageAnswer(fg) : null;
        if (saved) return { ...saved, model };
        if (typeof fg === "string" && fg.trim().length > 15 && !fg.trim().startsWith("{")) return { ...plainAnswer(denormalize(fg)), model };
      } catch {}
      continue; // e.g. arguments that weren't valid JSON — sampling noise, a fresh try works
    }
    try {
      const msg = JSON.parse(text).choices?.[0]?.message;
      const call = msg?.tool_calls?.[0];
      if (!call) {
        if (typeof msg?.content === "string" && msg.content.trim()) return { ...plainAnswer(denormalize(msg.content)), model };
        lastErr = "no answer in the reply";
        continue;
      }
      const parsed = JSON.parse(call.function.arguments) as GuidedAnswer;
      if (!Array.isArray(parsed.steps) || !parsed.steps.length) {
        lastErr = "no steps";
        continue;
      }
      parsed.steps = tidySteps(parsed.steps);
      const offTopic = (parsed as any).on_topic === false;
      return { ...parsed, offTopic, confidence: parsed.confidence === "high" ? "high" : "low", model };
    } catch (e: any) {
      lastErr = `bad reply: ${e?.message || e}`;
    }
  }
  throw new Error(`Aira gave up: ${lastErr}`);
}

// The conversation so far, oldest first: the doubt, then every visible
// reply (Aira's answers, the student's follow-ups, teachers' replies).
async function thread(db: Db, doubtId: string) {
  return (await db
    .collection("comments")
    .find({ entityId: doubtId, entityType: "DISCUSSION", recordState: "ACTIVE" })
    .sort({ timeCreated: 1 })
    .limit(200)
    .toArray()) as any[];
}

// Aira owes a reply when it hasn't answered yet, or the student has asked
// something after its last answer.
export function needsAiReply(doubt: any, comments: any[]): boolean {
  let lastAi = -1;
  let lastStudent = -1;
  comments.forEach((c, i) => {
    if (c.userId === "ai-tutor") lastAi = i;
    else if (c.userId === doubt.userId) lastStudent = i;
  });
  return lastAi === -1 || lastStudent > lastAi;
}

const inflight = new Map<string, Promise<boolean>>();
export function airaThinking(doubtId: string): boolean {
  return inflight.has(doubtId);
}

// Answers the doubt (or the student's latest follow-up) and stores it.
// Only one run per doubt at a time; never throws (a failure is logged and
// recorded on the doubt so the page can offer "Try again").
export function runAira(db: Db, doubtId: string, mode: AnswerMode = "guided"): Promise<boolean> {
  if (!GROQ_API_KEY) return Promise.resolve(false);
  const running = inflight.get(doubtId);
  if (running) return running;
  const job = withSlot(() => answerNow(db, doubtId, mode)).finally(() => inflight.delete(doubtId));
  inflight.set(doubtId, job);
  return job;
}

// Starts Aira and waits up to `ms` — the app gives up on a request after
// 10 s, so the request returns in time and the answer, if it takes longer,
// simply appears on the page when ready.
export async function answerWithin(db: Db, doubtId: string, mode: AnswerMode, ms = 8000): Promise<"done" | "thinking" | "failed"> {
  const job = runAira(db, doubtId, mode);
  const r = await Promise.race([job, sleep(ms).then(() => "thinking" as const)]);
  return r === "thinking" ? "thinking" : r ? "done" : "failed";
}

// Kept for older callers: answer and wait for it.
export async function ensureAiAnswer(db: Db, doubtId: string, mode: AnswerMode = "guided"): Promise<boolean> {
  return runAira(db, doubtId, mode);
}

async function answerNow(db: Db, doubtId: string, mode: AnswerMode): Promise<boolean> {
  const doubts = db.collection("discussions");
  try {
    const doubt: any = await doubts.findOne({ _id: toId(doubtId) as any });
    if (!doubt) return false;
    const comments = await thread(db, doubtId);
    if (!needsAiReply(doubt, comments)) return true;
    await doubts.updateOne({ _id: doubt._id }, { $set: { aiState: { state: "thinking", since: Date.now() } } });

    const orgId = doubt.contentSrc?.id || DEFAULT_ORG_ID;
    const boardIds: string[] = Array.isArray(doubt.boardIds) ? doubt.boardIds.filter(Boolean) : [];
    let chapterName: string | null = null;
    let sampleQuestions: string[] = [];
    if (boardIds.length) {
      const names = await resolveBoardNames(orgId, boardIds);
      chapterName = names[boardIds[boardIds.length - 1]] || null;
      const docs = await db
        .collection("questions")
        .find({ boardIds: { $in: boardIds }, "contentSrc.id": orgId, recordState: "ACTIVE" })
        .limit(3)
        .toArray();
      sampleQuestions = (docs as any[]).map((q) => stripHtml(q.content)).filter(Boolean);
    }
    const context = chapterName
      ? `This doubt was asked under the chapter "${chapterName}". Stay within that chapter's syllabus scope.`
      : "This doubt has no chapter tag — work out the topic from the question itself.";
    const examples = sampleQuestions.length
      ? `For calibration, here are a few real questions already in this chapter's question bank (do not answer these, they're just to show you the chapter's level and style):\n${sampleQuestions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`
      : "";

    const followUp = comments.some((c) => c.userId === "ai-tutor");
    const useMode: AnswerMode = followUp ? "detailed" : mode;
    // photos are shown in the chat; the model gets the question text only
    const noPics = (t: string) => t.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim();
    const cut = (t: string, n: number) => ((t = noPics(t)), t.length > n ? t.slice(0, n) + " …" : t);
    const messages: ChatMessage[] = [
      {
        role: "system",
        content: `You are Aira, a tutor answering student doubts on a study platform. ${followUp ? FOLLOWUP_INSTRUCTIONS : MODE_INSTRUCTIONS[useMode]} ${SYSTEM_RULES}`,
      },
      { role: "user", content: `${context}\n\n${examples}\n\nStudent's doubt:\n${[doubt.name, noPics(String(doubt.content || ""))].filter(Boolean).join("\n\n")}` },
    ];
    // the latest exchanges only, so a long conversation stays small
    for (const c of comments.slice(-10)) {
      if (c.userId === "ai-tutor") messages.push({ role: "assistant", content: cut(String(c.content || ""), 2500) });
      else if (c.userId === doubt.userId) messages.push({ role: "user", content: cut(String(c.content || ""), 1500) });
      else messages.push({ role: "user", content: `(A teacher replied: ${cut(String(c.content || ""), 1500)})` });
    }

    const result = await callModel(messages);
    if (useMode !== "guided" && result.steps.length > 1) {
      result.steps = [{ title: result.steps[0].title, body: result.steps.map((x) => x.body).join("\n\n") }];
    }
    const flattened =
      useMode === "guided" && result.steps.length > 1
        ? result.steps.map((x, i) => `Step ${i + 1}: ${x.title}\n${x.body}`).join("\n\n")
        : result.steps.map((x) => x.body).join("\n\n");

    // Bank pictures are switched off (they could show a wrong picture or one from an upcoming test).
    const pictures: any[] = [];
    const now = Date.now();
    if (result.offTopic) {
      // Not a study question: no answer. The student gets the warning, and the
      // admin an alert (Tests → Doubts → Aira alerts).
      const lastQ = [...comments].reverse().find((c) => c.userId === doubt.userId);
      const question = cut(String(lastQ?.content || (doubt.name === doubt.content ? doubt.name : [doubt.name, doubt.content].filter(Boolean).join(" "))), 400);
      await db.collection("comments").insertOne({
        _id: new ObjectId(),
        entityId: doubtId,
        entityType: "DISCUSSION",
        content: OFF_TOPIC_WARNING,
        userId: "ai-tutor",
        userName: "Aira",
        recordState: "ACTIVE",
        timeCreated: now,
        lastUpdated: now,
        aiMeta: { model: result.model, mode: "offtopic", confidence: "high", offTopic: true, reasoning: result.reasoning, steps: [{ title: "Not a study question", body: OFF_TOPIC_WARNING }] },
      } as any);
      await db.collection("airaalerts").insertOne({
        _id: new ObjectId(),
        orgId,
        userId: doubt.userId,
        userName: doubt.userName || "",
        doubtId,
        question,
        reason: String(result.reasoning || "").slice(0, 300),
        at: now,
      });
      await doubts.updateOne({ _id: doubt._id }, { $set: { lastUpdated: now, aiState: { state: "idle", at: now } }, $inc: { comments: 1 } });
      return true;
    }
    // Not-sure answers are shown with a warning AND still go to the teacher
    // review queue (status pending_review) for a teacher to confirm.
    const pending = result.confidence !== "high";
    await db.collection("comments").insertOne({
      _id: new ObjectId(),
      entityId: doubtId,
      entityType: "DISCUSSION",
      content: flattened,
      userId: "ai-tutor",
      userName: "Aira",
      recordState: "ACTIVE",
      timeCreated: now,
      lastUpdated: now,
      ...(pending ? { status: "pending_review" } : {}),
      aiMeta: {
        model: result.model,
        mode: followUp ? "followup" : useMode,
        confidence: result.confidence,
        reasoning: result.reasoning,
        groundedOn: chapterName,
        steps: result.steps,
        ...(pictures.length ? { pictures } : {}),
      },
    } as any);
    await doubts.updateOne(
      { _id: doubt._id },
      { $set: { lastUpdated: now, aiState: { state: "idle", at: now } }, ...(pending ? {} : { $inc: { comments: 1 } }) }
    );
    return true;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[aiTutor] answer failed", { doubtId, mode, error: msg });
    await doubts.updateOne({ _id: toId(doubtId) as any }, { $set: { aiState: { state: "failed", at: Date.now(), error: msg.slice(0, 300) } } }).catch(() => {});
    return false;
  }
}
