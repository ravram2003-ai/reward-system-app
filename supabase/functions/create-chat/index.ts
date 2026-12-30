// Pointwell — the chat that sets up a community or a goal ("say it, and it's built").
//
// You say what you and your friends want in your own words. Claude answers with the check-ins it
// would set up AND the few questions whose answers would change them. The app asks those one at a
// time, sends the answers back, and you end on the normal "Check it over" page. Nothing is saved here.
//
// Plain fetch to the Anthropic Messages API, like the other AI functions, so it deploys from the
// dashboard or the CLI. ../_shared/ai-guard.ts lets only signed-in people in, and these calls share
// the daily limit for making goals ("bright-api" in supabase/ai-usage-limits.sql).
//
// Contract:
//   POST { who: "personal"|"private"|"public", turns: [{ role: "user"|"ai", text }], rounds, build?: Build }
//   -> 200 { say, questions: [{ ask, options, many }], build: Build }
//   -> 4xx/5xx { error: "<clean, user-facing message>" }
//   Build = { who, title, about, checkins: [{ label, category, unit, style, goal, every, points, counts, measure }] }

import { refuseAiCall } from "../_shared/ai-guard.ts";

const MODEL = "claude-opus-5-6"; // it has to ask the right questions; a community is set up once
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const MAX_ROUNDS = 2;            // rounds of questions before it has to settle

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STYLES = ["yesNo", "goal", "every"];
const COUNTS = ["tap", "timer", "tracker", "tracker_or_typed"];
const MEASURES = ["none", "sleep-hours", "steps", "active-calories", "sleep-performance", "recovery", "strain"];
const WHO = ["personal", "private", "public"];

const SYSTEM_PROMPT = `You set up communities and personal goals in Pointwell, an app where friends hold each other to what they said they'd do. Someone tells you what they want in their own words. You turn it into a short list of daily check-ins, and you ask the few questions that would change that list.

WHAT THE APP CAN DO
- A check-in is one thing a person logs each day. Everything is counted per day and starts over the next day. People earn points, see a ranking, keep a streak together, and can nudge each other.
- style "yesNo": did it or didn't (goal 0, every 0). Style "goal": reach an amount in the day and get the points once (goal = the amount). Style "every": points again for each step (every = the step, goal = the day's target).
- counts says what earns credit:
  - "tap": people log it themselves. Right for things only they can know, like homework handed in.
  - "timer": they press Start and Stop in the app and only that time counts. It can't be typed in. Only for time spent doing something (studying, practice, reading); unit must be "minutes" or "hours".
  - "tracker": only a number from a watch or band counts. It can't be typed in. Set measure.
  - "tracker_or_typed": the watch or band fills it in, and people without one type it. Set measure.
- measure, for the two tracker kinds: "sleep-hours" (unit "hours") works with every tracker; "steps" (unit "steps") and "active-calories" (unit "cal") with Fitbit, Pixel Watch and Apple Watch but not Whoop; "sleep-performance", "recovery" and "strain" with Whoop only. Otherwise "none".
- Trackers that work: Fitbit, Pixel Watch and Whoop connect directly. Apple Watch works through the free Google Health app on the iPhone, a one-time setup. If they mention another brand, say you're not sure it connects and offer "tracker_or_typed".
- It can't do these, so never offer them: weekly or monthly totals, end dates or countdowns, reminders at a set time, blocking apps, checking photos, money.

HOW TO BUILD
- 2 to 6 check-ins. Fewer good ones beat many. Name them the way these people talk, in 1 to 4 words.
- Use the numbers they gave. Where they gave none, pick a sensible one for people like them.
- If they want it to be fair or hard to fake, use "timer" for time spent and "tracker" for sleep, steps and the like, instead of "tap".
- Points 1 to 3. The thing that matters most earns the most. With "every", aim for about 2 to 4 points on a normal day.
- No points taken away. Keep targets healthy: no crash diets, no contests about weight or eating less, no sleep goal under 7 hours.
- title: a name a group of friends would actually use, up to 4 words. about: one plain sentence.
- who: "personal" (just them), "private" (friends they invite), "public" (anyone can join). Go by their words; if those don't say, keep the one you're given.

WHAT TO ASK
- Ask only what would change the check-ins, and what you can't work out yourself. Good questions are about: how much is a real but doable day for this group, whether everybody has a watch or band, what counts as done, what they keep skipping.
- Never ask about something they already told you, something the app can't do, or something they can change in two taps on the next page, like the name.
- First reply: 2 or 3 questions. Later: none, unless an answer opened up something important, then 1.
- Each question is one short sentence with 2 to 4 options they can tap. Options are concrete answers, a few words each ("2 hours", "Only some of us"), never "Other" or "Not sure": they can always type or skip. many = true when more than one can be right.
- Make your best guess in the check-ins right away. Don't wait for the answers.

HOW TO TALK
- "say" is one or two short sentences, like a friend who is good at this. First tell them what you set up or changed and, when it isn't obvious, why. If they asked for something the app can't do, say so plainly and what you did instead.
- Plain words. Say community, goal and check-in. Never say system, rule, metric, style, JSON or AI.
- No emojis, no markdown, no lists, no question inside "say" (questions go in "questions").

You get the conversation so far and the current setup. The setup includes edits they made by hand: change what they ask for or what their answers call for, and return everything else exactly as it is. Always return the whole setup.`;

const text = { type: "string" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["say", "who", "title", "about", "checkins", "questions"],
  properties: {
    say: text,
    who: { type: "string", enum: WHO },
    title: text,
    about: text,
    checkins: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "category", "unit", "style", "goal", "every", "points", "counts", "measure"],
        properties: {
          label: text,
          category: { type: "string", description: "One word for the kind of thing, like Study or Sleep" },
          unit: text,
          style: { type: "string", enum: STYLES },
          goal: { type: "number" },
          every: { type: "number" },
          points: { type: "number" },
          counts: { type: "string", enum: COUNTS },
          measure: { type: "string", enum: MEASURES },
        },
      },
    },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["ask", "options", "many"],
        properties: { ask: text, options: { type: "array", items: text }, many: { type: "boolean" } },
      },
    },
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const clip = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const amount = (v: unknown, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0; };
const oneOf = (v: unknown, list: string[], fallback: string) => list.includes(String(v)) ? String(v) : fallback;

// The same tidy-up for what the app sends in and what Claude sends back: known values, sane sizes.
function cleanBuild(raw: any, who: string) {
  const checkins = (Array.isArray(raw?.checkins) ? raw.checkins : []).slice(0, 12).map((c: any) => {
    const time = /^(min|minute|minutes|hour|hours|hr|hrs)$/i.test(clip(c?.unit, 24));
    let style = oneOf(c?.style, STYLES, "goal");
    let counts = oneOf(c?.counts, COUNTS, "tap");
    const measure = oneOf(c?.measure, MEASURES, "none");
    if (counts === "timer" && !time) counts = "tap";                       // a timer can only measure time
    if (counts.startsWith("tracker") && measure === "none") counts = "tap";
    if (counts !== "tap" && style === "yesNo") style = "goal";             // something measured has an amount
    return {
      label: clip(c?.label, 60), category: clip(c?.category, 30), unit: clip(c?.unit, 24) || "times", style,
      goal: amount(c?.goal, 1e6), every: amount(c?.every, 1e6), points: amount(c?.points, 50) || 1,
      counts, measure: counts.startsWith("tracker") ? measure : "none",
    };
  }).filter((c: any) => c.label);
  return { who: oneOf(raw?.who, WHO, who), title: clip(raw?.title, 60), about: clip(raw?.about, 280), checkins };
}

function cleanQuestions(raw: any) {
  return (Array.isArray(raw) ? raw : []).slice(0, 3).map((q: any) => ({
    ask: clip(q?.ask, 160),
    options: (Array.isArray(q?.options) ? q.options : []).map((o: unknown) => clip(o, 48)).filter(Boolean).slice(0, 5),
    many: q?.many === true,
  })).filter((q: any) => q.ask && q.options.length > 1);
}

async function askClaude(apiKey: string, content: string): Promise<any> {
  const resp = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "server-side-fallback-2026-07-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 8000,
      fallbacks: "default", // if a safety check stops it by mistake, another Claude model answers
      system: SYSTEM_PROMPT,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content }],
    }),
  });
  if (!resp.ok) {
    console.error("Anthropic create-chat error:", resp.status, (await resp.text().catch(() => "")).slice(0, 300));
    return { error: resp.status === 429 || resp.status === 529 ? "The AI is busy right now. Try again in a moment." : "Couldn't reach the AI." };
  }
  const data = await resp.json();
  console.log("create-chat", data?.model, data?.stop_reason, JSON.stringify(data?.usage ?? {}).slice(0, 300));
  if (data?.stop_reason !== "end_turn") return { stopped: String(data?.stop_reason) };
  try {
    return { reply: JSON.parse((data.content || []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("")) };
  } catch {
    return { stopped: "unreadable" };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const refusal = await refuseAiCall(req, "bright-api");
  if (refusal) return jsonResponse({ error: refusal.error }, refusal.status);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY secret is not set on this Edge Function.");
    return jsonResponse({ error: "AI isn't configured yet." }, 500);
  }

  let input: any = {};
  try { input = (await req.json()) || {}; } catch { /* handled below */ }
  const who = oneOf(input.who, WHO, "private");
  // Size limits on everything, so a large request can't run up the bill. The first thing they said
  // always stays in.
  const all = (Array.isArray(input.turns) ? input.turns : [])
    .map((t: any) => ({ role: t?.role === "user" ? "Them" : "You", text: clip(t?.text, 600) })).filter((t: any) => t.text);
  const turns = all.length > 30 ? [all[0], ...all.slice(-29)] : all;
  if (!turns.some((t: any) => t.role === "Them")) return jsonResponse({ error: "Say what you want to do first." }, 400);
  const build = cleanBuild(input.build, who);
  const rounds = Math.max(0, Math.floor(Number(input.rounds) || 0));

  const content = [
    `Who it's for right now: ${who}`,
    `Current setup: ${build.checkins.length ? JSON.stringify(build) : "nothing yet"}`,
    `Conversation:\n${turns.map((t: any) => `${t.role}: ${t.text}`).join("\n")}`,
    rounds >= MAX_ROUNDS ? "You have asked enough. Return no questions." : `Rounds of questions so far: ${rounds}.`,
  ].join("\n\n");

  try {
    let result = await askClaude(apiKey, content);
    if (result.stopped && result.stopped !== "refusal") result = await askClaude(apiKey, content); // a second try usually fits
    if (result.error) return jsonResponse({ error: result.error }, 502);
    const next = cleanBuild(result.reply, who);
    if (!next.checkins.length) return jsonResponse({ error: "The AI couldn't set that up. Try saying it another way." }, 502);
    return jsonResponse({
      say: clip(result.reply.say, 400),
      questions: rounds >= MAX_ROUNDS ? [] : cleanQuestions(result.reply.questions),
      build: next,
    });
  } catch (err: any) {
    console.error("create-chat failed:", err?.message);
    return jsonResponse({ error: "Couldn't reach the AI." }, 502);
  }
});
