// Pointwell — "Generate with AI" Edge Function.
// Calls the real Anthropic Claude API server-side so the API key NEVER touches the
// frontend or the (public) repo. The key is read from the Supabase secret
// ANTHROPIC_API_KEY (set in the dashboard: Edge Functions -> Secrets, or via the CLI).
//
// Uses a plain fetch to the Anthropic Messages API (no external dependency) so it
// deploys cleanly from the Supabase dashboard editor or the CLI. ../_shared/ai-guard.ts lets
// only signed-in people in, within a daily limit.
//
// Contract:
//   POST { goals, rewards, penalties, categories, strictness, targets, adjust, kind }
//   -> 200 { system: { title, category, description, explanation, rules: [...] } }
//   -> 4xx/5xx { error: "<clean, user-facing message>" }
//
// Each rule is the SIMPLE spec the app already consumes:
//   { label, category, unit, style: "goal"|"every"|"yesNo", goal, every, points, tier }
//   tier: "core"|"extra"|"bonus"|"penalty"  (penalty rules use negative points)

import { refuseAiCall } from "../_shared/ai-guard.ts";

const MODEL = "claude-haiku-4-5"; // cheapest current model — ideal for short rule generation
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SYSTEM_PROMPT = `You design "reward systems" for Pointwell, a daily habit/goal tracker. A reward system is a small set of scoring rules a person checks off each day to earn (or lose) points.

You will receive the user's goals, habits to reward, habits to discourage (penalties), categories, a strictness level, and optional numeric targets. Produce a focused, motivating system tailored to THEM — specific to their actual words, not generic.

RULE MODEL — every rule has:
- "label": short, specific name of the habit (e.g. "Deep work block", "10k steps").
- "category": a short grouping label.
- "unit": what is being measured (e.g. "minutes", "steps", "sessions", "pages", "times").
- "style": one of
    - "goal"  — hit a daily target once (use "goal" = the target amount).
    - "every" — earn points repeatedly per increment (use "goal" = daily target, "every" = the increment that earns points).
    - "yesNo" — simple did-it / didn't (set "goal" to 0).
- "goal": numeric daily target (0 for yesNo).
- "every": numeric increment for "every" style (0 otherwise).
- "points": points earned, a small number (0.5–3). For PENALTY rules use a NEGATIVE number.
- "tier": "core" (essential), "extra" (supporting), "bonus" (stretch), or "penalty".
- OPTIONAL "condition": for a "yesNo" rule, a short specific phrase for what counts as done (e.g. "do a 45-minute workout"). Omit when the label already says it.
- OPTIONAL "uncertain": true when you filled in a target or condition the user did NOT specify, so they should confirm it. Omit otherwise.
- OPTIONAL "suggestions": 1–4 short alternative phrasings for an uncertain "yesNo" condition. Omit when not needed.

GUIDELINES:
- 4–8 rules total. Lean toward "core" rules; add "extra"/"bonus" for depth.
- Respect strictness: "lenient" = fewer, easier rules and lower targets; "balanced" = moderate; "strict" = more rules, higher targets, and include penalties if any were given.
- Only include PENALTY rules (tier "penalty", negative points) if the user actually listed habits to discourage. For a penalty, "goal" is the minimum acceptable amount per day.
- Honor any numeric targets the user gave.
- Keep labels concrete and concise. No fluff.

OUTPUT: Respond with ONLY a single minified JSON object, no prose, no markdown code fences. Exact shape (the last three rule keys are OPTIONAL — include only when useful):
{"title":string,"category":string,"description":string,"explanation":string,"rules":[{"label":string,"category":string,"unit":string,"style":"goal"|"every"|"yesNo","goal":number,"every":number,"points":number,"tier":"core"|"extra"|"bonus"|"penalty","condition"?:string,"uncertain"?:boolean,"suggestions"?:string[]}]}
- "title": a short name for the system.
- "description": one sentence on what it rewards.
- "explanation": 1–2 sentences on why these rules, for the review screen.`;

// Refine mode — the user is editing an EXISTING system via a chat instruction.
const REFINE_SYSTEM_PROMPT = `You are SURGICALLY editing an EXISTING Pointwell reward system from the user's instruction. The CURRENT system JSON is the source of truth — it already reflects the user's own manual edits, so never discard them.

You receive the CURRENT system as JSON plus an instruction describing a change (e.g. "raise protein to 180g", "add a stretching rule", "make it stricter"). Make the SMALLEST edit that satisfies it:
- Echo back EVERY rule the instruction does NOT mention EXACTLY as given — identical label, category, unit, style, goal, every, points, tier (and any condition/uncertain/suggestions). Do not rename, re-point, re-target, reorder, reword, or drop them.
- Add a rule only if asked; modify only the specific rule(s) named; remove a rule only if explicitly asked to.
- NEVER regenerate a fresh or generic system, and NEVER replace the whole rule set. If the instruction is vague, make the minimal sensible change and keep everything else untouched.
- Keep title/category/description unless the instruction changes the focus.

Each rule keeps this shape:
- "label", "category", "unit" (what is measured).
- "style": "goal" (hit a daily target once), "every" (points per increment), or "yesNo" (did it / didn't, goal 0).
- "goal": numeric daily target (0 for yesNo). "every": increment for "every" style (0 otherwise).
- "points": small number 0.5–3; NEGATIVE for a penalty rule.
- "tier": "core" | "extra" | "bonus" | "penalty".
- OPTIONAL "condition"/"uncertain"/"suggestions" (as in generation) — preserve them on rules you do not change.

OUTPUT: Respond with ONLY a single minified JSON object — the FULL updated system — in this EXACT shape, no prose, no markdown code fences (the last three rule keys are OPTIONAL):
{"title":string,"category":string,"description":string,"explanation":string,"rules":[{"label":string,"category":string,"unit":string,"style":"goal"|"every"|"yesNo","goal":number,"every":number,"points":number,"tier":"core"|"extra"|"bonus"|"penalty","condition"?:string,"uncertain"?:boolean,"suggestions"?:string[]}]}
- Keep "title"/"category" unless the instruction changes the focus.
- "explanation": ONE short sentence stating what you just changed.`;

// Recap mode — write a short, warm "Yesterday, recapped" line from the user's OWN summary.
const RECAP_SYSTEM_PROMPT = `You write a SHORT daily recap of YESTERDAY for one Pointwell user, to greet them on their first app open today.

You receive a plain summary of what THEY did yesterday: the rules/habits they logged, the points they earned, their best current streak, and their leaderboard standing in a community (if any).

Write 1–2 warm, second-person sentences ("you …") that celebrate the day and weave in the concrete facts you were given — name the habits, the points, the streak length, and the community standing when present. Sound like an encouraging friend, not a report.

HARD RULES:
- Use ONLY the facts in the summary. Never invent numbers, habits, streaks, or rankings.
- No health, medical, diet, or weight advice of any kind. Just reflect what they did.
- Keep it under ~240 characters. No emojis except an optional single 🔥 when a streak is mentioned. No hashtags, no markdown, no quotes.
- Output ONLY the recap sentence(s) as plain text — nothing else.`;

// Brief mode — the two lines at the top of Today and the one over its short to-do list. The app works out the facts (and has its own
// plain wording for them); this only says them better. People arrive as {A}, {B}…, never by name.
const BRIEF_SYSTEM_PROMPT = `You write a few short lines for Pointwell, an app where friends check in on daily habits together. Two are for the home screen and should make the reader want to go and do the next thing. The others go in the box at the top of the feed, and should make them want to tell their friends about their day.

You receive facts about the reader's day. Never write anybody's name.

Write:
- "you": the reader's own day, spoken to them as "you". One or two short sentences, 90 characters at most.
  If they have done something today: sum up what they've done today and how much is left. Don't mention yesterday.
  If they haven't: sum up yesterday in one sentence containing the word "yesterday". Don't say what to start with: "next" is for that.
- "next": one sentence over the short list of what to do next, 80 characters at most. Say the thing worth noticing in it: a streak that continues today, something others have done already, one that moves them up in the standings, which one is the quick start. Speak only of what is still to do. The list is right below it, so don't read it out. Empty string if there is no list.
- "asks": four different lines for the feed's box, 70 characters at most each, built from "For the feed's box" only. Each one asks something they would enjoy answering in a sentence, about what they really did, and ends with a question mark.
  Make the four differ in kind: how it felt, what made it work, the story behind it, what comes next. Lead with whatever is marked first time, best or back after a break. Name the check-in or its amount in at least two.
  Good: "5 km done. What got you out the door?" "Back on the guitar. What did you play?" "Three in one day. Which one nearly didn't happen?"
  Bad, because anybody could be asked it: "How was your day?" "What's on your mind?" "Share your progress!"
  Bad, because it wasn't in the facts: a time of day, a place, a reason, a feeling you say they had.
  If nothing is done yet today, ask about the day ahead or the one thing named there. If they have posted already, ask for something they haven't told yet.

HARD RULES:
- Use ONLY the facts given. Never invent an amount, a habit, a streak or a place.
- Something marked "so far" isn't at its goal yet: never call it done.
- Plain, warm words, like a friend texting. No guilt, no pressure, no health, medical, diet or weight advice.
- No emojis, hashtags, markdown or quotation marks inside the lines.
- Output ONLY minified JSON, no prose and no code fences, exactly: {"you":"...","next":"...","asks":["...","...","...","..."]}`;

// Build the user turn for the brief: the app's facts → readable lines.
function buildBriefMessage(input: Record<string, unknown>): string {
  const b = (input.brief && typeof input.brief === "object" ? input.brief : {}) as Record<string, any>;
  const s = (v: unknown) => String(v ?? "").trim().slice(0, 60);
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const list = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 5).map(s).filter(Boolean).join(", ");
  const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, any>;
  const you = obj(b.you), today = obj(you.today), past = obj(you.yesterday);
  const lines = ["The reader today:"];
  lines.push(num(today.count) ? `- ${num(today.count)} logged: ${list(today.did)}. ${num(today.left) ? `${num(today.left)} not logged yet` : "Nothing left to log"}` : `- nothing yet, ${num(today.left)} to do`);
  if (!num(today.count)) {
    lines.push("The reader's yesterday:");
    lines.push(num(past.count) ? `- ${num(past.count)} check-ins done, among them: ${list(past.did)}` : "- no check-ins");
    if (num(past.place?.rank) >= 1) lines.push(`- came number ${num(past.place.rank)} in ${s(past.place.name)}`);
  }
  if (num(you.streak) > 1) lines.push(`- ${num(you.streak)} days in a row`);
  lines.push("The reader's list of what to do next, best first:");
  const next = (Array.isArray(b.next) ? b.next : []).slice(0, 6);
  next.forEach((n: any) => lines.push(`- ${s(n?.what)}${s(n?.why) ? `: ${s(n.why)}` : ""}`));
  if (!next.length) lines.push("- nothing");
  const ask = obj(b.ask), notes: Record<string, string> = { first: "first time ever", best: "their best in a month" };
  lines.push(`For the feed's box (${s(ask.day)}, ${["morning", "afternoon", "evening"][num(ask.part)] || "daytime"}):`);
  const did = (Array.isArray(ask.did) ? ask.did : []).slice(0, 5);
  did.forEach((d: any) => lines.push(`- did today: ${s(d?.what)}${s(d?.note) ? ` (${notes[s(d.note)] || `back after a break, first time ${s(d.note)}`})` : ""}`));
  if (!did.length) lines.push(`- nothing done yet today${s(ask.next) ? `, next on their list: ${s(ask.next)}` : ""}`);
  if (num(ask.streak) > 2) lines.push(`- ${num(ask.streak)} days in a row`);
  if (ask.posted === true) lines.push("- they have already posted today");
  return lines.join("\n");
}

const CHECKIN_SYSTEM_PROMPT = `You write the copy for a "Quick check-in" card in Pointwell, which asks a user about the habits they have NOT logged yet today so they can log with one tap.

You receive the world (group/system) name, the current hour (0-23), and a list of un-logged rules. Each rule has: id, label, unit, kind ("yesno" or "counter"), and usualHour (the hour they normally log it, or null).

Write ONE short question per rule, in that rule's OWN language:
- kind "yesno" → a yes/no question about doing it. e.g. label "Lifting" → "Did you lift today?"
- kind "counter" → ask the amount. e.g. label "Protein", unit "g" → "How much protein?"; label "Steps" → "How many steps?"

Also write an optional one-line "intro" ONLY if there is a genuinely useful observation (e.g. it is evening and they usually do one of these around now). If there is nothing meaningful to say, return an empty string for intro. Never invent a reason.

HARD RULES:
- Use ONLY the rules and facts given. Never invent habits, numbers, streaks, or amounts.
- No health, medical, diet, or weight advice. No pressure, guilt, or shaming — neutral and friendly.
- Each question under 60 characters. Intro under 70 characters. No emojis, no markdown, no quotes.
- Output ONLY minified JSON, no prose and no code fences, exactly:
{"intro":"...","q":{"<rule id>":"<question>"}}
- Include every rule id you were given as a key in "q".`;

// Build the user turn for the quick check-in: the un-logged rules → readable lines.
function buildCheckinMessage(input: Record<string, unknown>): string {
  const c = (input.checkin && typeof input.checkin === "object" ? input.checkin : {}) as Record<string, unknown>;
  const s = (v: unknown) => String(v ?? "").trim().slice(0, 60);
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  const rules = Array.isArray(c.rules) ? (c.rules as any[]).slice(0, 6) : [];
  const hour = num(c.hour);
  const lines = [
    `World: ${s(c.world) || "(unnamed)"}`,
    `Current hour (0-23): ${hour === null ? "unknown" : hour}`,
    "Un-logged rules:",
  ];
  rules.forEach((r) => {
    const usual = num(r?.usualHour);
    lines.push(
      `- id=${s(r?.id)} | label=${s(r?.label)} | unit=${s(r?.unit) || "(none)"} | kind=${s(r?.kind) === "yesno" ? "yesno" : "counter"}` +
      (usual === null ? "" : ` | usually logged around ${usual}:00`)
    );
  });
  return lines.join("\n");
}

// Build the user turn for a recap: yesterday's structured summary → readable lines.
function buildRecapMessage(input: Record<string, unknown>): string {
  const summary = (input.summary && typeof input.summary === "object" ? input.summary : {}) as Record<string, unknown>;
  const s = (v: unknown) => String(v ?? "").trim().slice(0, 120);
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rules = Array.isArray(summary.rules) ? (summary.rules as any[]).slice(0, 6) : [];
  const ruleText = rules.length
    ? rules.map((r) => `${s(r?.label)}${num(r?.points) ? ` (+${num(r.points)} pts)` : ""}`).join(", ")
    : "(nothing logged)";
  const lines = [
    `Habits logged yesterday: ${ruleText}`,
    `Total points earned yesterday: ${num(summary.totalPoints)}`,
  ];
  const streak = summary.streak && typeof summary.streak === "object" ? summary.streak as Record<string, unknown> : null;
  if (streak && num(streak.length) >= 2) lines.push(`Current streak: ${num(streak.length)} days${streak.name ? ` in ${s(streak.name)}` : ""}`);
  const standing = summary.standing && typeof summary.standing === "object" ? summary.standing as Record<string, unknown> : null;
  if (standing && num(standing.rank) >= 1) lines.push(`Leaderboard standing: #${num(standing.rank)}${standing.total ? ` of ${num(standing.total)}` : ""}${standing.name ? ` in ${s(standing.name)}` : ""}`);
  return lines.join("\n");
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function buildUserMessage(input: Record<string, unknown>): string {
  // Clamp every field — bounds the prompt size so a large body can't amplify API cost.
  const s = (v: unknown) => String(v ?? "").trim().slice(0, 600);
  const lines = [
    `Goals: ${s(input.goals) || "(not specified)"}`,
    `Habits to reward: ${s(input.rewards) || "(not specified)"}`,
    `Habits to discourage (penalties): ${s(input.penalties) || "(none)"}`,
    `Categories / focus: ${s(input.categories) || "(not specified)"}`,
    `Strictness: ${s(input.strictness) || "balanced"}`,
    `Targets: ${s(input.targets) || "(none)"}`,
  ];
  const adjust = s(input.adjust);
  if (adjust) lines.push(`Adjustments to apply this time: ${adjust}.`);
  const kind = s(input.kind);
  if (kind === "community") {
    lines.unshift("This system is for a COMMUNITY of people working toward a shared goal — keep rules fair and broadly applicable.");
  }
  return lines.join("\n");
}

// Build the user turn for a refine request: current system + recent chat + instruction.
function buildRefineMessage(input: Record<string, unknown>): string {
  let currentJson = "{}";
  try { currentJson = JSON.stringify(input.current ?? {}).slice(0, 6000); } catch { currentJson = "{}"; }
  const instruction = String(input.instruction ?? "").trim().slice(0, 600) || "(no change requested)";
  const history = Array.isArray(input.history) ? (input.history as any[]).slice(-6) : [];
  const histText = history
    .map((m) => `${String(m?.role) === "user" ? "User" : "Assistant"}: ${String(m?.text ?? "").slice(0, 300)}`)
    .join("\n");
  const lines = [`Current system (JSON):\n${currentJson}`];
  if (String(input.kind ?? "") === "community") {
    lines.push("This system is for a COMMUNITY of people working toward a shared goal — keep any new or changed rules fair and broadly applicable.");
  }
  if (histText) lines.push(`Recent conversation:\n${histText}`);
  lines.push(`Apply this change and return the FULL updated system as JSON:\n${instruction}`);
  return lines.join("\n\n");
}

// Defensive: pull the JSON object out of the model's text even if it wrapped it in
// prose or markdown code fences.
function extractJson(text: string): any | null {
  if (!text) return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
}

function messageForStatus(status: number): string {
  if (status === 401 || status === 403) return "AI is temporarily unavailable.";
  if (status === 429) return "The AI is busy right now — try again in a moment.";
  if (status === 400) return "The AI couldn't process that request.";
  return "Couldn't reach the AI service. Please try again.";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  // Signed-in people only, within their daily limit.
  const refusal = await refuseAiCall(req, "bright-api");
  if (refusal) return jsonResponse({ error: refusal.error }, refusal.status);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    console.error("ANTHROPIC_API_KEY secret is not set on this Edge Function.");
    return jsonResponse({ error: "AI isn't configured yet." }, 500);
  }

  let input: Record<string, unknown> = {};
  try {
    input = (await req.json()) || {};
  } catch {
    input = {};
  }

  // Brief mode — the lines on Today, as { you, next }. It arrives as a recap
  // with a brief in it, so an older copy of this function answers cheaply instead of building a goal.
  if (String(input.mode ?? "") === "recap" && input.brief) {
    try {
      const resp = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 420,
          system: BRIEF_SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildBriefMessage(input) }],
        }),
      });
      if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        console.error("Anthropic brief error:", resp.status, detail.slice(0, 300));
        return jsonResponse({ error: messageForStatus(resp.status) }, 502);
      }
      const data = await resp.json();
      const text = (data?.content || []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("").trim();
      let parsed: any = null;
      try { parsed = JSON.parse(text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim()); } catch { parsed = null; }
      // A line that runs long isn't cut in half; the app uses its own wording instead.
      const line = (v: unknown) => typeof v === "string" && v.trim().length <= 130 ? v.trim() : "";
      if (!parsed || typeof parsed !== "object") return jsonResponse({ error: "The AI returned an unexpected response." }, 502);
      const asks = (Array.isArray(parsed.asks) ? parsed.asks : []).map(line).filter((a: string) => a && a.length <= 90).slice(0, 4);
      return jsonResponse({ brief: { you: line(parsed.you), next: line(parsed.next), asks } }, 200);
    } catch (err: any) {
      console.error("brief failed:", err?.message);
      return jsonResponse({ error: "Couldn't reach the AI service. Please try again." }, 502);
    }
  }

  // Recap mode — return a short prose recap of yesterday (plain text, NOT a system JSON).
  // Handled first so the normal generate/refine path below is completely untouched.
  if (String(input.mode ?? "") === "recap") {
    try {
      const resp = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 200,
          system: RECAP_SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildRecapMessage(input) }],
        }),
      });
      if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        console.error("Anthropic recap error:", resp.status, detail.slice(0, 300));
        return jsonResponse({ error: messageForStatus(resp.status) }, 502);
      }
      const data = await resp.json();
      const recap = (data?.content || []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("").trim();
      if (!recap) return jsonResponse({ error: "The AI returned an unexpected response." }, 502);
      return jsonResponse({ recap: recap.slice(0, 400) }, 200);
    } catch (err: any) {
      console.error("recap failed:", err?.message);
      return jsonResponse({ error: "Couldn't reach the AI service. Please try again." }, 502);
    }
  }

  // Check-in mode — return the quick check-in COPY as JSON ({ intro, q }). Which rules to ask
  // about is decided on the client; this only phrases them. Kept beside recap so the normal
  // generate/refine path below is untouched.
  if (String(input.mode ?? "") === "checkin") {
    try {
      const resp = await fetch(ANTHROPIC_URL, {
        method: "POST",
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 400,
          system: CHECKIN_SYSTEM_PROMPT,
          messages: [{ role: "user", content: buildCheckinMessage(input) }],
        }),
      });
      if (!resp.ok) {
        const detail = await resp.text().catch(() => "");
        console.error("Anthropic checkin error:", resp.status, detail.slice(0, 300));
        return jsonResponse({ error: messageForStatus(resp.status) }, 502);
      }
      const data = await resp.json();
      const text = (data?.content || []).filter((b: any) => b?.type === "text").map((b: any) => b.text).join("").trim();
      // Tolerate a stray code fence around the JSON.
      const cleaned = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      let parsed: any = null;
      try { parsed = JSON.parse(cleaned); } catch { parsed = null; }
      if (!parsed || typeof parsed !== "object" || !parsed.q || typeof parsed.q !== "object") {
        return jsonResponse({ error: "The AI returned an unexpected response." }, 502);
      }
      // Whitelist to the rule ids we asked about; clamp every string.
      const asked = Array.isArray((input.checkin as any)?.rules) ? (input.checkin as any).rules : [];
      const q: Record<string, string> = {};
      asked.forEach((r: any) => {
        const id = String(r?.id ?? "");
        const v = parsed.q[id];
        if (id && typeof v === "string" && v.trim()) q[id] = v.trim().slice(0, 90);
      });
      const intro = typeof parsed.intro === "string" ? parsed.intro.trim().slice(0, 100) : "";
      return jsonResponse({ copy: { intro, q } }, 200);
    } catch (err: any) {
      console.error("checkin failed:", err?.message);
      return jsonResponse({ error: "Couldn't reach the AI service. Please try again." }, 502);
    }
  }

  // Two modes, ONE function/path/key: "refine" edits an existing system from a chat
  // instruction; anything else generates a fresh system from the form inputs.
  const isRefine = String(input.mode ?? "") === "refine";
  const systemPrompt = isRefine ? REFINE_SYSTEM_PROMPT : SYSTEM_PROMPT;
  const userContent = isRefine ? buildRefineMessage(input) : buildUserMessage(input);

  try {
    const resp = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        system: systemPrompt,
        messages: [{ role: "user", content: userContent }],
      }),
    });

    if (!resp.ok) {
      const detail = await resp.text().catch(() => "");
      console.error("Anthropic error:", resp.status, detail.slice(0, 300));
      return jsonResponse({ error: messageForStatus(resp.status) }, 502);
    }

    const data = await resp.json();
    const text = (data?.content || [])
      .filter((b: any) => b?.type === "text")
      .map((b: any) => b.text)
      .join("");

    const parsed = extractJson(text);
    if (!parsed || !Array.isArray(parsed.rules) || parsed.rules.length === 0) {
      return jsonResponse({ error: "The AI returned an unexpected response. Please try again." }, 502);
    }
    return jsonResponse({ system: parsed }, 200);
  } catch (err: any) {
    console.error("generate-rules failed:", err?.message);
    return jsonResponse({ error: "Couldn't reach the AI service. Please try again." }, 502);
  }
});
