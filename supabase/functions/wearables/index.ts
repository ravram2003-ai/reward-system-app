// Pointwell — Wearables connector (Supabase Edge Function, Deno).
//
// The ONE secure place that holds the OAuth client secrets and user tokens. The
// static browser app never sees a token; it only calls these JSON actions:
//
//   { action: "authorize",  provider, redirect_uri }  -> { url }          (start OAuth)
//   { action: "callback",   code, state, redirect_uri} -> { provider }    (finish OAuth)
//   { action: "sync",       provider? }                -> { providers:{…}} (live metrics)
//   { action: "status" }                               -> { connections:[…] }
//   { action: "disconnect", provider }                 -> { disconnected }
//
// Providers:
//   "google-health"  Google Health API (the replacement for the now-closed Fitbit
//                    Web API) — this is how Fitbit data reaches the web app.
//   "whoop"          WHOOP API v2.
//
// Every call must carry the signed-in user's Supabase JWT in the Authorization
// header; the function resolves it to a user id and scopes all DB access to that
// user. Tokens are read/written with the service-role key (RLS is bypassed); the
// tables themselves are locked to client roles (see supabase/wearables.sql).
//
// Required function secrets (set with `supabase secrets set …`):
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   (from the Google Cloud OAuth client)
//   WHOOP_CLIENT_ID  / WHOOP_CLIENT_SECRET    (optional — only if using Whoop)
//   WEARABLE_ALLOWED_REDIRECTS                (optional CSV; localhost + *.github.io
//                                              are allowed by default)
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected by the
// platform automatically.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Provider = "google-health" | "whoop";

interface ProviderConfig {
  envPrefix: string;             // GOOGLE / WHOOP → {PREFIX}_CLIENT_ID / _SECRET
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  secretStyle: "body" | "basic"; // where the client_secret goes at the token endpoint
  extraAuthParams?: Record<string, string>; // provider-specific authorize params
  refreshScope?: string;         // scope value to resend on token refresh, if needed
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  "google-health": {
    envPrefix: "GOOGLE",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: [
      "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
      "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
      "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
    ].join(" "),
    secretStyle: "body",
    // access_type=offline + prompt=consent are what make Google return a refresh_token.
    extraAuthParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  },
  whoop: {
    envPrefix: "WHOOP",
    authorizeUrl: "https://api.prod.whoop.com/oauth/oauth2/auth",
    tokenUrl: "https://api.prod.whoop.com/oauth/oauth2/token",
    scope: "read:recovery read:sleep read:cycles read:workout read:profile offline",
    secretStyle: "body",
    refreshScope: "offline",
  },
};

const GOOGLE_HEALTH_API = "https://health.googleapis.com/v4";
const WHOOP_API = "https://api.prod.whoop.com/developer/v2";

function isProvider(p: string): p is Provider {
  return p === "google-health" || p === "whoop";
}
function clientId(p: Provider): string { return env(`${PROVIDERS[p].envPrefix}_CLIENT_ID`); }
function clientSecret(p: Provider): string { return env(`${PROVIDERS[p].envPrefix}_CLIENT_SECRET`); }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}
function env(name: string): string {
  return Deno.env.get(name) ?? "";
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomToken(byteLen = 24): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

// ── redirect allow-list (prevents the connector being used as an open redirect) ─
function allowedRedirect(uri: string): boolean {
  if (!uri) return false;
  const extra = env("WEARABLE_ALLOWED_REDIRECTS").split(",").map((s) => s.trim()).filter(Boolean);
  let host: URL;
  try { host = new URL(uri); } catch { return false; }
  const isLocal = host.hostname === "127.0.0.1" || host.hostname === "localhost";
  const isPages = host.hostname.endsWith(".github.io");
  if ((isLocal || isPages) && (host.protocol === "http:" || host.protocol === "https:")) return true;
  return extra.some((allowed) => uri === allowed || uri.startsWith(allowed));
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function put(out: Record<string, number>, key: string, value: number | null) {
  if (value !== null && Number.isFinite(value)) out[key] = Math.round(value * 100) / 100;
}
// First finite number found anywhere inside a small object (used to read a single
// aggregated value like {count_sum: 8500} without hard-coding every field spelling).
function deepNum(obj: unknown, depth = 4): number | null {
  if (obj == null || depth < 0) return null;
  if (typeof obj === "number") return Number.isFinite(obj) ? obj : null;
  if (typeof obj === "string") { const n = Number(obj); return Number.isFinite(n) ? n : null; }
  if (typeof obj === "object") {
    for (const v of Object.values(obj as Record<string, unknown>)) {
      const n = deepNum(v, depth - 1);
      if (n !== null) return n;
    }
  }
  return null;
}

// Keys that hold timestamps, not metric values — skip them when scanning a point
// for "the number" so we never mistake a year/month/day for the measurement.
const TIME_KEYS = new Set([
  "year", "month", "day", "hours", "minutes", "seconds", "nanos",
  "civilStartTime", "civilEndTime", "startTime", "endTime", "time", "timeZone",
  "createTime", "updateTime", "modifyTime",
]);
// First finite number found anywhere inside `obj`, ignoring timestamp-ish keys.
function deepNumExcluding(obj: unknown, depth = 5): number | null {
  if (obj == null || depth < 0) return null;
  if (typeof obj === "number") return Number.isFinite(obj) ? obj : null;
  if (typeof obj === "string") { const n = Number(obj); return Number.isFinite(n) ? n : null; }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (TIME_KEYS.has(k)) continue;
      const n = deepNumExcluding(v, depth - 1);
      if (n !== null) return n;
    }
  }
  return null;
}
// Find a number stored under a specific key name, anywhere in a nested object.
function findNumberByKey(obj: unknown, name: string, depth = 6): number | null {
  if (obj == null || depth < 0 || typeof obj !== "object") return null;
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k === name) {
      const direct = num(v);
      if (direct !== null) return direct;
      const dug = deepNum(v);
      if (dug !== null) return dug;
    }
    const nested = findNumberByKey(v, name, depth - 1);
    if (nested !== null) return nested;
  }
  return null;
}

// ── token exchange / refresh ─────────────────────────────────────────────────
interface Tokens {
  access_token: string;
  refresh_token: string | null;
  token_type: string | null;
  scope: string | null;
  expires_at: string | null;
}

function tokenRequest(provider: Provider, params: URLSearchParams): Request {
  const cfg = PROVIDERS[provider];
  const id = clientId(provider);
  const secret = clientSecret(provider);
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
  params.set("client_id", id);
  if (cfg.secretStyle === "basic" && secret) {
    headers["Authorization"] = "Basic " + btoa(`${id}:${secret}`);
  } else if (secret) {
    params.set("client_secret", secret); // "body" style (Google + Whoop)
  }
  return new Request(cfg.tokenUrl, { method: "POST", headers, body: params.toString() });
}

async function parseTokens(resp: Response): Promise<Tokens> {
  const data = await resp.json();
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || data.errors?.[0]?.message || `token request failed (${resp.status})`);
  }
  const expiresIn = num(data.expires_in);
  const expiresAt = expiresIn !== null ? new Date(Date.now() + (expiresIn - 60) * 1000).toISOString() : null;
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token ?? null,
    token_type: data.token_type ?? null,
    scope: data.scope ?? null,
    expires_at: expiresAt,
  };
}

async function exchangeCode(provider: Provider, code: string, redirectUri: string): Promise<Tokens> {
  const params = new URLSearchParams();
  params.set("grant_type", "authorization_code");
  params.set("code", code);
  params.set("redirect_uri", redirectUri);
  return parseTokens(await fetch(tokenRequest(provider, params)));
}

async function refreshTokens(provider: Provider, refreshToken: string): Promise<Tokens> {
  const params = new URLSearchParams();
  params.set("grant_type", "refresh_token");
  params.set("refresh_token", refreshToken);
  const refreshScope = PROVIDERS[provider].refreshScope;
  if (refreshScope) params.set("scope", refreshScope);
  const tokens = await parseTokens(await fetch(tokenRequest(provider, params)));
  if (!tokens.refresh_token) tokens.refresh_token = refreshToken; // Google omits it on refresh
  return tokens;
}

// ── provider data fetch → normalized metrics ─────────────────────────────────
async function getJson(url: string, token: string): Promise<any | null> {
  try {
    const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

// Google Health API helpers -----------------------------------------------------
// "active-energy-burned" -> "activeEnergyBurned" (the per-point payload key)
function camelKey(dataType: string): string {
  return dataType.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}
function googleList(dataType: string, token: string, pageSize = 10): Promise<any | null> {
  return getJson(`${GOOGLE_HEALTH_API}/users/me/dataTypes/${dataType}/dataPoints?pageSize=${pageSize}`, token);
}
// Sortable timestamp for a data point (handles ISO strings and civil-time objects).
function pointTime(p: any): number {
  const t = p?.endTime || p?.startTime || p?.civilEndTime || p?.civilStartTime;
  if (!t) return 0;
  if (typeof t === "string") { const d = Date.parse(t); return Number.isFinite(d) ? d : 0; }
  const y = num(t.year) ?? 0, mo = num(t.month) ?? 1, d = num(t.day) ?? 1;
  const h = num(t.hours) ?? 0, mi = num(t.minutes) ?? 0, s = num(t.seconds) ?? 0;
  return Date.UTC(y, mo - 1, d, h, mi, s);
}
// The civil calendar day (YYYYMMDD, the user's local day) a data point belongs to.
// Google nests the timestamp under the metric (e.g. steps.interval.civilEndTime.date),
// so we recursively find the first google.type.Date {year,month,day} inside the point.
function pointDayKey(obj: any, depth = 8): number {
  if (obj == null || depth < 0 || typeof obj !== "object") return 0;
  const y = num(obj.year), mo = num(obj.month), d = num(obj.day);
  if (y && mo && d) return y * 10000 + mo * 100 + d;
  for (const v of Object.values(obj)) {
    const k = pointDayKey(v, depth - 1);
    if (k) return k;
  }
  return 0;
}
// The user's own calendar day (YYYYMMDD) of a moment, from its UTC offset: "-14400s" (Google)
// or "-05:00" / "Z" (Whoop). 0 when unknown.
function localDay(iso: unknown, offset: unknown): number {
  const t = Date.parse(String(iso ?? ""));
  if (!Number.isFinite(t)) return 0;
  const secs = /^(-?\d+)(?:\.\d+)?s$/.exec(String(offset ?? ""));
  const hhmm = /^([+-])(\d\d):?(\d\d)$/.exec(String(offset ?? ""));
  const shift = secs ? Number(secs[1]) : hhmm ? (hhmm[1] === "-" ? -1 : 1) * (Number(hhmm[2]) * 3600 + Number(hhmm[3]) * 60) : 0;
  const d = new Date(t + shift * 1000);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}
// Typed in by hand in the tracker's own app, so not something a device measured.
const typedIn = (p: any) => p?.dataSource?.recordingMethod === "MANUAL";
// The numeric measurement inside a metric object, ignoring the nested timestamp `interval`:
// steps {count:"81", interval:{…}} -> 81, activeEnergyBurned {kcal:3.9, interval:{…}} -> 3.9.
function metricValue(point: any, key: string): number | null {
  const m = point?.[key];
  if (m == null) return null;
  if (typeof m !== "object") return num(m);
  for (const [k, v] of Object.entries(m)) {
    if (k === "interval") continue;
    const n = num(v);
    if (n !== null) return n;
  }
  return deepNumExcluding(m);
}
// Daily total from the LIST endpoint (the dailyRollUp endpoint rejects every range we send
// with INVALID_ROLLUP_QUERY_DURATION). Points come back newest-first; we take the most
// recent day present and sum every point on it. pageSize 10000 (the documented max) covers
// a full day of per-minute points, so no pagination is needed. Steps + active calories.
// Two devices (a watch and a phone, or an Apple Watch through the Google Health app) report the
// same walk twice, so each device is added up on its own and the highest one counts.
// Also stores which day the total belongs to, as `<metric>-day`.
async function putGoogleDailyTotal(out: Record<string, number>, metric: string, dataType: string, token: string) {
  const list = await googleList(dataType, token, 10000);
  const pts = (Array.isArray(list?.dataPoints) ? list.dataPoints : []).filter((p: any) => !typedIn(p));
  const key = camelKey(dataType);
  let maxDay = 0;
  for (const p of pts) { const d = pointDayKey(p); if (d > maxDay) maxDay = d; }
  if (!maxDay) return;
  const byDevice: Record<string, number> = {};
  for (const p of pts) {
    if (pointDayKey(p) !== maxDay) continue;
    const v = metricValue(p, key);
    const from = p.dataSource || {};
    const device = [from.platform, from.device?.displayName, from.application?.packageName].join("|");
    if (v !== null) byDevice[device] = (byDevice[device] || 0) + v;
  }
  const totals = Object.values(byDevice);
  if (!totals.length) return;
  put(out, metric, Math.max(...totals));
  put(out, `${metric}-day`, maxDay);
}
// Most recent list data point that carries `key` (e.g. "sleep", "heartRate"),
// chosen by timestamp so it's robust to ascending/descending result ordering.
function latestListPoint(list: any, key: string): any | null {
  const pts = list?.dataPoints;
  if (!Array.isArray(pts) || !pts.length) return null;
  const withKey = pts.filter((p: any) => p?.[key]);
  const pool = withKey.length ? withKey : pts;
  let best = pool[0], bestT = pointTime(pool[0]);
  for (const p of pool) { const t = pointTime(p); if (t >= bestT) { bestT = t; best = p; } }
  return best;
}

async function fetchGoogleHealth(token: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  // Steps — sum today's list points (the dailyRollUp endpoint rejects every range we send
  // with INVALID_ROLLUP_QUERY_DURATION, so we use the list endpoint like RHR does).
  await putGoogleDailyTotal(out, "steps", "steps", token);
  // Active calories — same approach.
  await putGoogleDailyTotal(out, "active-calories", "active-energy-burned", token);
  // Sleep — the longest session of the newest day you woke up on, so a nap never replaces the
  // night. `sleep-day` is that day: one night counts once, on the day it belongs to.
  // summary.minutesAsleep is an int64 string.
  // (Requires the googlehealth.sleep.readonly scope — reconnect after it was added.)
  const sleepRaw = await googleList("sleep", token, 25);
  const nights = (Array.isArray(sleepRaw?.dataPoints) ? sleepRaw.dataPoints : [])
    .filter((p: any) => p?.sleep && !typedIn(p))
    .map((p: any) => ({
      mins: num(p.sleep.summary?.minutesAsleep) ?? 0,
      day: localDay(p.sleep.interval?.endTime, p.sleep.interval?.endUtcOffset),
    }))
    .filter((n: any) => n.mins > 0)
    .sort((a: any, b: any) => b.day - a.day || b.mins - a.mins);
  if (nights.length) {
    put(out, "sleep-hours", nights[0].mins / 60);
    put(out, "sleep-day", nights[0].day || null);
  }
  // Resting heart rate — newest heart-rate sample (proxy).
  const hrRaw = await googleList("heart-rate", token, 1);
  const hrPt = latestListPoint(hrRaw, "heartRate");
  let bpm = num(hrPt?.heartRate?.beatsPerMinute);
  if (bpm === null) bpm = findNumberByKey(hrPt, "beatsPerMinute");
  put(out, "resting-heart-rate", bpm);
  return out;
}

// "RUNNING" / "running_treadmill" → "Running" (best-effort friendly workout name).
function prettyWorkout(v: unknown): string {
  if (typeof v !== "string") return "";
  const s = v.trim().replace(/[_-]+/g, " ").toLowerCase();
  return s ? s.replace(/\b\w/g, (c) => c.toUpperCase()) : "";
}
// First plausible workout type/name string found inside a session object.
function workoutType(session: any, depth = 4): string {
  if (session == null || depth < 0 || typeof session !== "object") return "";
  for (const k of ["activityType", "exerciseType", "workoutType", "type", "activity", "name", "title"]) {
    const pretty = prettyWorkout((session as any)[k]);
    if (pretty) return pretty;
  }
  for (const v of Object.values(session)) {
    if (v && typeof v === "object") { const t = workoutType(v, depth - 1); if (t) return t; }
  }
  return "";
}
// An ISO timestamp found anywhere inside the point, preferring the given keys.
function findIso(obj: any, prefer: string[], depth = 5): string | null {
  if (obj == null || depth < 0 || typeof obj !== "object") return null;
  for (const k of prefer) {
    const v = (obj as any)[k];
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v;
  }
  for (const v of Object.values(obj)) { const r = findIso(v, prefer, depth - 1); if (r) return r; }
  return null;
}
// Recent Fitbit exercise/workout sessions via the Google Health "exercise-session" data
// type. Returns a normalized contract the client consumes — { id, type, durationMinutes,
// calories, startTime } — so the client never depends on Google's raw shape. Logs the raw
// response ("[wearables] workouts …") to verify the shape, exactly like steps/sleep.
async function fetchGoogleWorkouts(token: string): Promise<any[]> {
  const list = await googleList("exercise-session", token, 25);
  console.log(`[wearables] workouts raw: ${JSON.stringify(list).slice(0, 1000)}`);
  const pts: any[] = Array.isArray(list?.dataPoints) ? list.dataPoints : [];
  const workouts = pts.map((p: any, i: number) => {
    const session = p?.exerciseSession || p;
    const start = findIso(p, ["startTime", "civilStartTime"]);
    const end = findIso(p, ["endTime", "civilEndTime"]);
    let durationMinutes: number | null = null;
    if (start && end) {
      const ms = Date.parse(end) - Date.parse(start);
      if (Number.isFinite(ms) && ms > 0) durationMinutes = Math.round(ms / 60000);
    }
    if (durationMinutes === null) {
      const secs = findNumberByKey(session, "durationSeconds") ?? findNumberByKey(session, "activeDurationSeconds");
      if (secs !== null) durationMinutes = Math.round(secs / 60);
    }
    const calories = findNumberByKey(session, "kcal") ?? findNumberByKey(session, "calories") ?? findNumberByKey(session, "activeKilocalories");
    return {
      id: String(p?.name || session?.id || start || `workout-${i}`),
      type: workoutType(session) || "Workout",
      durationMinutes: durationMinutes ?? 0,
      calories: calories !== null ? Math.round(calories) : null,
      startTime: start,
    };
  }).filter((w: any) => w.startTime || w.durationMinutes);
  return workouts;
}

async function fetchWhoop(token: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const recovery = await getJson(`${WHOOP_API}/recovery?limit=1`, token);
  const rScore = recovery?.records?.[0]?.score;
  if (rScore) {
    put(out, "recovery", num(rScore.recovery_score));
    put(out, "resting-heart-rate", num(rScore.resting_heart_rate));
    put(out, "hrv", num(rScore.hrv_rmssd_milli));
  }
  const sleep = await getJson(`${WHOOP_API}/activity/sleep?limit=5`, token);   // newest first
  const night = (sleep?.records || []).find((r: any) => r?.score && !r.nap);
  const sScore = night?.score;
  if (sScore) {
    const st = sScore.stage_summary || {};
    const asleepMilli = (num(st.total_light_sleep_time_milli) ?? 0)
      + (num(st.total_slow_wave_sleep_time_milli) ?? 0)
      + (num(st.total_rem_sleep_time_milli) ?? 0);
    if (asleepMilli > 0) put(out, "sleep-hours", asleepMilli / 3600000);
    put(out, "sleep-performance", num(sScore.sleep_performance_percentage));
    put(out, "sleep-day", localDay(night.end, night.timezone_offset) || null);
  }
  const cycle = await getJson(`${WHOOP_API}/cycle?limit=1`, token);
  const cScore = cycle?.records?.[0]?.score;
  if (cScore) {
    put(out, "strain", num(cScore.strain));
    const kj = num(cScore.kilojoule);
    put(out, "calories", kj !== null ? kj / 4.184 : null);
  }
  return out;
}

function fetchMetrics(provider: Provider, token: string): Promise<Record<string, number>> {
  return provider === "google-health" ? fetchGoogleHealth(token) : fetchWhoop(token);
}

// ── main handler ─────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("Method not allowed.", 405);

  const supabaseUrl = env("SUPABASE_URL");
  const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = env("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceKey) return fail("Connector is missing Supabase configuration.", 500);

  // Resolve the caller from their JWT (no server session — pass the token explicitly).
  const authHeader = req.headers.get("Authorization") || "";
  const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!jwt) return fail("Sign in to connect a device.", 401);
  const authClient = createClient(supabaseUrl, anonKey);
  const { data: userData } = await authClient.auth.getUser(jwt);
  const user = userData?.user;
  if (!user) return fail("Sign in to connect a device.", 401);

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  let body: any = {};
  try { body = await req.json(); } catch { /* empty body ok for status */ }
  const action = String(body.action || "");

  try {
    if (action === "authorize") {
      const provider = String(body.provider || "");
      if (!isProvider(provider)) return fail("Unknown provider.");
      if (!clientId(provider)) return fail(`${provider} is not configured on the server yet.`, 500);
      const redirectUri = String(body.redirect_uri || "");
      if (!allowedRedirect(redirectUri)) return fail("Redirect URL is not allowed.");

      const cfg = PROVIDERS[provider];
      const state = randomToken(24);

      await db.from("wearable_oauth_states")
        .delete().lt("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
      const ins = await db.from("wearable_oauth_states").insert({
        state, user_id: user.id, provider, code_verifier: null, redirect_uri: redirectUri,
      });
      if (ins.error) return fail("Could not start the connection.", 500);

      const url = new URL(cfg.authorizeUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId(provider));
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("scope", cfg.scope);
      url.searchParams.set("state", state);
      for (const [k, v] of Object.entries(cfg.extraAuthParams || {})) url.searchParams.set(k, v);
      return json({ url: url.toString() });
    }

    if (action === "callback") {
      const code = String(body.code || "");
      const state = String(body.state || "");
      if (!code || !state) return fail("Missing authorization code.");
      const stateRow = await db.from("wearable_oauth_states")
        .select("*").eq("state", state).eq("user_id", user.id).maybeSingle();
      if (stateRow.error || !stateRow.data) return fail("This connection link has expired. Please try again.");
      const provider = stateRow.data.provider as Provider;
      if (!isProvider(provider)) return fail("Unknown provider.");
      const redirectUri = stateRow.data.redirect_uri || String(body.redirect_uri || "");

      const tokens = await exchangeCode(provider, code, redirectUri);
      const up = await db.from("wearable_connections").upsert({
        user_id: user.id,
        provider,
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        token_type: tokens.token_type,
        scope: tokens.scope ?? PROVIDERS[provider].scope,
        expires_at: tokens.expires_at,
      }, { onConflict: "user_id,provider" });
      if (up.error) return fail("Connected, but couldn't save the connection.", 500);
      await db.from("wearable_oauth_states").delete().eq("state", state);
      return json({ provider, connected: true });
    }

    if (action === "sync") {
      const only = body.provider ? [String(body.provider)] : null;
      const conns = await db.from("wearable_connections").select("*").eq("user_id", user.id);
      if (conns.error) return fail("Could not read your connections.", 500);
      const providers: Record<string, unknown> = {};
      for (const conn of conns.data || []) {
        if (only && !only.includes(conn.provider)) continue;
        if (!isProvider(conn.provider)) continue;
        const provider = conn.provider as Provider;
        let accessToken = conn.access_token as string;
        const expired = !accessToken || (conn.expires_at && Date.parse(conn.expires_at) <= Date.now() + 60000);
        if (expired) {
          if (!conn.refresh_token) { providers[provider] = { error: "reconnect" }; continue; }
          try {
            const refreshed = await refreshTokens(provider, conn.refresh_token);
            accessToken = refreshed.access_token;
            await db.from("wearable_connections").update({
              access_token: refreshed.access_token,
              refresh_token: refreshed.refresh_token,
              expires_at: refreshed.expires_at,
              scope: refreshed.scope ?? conn.scope,
            }).eq("user_id", user.id).eq("provider", provider);
          } catch {
            providers[provider] = { error: "reconnect" };
            continue;
          }
        }
        const metrics = await fetchMetrics(provider, accessToken);
        // Google Health also exposes exercise/workout sessions — fetch them so the client
        // can detect new ones and prompt to log. Workouts ride alongside metrics (not in
        // last_metrics, which is numeric-only) in the sync response.
        let workouts: any[] = [];
        if (provider === "google-health") workouts = await fetchGoogleWorkouts(accessToken);
        const syncedAt = new Date().toISOString();
        await db.from("wearable_connections")
          .update({ last_metrics: metrics, last_synced_at: syncedAt })
          .eq("user_id", user.id).eq("provider", provider);
        providers[provider] = { metrics, last_synced_at: syncedAt, workouts };
      }
      return json({ providers });
    }

    if (action === "status") {
      const conns = await db.from("wearable_connections")
        .select("provider, scope, last_synced_at, last_metrics").eq("user_id", user.id);
      if (conns.error) return fail("Could not read your connections.", 500);
      return json({
        connections: (conns.data || []).map((c) => ({
          provider: c.provider,
          connected: true,
          scope: c.scope,
          last_synced_at: c.last_synced_at,
          last_metrics: c.last_metrics || {},
        })),
      });
    }

    if (action === "disconnect") {
      const provider = String(body.provider || "");
      if (!provider) return fail("Missing provider.");
      const del = await db.from("wearable_connections")
        .delete().eq("user_id", user.id).eq("provider", provider);
      if (del.error) return fail("Could not disconnect.", 500);
      return json({ provider, disconnected: true });
    }

    return fail("Unknown action.");
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Unexpected connector error.", 500);
  }
});
