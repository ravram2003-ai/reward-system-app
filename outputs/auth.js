/**
 * Pointwell auth module (ES module).
 *
 * Wraps supabase-js v2 (loaded from the esm.sh CDN) for email/password accounts:
 * sign up, sign in, sign out, restore session on load, and getCurrentUser().
 * It owns all Supabase interaction; the rest of the app reacts to `pointwell:auth`
 * DOM events ({ status: 'signed-in' | 'signed-out' | 'unconfigured' | 'error' }).
 *
 * Only the anon/public key is ever used here. No service_role key. All access
 * control is enforced by RLS policies in the database.
 */
(async function () {
  const helpers = window.PointwellAuthHelpers;
  const config = window.POINTWELL_SUPABASE || {};

  function emit(status, detail) {
    const payload = Object.assign({ status: status }, detail || {});
    window.__pointwellAuthState = payload;
    document.dispatchEvent(new CustomEvent("pointwell:auth", { detail: payload }));
  }

  function whenReady(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  function setAuthError(message) {
    const el = document.getElementById("authError");
    if (el) {
      el.textContent = message || "";
      el.hidden = !message;
    }
  }

  function setAuthBusy(busy) {
    const form = document.getElementById("authForm");
    if (form) Array.from(form.closest(".auth-hero-actions").querySelectorAll("button, input")).forEach((node) => { node.disabled = !!busy; });
  }

  // ── Not configured → local mode (app keeps working without accounts) ──────
  if (!helpers || !helpers.isSupabaseConfigured(config)) {
    const notConfigured = async () => ({ error: { message: "Supabase is not configured yet." } });
    window.PointwellAuth = {
      isConfigured: () => false,
      signUp: notConfigured,
      signIn: notConfigured,
      signInWithOAuth: notConfigured,
      signOut: async () => {},
      getCurrentUser: async () => null,
      getClient: () => null
    };
    whenReady(() => emit("unconfigured"));
    return;
  }

  let createClient;
  try {
    ({ createClient } = await import("https://esm.sh/@supabase/supabase-js@2"));
  } catch (error) {
    window.PointwellAuth = {
      isConfigured: () => true,
      signUp: async () => ({ error: { message: "Auth library failed to load." } }),
      signIn: async () => ({ error: { message: "Auth library failed to load." } }),
      signInWithOAuth: async () => ({ error: { message: "Auth library failed to load." } }),
      signOut: async () => {},
      getCurrentUser: async () => null,
      getClient: () => null
    };
    whenReady(() => emit("error", { message: "Couldn't load the sign-in library. Check your connection and reload." }));
    return;
  }

  const supabase = createClient(config.url, config.anonKey);

  async function loadProfileRow(userId) {
    try {
      const { data } = await supabase.from("profiles").select("display_name, handle").eq("id", userId).maybeSingle();
      return data || null;
    } catch (error) {
      return null; // profiles table optional; fall back to email-derived identity
    }
  }

  let revision = 0;
  let activeUser;
  async function publishSession(session) {
    const ticket = ++revision;
    const user = session && session.user ? session.user : null;
    if (!user) {
      emit("signed-out");
      return;
    }
    const row = await loadProfileRow(user.id);
    if (revision !== ticket) return;
    emit("signed-in", {
      user: { id: user.id, email: user.email },
      profile: helpers.deriveProfileFromUser(user, row)
    });
  }

  window.PointwellAuth = {
    isConfigured: () => true,
    signUp: async (email, password, displayName) => {
      const { data, error } = await supabase.auth.signUp({
        email: email,
        password: password,
        options: {
          data: { display_name: displayName || helpers.nameFromEmail(email) },
          // Return the confirmation link to the exact URL the user signed up from
          // (works for both the live GitHub Pages URL and local testing).
          emailRedirectTo: window.location.origin + window.location.pathname
        }
      });
      return { data: data, error: error, needsConfirmation: !!(data && !data.session) };
    },
    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email: email, password: password });
      return { error: error };
    },
    // Unified "Continue with Apple/Google": signs in an existing user OR creates an account
    // for a new one — Supabase treats OAuth as a single upsert-on-first-login flow.
    // skipBrowserRedirect lets us catch a synchronous { error } BEFORE navigating; on success
    // we do the redirect ourselves. NOTE: supabase builds the /authorize URL client-side
    // without validating the provider, so a provider that isn't enabled in the Supabase
    // dashboard does NOT resolve with an { error } here — it redirects and GoTrue rejects it
    // server-side. That rejection comes back as an ?error=/#error= fragment which the app
    // surfaces via surfaceOAuthRedirectError() on reload (and the providers must still be
    // enabled in the dashboard for the buttons to actually complete).
    signInWithOAuth: async (provider) => {
      try {
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: provider,
          options: {
            redirectTo: window.location.origin + window.location.pathname,
            skipBrowserRedirect: true
          }
        });
        if (error) return { error: error };
        if (data && data.url) { window.location.assign(data.url); }
        return { data: data, error: null };
      } catch (error) {
        return { error: error || { message: "Sign-in failed." } };
      }
    },
    signOut: async () => { await supabase.auth.signOut(); },
    getCurrentUser: async () => {
      const { data } = await supabase.auth.getUser();
      if (!data || !data.user) return null;
      return helpers.deriveProfileFromUser(data.user, await loadProfileRow(data.user.id));
    },
    // The authenticated client, shared so feature modules (e.g. signals) run
    // their RLS-enforced reads/writes through the SAME session — never a 2nd client.
    getClient: () => supabase
  };

  // INITIAL_SESSION and SIGNED_IN can describe the same session. Run one
  // profile read per account and never race a recovery link into the workspace.
  whenReady(function () {
    const byId = (id) => document.getElementById(id);
    const form = byId("authForm");
    const email = byId("authEmail");
    const password = byId("authPassword");
    const toggle = byId("authToggle");
    const reveal = byId("authReveal");
    const submit = byId("authSubmit");
    const notice = byId("authNotice");
    const providers = byId("authProviders");
    const copy = {
      signin: ["Welcome back", "Sign in to pick up where you left off.", "Sign in", "New to Pointwell?", "Create an account"],
      signup: ["Create an account", "Track your goals on your own or with friends.", "Create account", "Already a member?", "Sign in"],
      forgot: ["Reset password", "Enter your email and we’ll send you a reset link.", "Send reset link", "", "Back to sign in"],
      reset: ["New password", "Choose a new password for your account.", "Save password", "", "Cancel and sign out"]
    };
    let mode = "signin";
    let recovering = new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
    let signupEnabled = true;
    let busy = false;

    function syncOptions() {
      providers.hidden = !["signin", "signup"].includes(mode) || !providers.querySelector("button:not([hidden])");
      toggle.hidden = mode === "signin" && !signupEnabled;
    }
    function showPassword(visible) {
      password.type = visible ? "text" : "password";
      reveal.setAttribute("aria-pressed", String(visible));
      reveal.setAttribute("aria-label", visible ? "Hide password" : "Show password");
    }
    function show(next, message) {
      mode = next;
      const [title, hint, action, prompt, link] = copy[mode];
      byId("authHeading").textContent = title;
      byId("authHint").textContent = hint;
      submit.textContent = action;
      toggle.innerHTML = prompt + ' <span>' + link + '</span>';
      byId("authForgot").hidden = mode !== "signin";
      byId("authEmailRow").hidden = mode === "reset";
      byId("authPasswordRow").hidden = mode === "forgot";
      email.required = mode !== "reset";
      password.required = mode !== "forgot";
      password.autocomplete = mode === "signin" ? "current-password" : "new-password";
      password.minLength = mode === "signin" ? 0 : 6;
      password.placeholder = mode === "signin" ? "Enter your password" : "At least 6 characters";
      password.value = "";
      showPassword(false);
      setAuthError("");
      notice.hidden = !message;
      notice.textContent = message || "";
      syncOptions();
    }
    show(mode);
    submit.disabled = false;
    fetch(config.url + "/auth/v1/settings", { headers: { apikey: config.anonKey } })
      .then((res) => res.ok ? res.json() : null)
      .then((settings) => {
        if (!settings) return;
        byId("authAppleButton").hidden = !settings.external?.apple;
        byId("authGoogleButton").hidden = !settings.external?.google;
        signupEnabled = !settings.disable_signup;
        if (!signupEnabled && mode === "signup") show("signin", "New accounts are currently paused.");
        syncOptions();
      }).catch(() => {}); // Email stays available even if provider discovery is offline.

    supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") recovering = true;
      if (recovering && session) {
        if (mode !== "reset") {
          revision++;
          emit("recovery");
          show("reset");
        }
        return;
      }
      const uid = session?.user?.id || null;
      if (uid === activeUser && !recovering) return;
      activeUser = uid;
      if (!uid) {
        recovering = false;
        if (event === "SIGNED_OUT") { form.reset(); show("signin"); }
      }
      // Defer Supabase reads until its auth notification lock has been released.
      const ticket = ++revision;
      setTimeout(() => { if (revision === ticket) publishSession(session); }, 0);
    });

    reveal.addEventListener("click", () => showPassword(password.type === "password"));
    byId("authForgot").addEventListener("click", () => { show("forgot"); email.focus(); });
    toggle.addEventListener("click", async () => {
      if (mode === "reset") {
        const { error } = await supabase.auth.signOut({ scope: "local" });
        if (error) setAuthError(error.message);
        return;
      }
      show(mode === "signin" ? "signup" : "signin");
      email.focus();
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      const address = email.value.trim();
      busy = true;
      setAuthBusy(true);
      setAuthError("");
      notice.hidden = true;
      submit.textContent = "Please wait…";
      try {
        if (mode === "forgot") {
          const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: location.origin + location.pathname });
          if (error) throw error;
          show("signin", "If there’s an account for that email, a reset link is on its way.");
        } else if (mode === "reset") {
          const { error } = await supabase.auth.updateUser({ password: password.value });
          if (error) throw error;
          recovering = false;
          const { data } = await supabase.auth.getSession();
          activeUser = data.session?.user?.id;
          show("signin", "Password saved.");
          await publishSession(data.session);
        } else {
          const method = mode === "signup" ? "signUp" : "signIn";
          const result = await window.PointwellAuth[method](address, password.value);
          if (result.error) throw result.error;
          password.value = "";
          if (result.needsConfirmation) show("signin", "Check your email to confirm your account, then sign in.");
        }
      } catch (error) {
        setAuthError(error.message || "Couldn’t connect. Please try again.");
      } finally {
        busy = false;
        setAuthBusy(false);
        submit.textContent = copy[mode][2];
      }
    });
    byId("signOutButton").addEventListener("click", () => window.PointwellAuth.signOut());
  });
})();
