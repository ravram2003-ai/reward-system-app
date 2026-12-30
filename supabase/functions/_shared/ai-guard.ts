// Pointwell — the one check every AI Edge Function runs before it spends AI credits.
//
// Supabase's own `verify_jwt` is not enough: the public anon key in the web app is a valid
// JWT too. So this asks Supabase Auth who the caller is (the anon key belongs to nobody) and
// then counts the call against that person's daily limit in the database
// (supabase/ai-usage-limits.sql, which must be run before the functions are deployed).
//
// Returns null when the call may go ahead, or what to answer instead:
//   401 not signed in · 429 today's limit reached · 503 couldn't check (never spends)
//
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected by the platform.

export interface AiRefusal { status: number; error: string }

export async function refuseAiCall(req: Request, feature: string): Promise<AiRefusal | null> {
  const signIn = { status: 401, error: "Sign in to use AI." };
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return signIn;

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    const who = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    });
    if (who.status === 429 || who.status >= 500) throw new Error(`auth answered ${who.status}`);
    const user = who.ok ? await who.json() : null;
    if (!user?.id || user.is_anonymous) return signIn;

    const counted = await fetch(`${url}/rest/v1/rpc/use_ai_call`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "content-type": "application/json" },
      body: JSON.stringify({ p_user: user.id, p_feature: feature }),
    });
    if (!counted.ok) throw new Error(`use_ai_call answered ${counted.status}`);
    if ((await counted.json()) !== true) {
      return { status: 429, error: "You’ve used all of today’s AI help. It’s back tomorrow." };
    }
    return null;
  } catch (err: any) {
    console.error("ai-guard failed:", err?.message);
    return { status: 503, error: "AI is temporarily unavailable." };
  }
}
