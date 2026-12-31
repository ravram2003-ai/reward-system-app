/**
 * Pointwell Daily Insight — hybrid rule-based (+ future AI-reworded) interpretation.
 *
 * PRINCIPLE: code computes the facts; AI may only reword the sentence later.
 * This module is pure (no DOM, no network) and is loaded both in the browser
 * (window.PointwellInsight) and in the node test harness (module.exports).
 *
 * computeInsightFacts(state)  -> plain facts object (no DOM access)
 * generateInsightText(facts)  -> exactly ONE sentence, priority ladder
 * generateAIInsight(facts)    -> drop-in for a future AI rewording (same in/out).
 *                                Today it simply returns generateInsightText(facts).
 */
(function (root) {
  // ── Tunable thresholds (tune the feel here, not the logic) ──────────────
  var INSIGHT_THRESHOLDS = {
    HIGH_COMPLETION: 0.8,    // fraction of target that counts as a "strong day"
    NEAR_TARGET_POINTS: 2,   // points-from-goal that counts as "close"
    BELOW_PACE_RATIO: 0.7    // today's total vs. the user's weekly average
  };

  function num(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function formatNum(value) {
    var n = num(value, 0);
    var rounded = Math.round(n * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  }

  function asPercent(fraction) {
    return Math.round(num(fraction, 0) * 100);
  }

  /**
   * Derive the plain facts from a day snapshot. The snapshot is assembled by the
   * app from the SAME numbers the Daily Point Total uses, so the card never drifts.
   *
   * state = {
   *   mode: 'personal' | 'community',
   *   total: number,            // daily point total (already computed in code)
   *   target: number,           // daily point target
   *   entryCount: number,       // distinct rules with activity logged today
   *   rules: [{ label, points, value, target }],
   *   weeklyAverage?: number,   // omit / null when no real history exists
   *   streak?: number           // omit / null when not tracked
   * }
   */
  function computeInsightFacts(state) {
    state = state || {};
    var rules = Array.isArray(state.rules) ? state.rules : [];
    var total = num(state.total, 0);
    var target = num(state.target, 0);

    var topContributorRule = null;
    rules.forEach(function (rule) {
      var points = num(rule.points, 0);
      if (points > 0 && (!topContributorRule || points > topContributorRule.points)) {
        topContributorRule = { label: rule.label, points: points };
      }
    });

    // weakest = the goal-bearing rule with the least progress / no activity today
    var weakestOrMissingRule = null;
    var weakestProgress = Infinity;
    rules.forEach(function (rule) {
      var ruleTarget = num(rule.target, 0);
      if (ruleTarget <= 0) return;
      var progress = num(rule.points, 0) / ruleTarget;
      var missing = num(rule.value, 0) <= 0 ? -1 : progress; // prefer untouched rules
      if (missing < weakestProgress) {
        weakestProgress = missing;
        weakestOrMissingRule = { label: rule.label, points: num(rule.points, 0) };
      }
    });

    var facts = {
      mode: state.mode === "community" ? "community" : "personal",
      dailyPointTotal: Math.round(total * 100) / 100,
      dailyTarget: Math.round(target * 100) / 100,
      percentComplete: target > 0 ? total / target : 0,
      topContributorRule: topContributorRule,
      weakestOrMissingRule: weakestOrMissingRule,
      entryCountToday: Math.max(0, Math.round(num(state.entryCount, 0)))
    };

    // Only include optional fields when the data genuinely exists.
    if (state.weeklyAverage !== null && state.weeklyAverage !== undefined && Number.isFinite(Number(state.weeklyAverage))) {
      facts.weeklyAverage = Math.round(Number(state.weeklyAverage) * 100) / 100;
    }
    if (state.streak !== null && state.streak !== undefined && Number.isFinite(Number(state.streak))) {
      facts.streak = Math.round(Number(state.streak));
    }
    return facts;
  }

  /**
   * The SINGLE definition of "behind / below pace": a real weekly average exists
   * AND today's total is under BELOW_PACE_RATIO of it. Used by the Daily Insight
   * sentence (step 4 above) AND by the positive-signals "motivation when behind"
   * gate, so the two can never drift apart. Returns false when no real weekly
   * average exists (a fresh user is never "behind").
   */
  function isBehind(facts) {
    facts = facts || {};
    var total = num(facts.dailyPointTotal, 0);
    var avg = facts.weeklyAverage;
    return typeof avg === "number" && avg > 0 && total < avg * INSIGHT_THRESHOLDS.BELOW_PACE_RATIO;
  }

  /**
   * Turn facts into exactly ONE sentence using a strict priority ladder.
   * Multiple conditions are often true at once — first match wins, never stack.
   */
  function generateInsightText(facts) {
    facts = facts || {};
    var T = INSIGHT_THRESHOLDS;
    var total = num(facts.dailyPointTotal, 0);
    var target = num(facts.dailyTarget, 0);
    var percent = num(facts.percentComplete, 0);
    var remaining = target - total;

    // 1. No entries today
    if (num(facts.entryCountToday, 0) <= 0) {
      return "No entries yet — log one thing to start building momentum.";
    }

    // 2. Near target (almost at the goal)
    if (target > 0 && remaining > 0 && remaining <= T.NEAR_TARGET_POINTS) {
      return "You're close — only " + formatNum(remaining) + " points left to hit today's goal.";
    }

    // 3. High completion
    if (percent >= T.HIGH_COMPLETION) {
      return "Strong day — you're already " + asPercent(percent) + "% of the way to your target.";
    }

    // 4. Below pace (only when a real weekly average exists)
    if (isBehind(facts)) {
      return "You're below your usual pace, but one strong entry can close the gap.";
    }

    // 5. Top contributor
    if (facts.topContributorRule && facts.topContributorRule.label) {
      return facts.topContributorRule.label + " is your top contributor today.";
    }

    // 6. Above weekly average (only when a real weekly average exists)
    if (typeof facts.weeklyAverage === "number" && total > facts.weeklyAverage) {
      return "You're above your weekly average.";
    }

    // 7. Neutral fallback (mode-aware; first person only — never other members)
    if (facts.mode === "community") {
      return "You're " + asPercent(percent) + "% of the way to your community goal today.";
    }
    return "You're " + asPercent(percent) + "% of the way to today's goal.";
  }

  /**
   * Future AI rewording hook. A later implementation may send ONLY these summary
   * facts (never raw logs / health / finance / community data) to a model and
   * return a single reworded sentence. It must be a drop-in for generateInsightText:
   * same `facts` input, same one-sentence string output. No API is wired up now.
   */
  function generateAIInsight(facts) {
    return generateInsightText(facts);
  }

  /* ── "Post it", in someone's own words ─────────────────────────────────────
     Reads a message to Coach: what goes on the post, who should see it, and the words for it. Null when
     it isn't asking to post ("Did I post today?", "don't post it", "wrote a blog post").
       places = [{ id, name }], what they're in
       ->  { log, told, what, name, mine, said, to, places, unknown, friends, words }
     what:  "that" (the last thing logged) | "day" | "name" (a check-in, in `name`; `mine` = they said "my")
            | "new" (a blank one) | "" (they didn't say)
     to:    they said who. Then only `places` and `friends` see it. `unknown` = a name nobody here has.
     log:   "I ran 5 km, post it" says something to log first.
     Nothing is made up: `log`, `words` and `said` are cut out of the message as it was written. */
  var SOFT = "(?:(?:ok(?:ay)?|yes|yeah|yep|sure|cool|nice|great|perfect|alright|hey|coach|now|so|also|then|and|please|just|go ahead and|log(?: (?:it|that|this))? and)[\\s,.!]+)*";
  var WISH = "(?:(?:can|could|would|will) (?:you|i|we) |i(?:'d| would)? (?:want|like|wanna|need) (?:you )?(?:to )?|let(?:'?s| me| us) |help me )?";
  var ASKS = new RegExp("^(.*?)(?:^|[,.;!?&\\n]\\s*|\\s+(?=(?:and|then) )|\\s+(?=(?:post|share) (?:it|this|that)\\b))" + SOFT + WISH + SOFT
    + "(?:(post|share)(?![\\w-])|(?:make|create|write|start) (?:me )?(?:a |the )?(?:new )?(post)(?![\\w-])(?: (?:about|of|from|for|on))?|(?:make|turn) ([^,.;!?]{1,60}?) (?:into )?a post(?![\\w-]))(.*)$", "is");
  var DONT = /\b(?:don't|dont|do not|didn't|not|never|without|no need to|instead of)\b[^,.;!?]{0,24}\b(?:post|shar)/i;
  // "Should I post it", "I'll post it": the words before aren't something that was done.
  var NOT_DONE = /^(?:did|do|does|have|has|should|shall|can|could|may|when|what|how|who|why|where|which|is|are|was|if|maybe)\b|(?:^|\s)(?:i|we|you|they|he|she|to|i'll|we'll|will|gonna|might|may|must|should|could|can|would|did|already|just|always|who|that|people|friends)$/i;
  var FOLLOWS = "(?=$|[\\s,.!?&+'])";

  function calledShort(name) {
    return String(name || "").replace(/^the\s+/i, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  }
  // "dawn patrol and my friends": which places, friends or not, and where their own words start.
  function readPeople(phrase, places) {
    var out = { to: false, places: [], unknown: "", friends: false, known: false, rest: -1 }, left = phrase, all = false;
    var take = function (what, hit) {
      left = left.replace(new RegExp("(^|[\\s,&+])((?:the |my |our )?(?:" + what + "))" + FOLLOWS, "i"), function (m, before, name) { hit(); return before + "\u0001".repeat(name.length); });
    };
    (places || []).slice().sort(function (a, b) { return b.name.length - a.name.length; }).forEach(function (p) {
      var name = calledShort(p.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (name) take(name, function () { out.places.push(p); });
    });
    take("everywhere", function () { all = out.friends = true; });
    take("all (?:of )?(?:my |the )?(?:communities|groups|them)|both(?: of them)?", function () { all = true; });
    take("(?:all )?(?:my |our )?friends(?:'s?)?(?: feeds?)?|followers|feed|profile|everyone|everybody|anyone|public", function () { out.friends = out.to = true; });
    out.known = all || out.to || out.places.length > 0;
    // What's left is a name said short ("dawn"), one nobody has, or what they want to say.
    var from = 0, after = "";
    left.split(/(\band\b|[,&+\u0001]+)/i).forEach(function (part, i) {
      var at = from, said = part.trim(), core = calledShort(said.replace(/\b(?:the|my|our|to|in|on|with|community|group)\b/gi, " ").replace(/\s+/g, " ").trim()).toLowerCase();
      from += part.length;
      if (i % 2) { after = part; return; }
      if (!core || out.rest > -1) return;
      var hit = core.length > 2 && (places || []).find(function (p) { return !out.places.includes(p) && (" " + calledShort(p.name).toLowerCase() + " ").includes(" " + core + " "); });
      if (hit) { out.places.push(hit); out.known = true; }
      else if (out.known && !/and/i.test(after) && (/,/.test(after) || /\s/.test(core))) out.rest = at + part.search(/\S/);
      else if (!out.known || /and/i.test(after)) out.unknown = out.unknown || said.replace(/^(?:the|my|our)\s+/i, "");
    });
    out.to = out.to || out.places.length > 0 || !!out.unknown;
    return out;
  }

  function readPostAsk(text, places) {
    var all = String(text || "").trim(), flat = all.replace(/[‘’`]/g, "'").replace(/[“”]/g, '"');   // same length, so a spot in one is the same spot in the other
    var m = DONT.test(flat) ? null : ASKS.exec(flat);
    if (!m) return null;
    var log = all.slice(0, m[1].length).replace(/[\s,.;!?&]+$/, "");
    if (log && NOT_DONE.test(log.replace(/’/g, "'"))) return null;

    var SAYS = "(?:(?:and )?say(?:ing)?|with (?:the |a |my )?(?:caption|words?|message|text)|captioned?)";
    var start = flat.length - m[5].length, r = m[5].replace(/\s+[:;]-?[)(DP]+\s*$/, ""), end = r.length, words = "", w;
    if ((w = /"([^"]+)"?/.exec(r))) {
      words = all.substr(start + w.index + 1, w[1].length);
      r = r.slice(0, w.index) + " ".repeat(w[0].length) + r.slice(w.index + w[0].length);
      end = r.replace(new RegExp("(?:[\\s:,-]+" + SAYS + ")?[\\s:,-]*$", "i"), "").length;
    } else if ((w = new RegExp("^(.*?)[\\s,]+" + SAYS + "\\s*:?\\s+(.+)$", "is").exec(r))
      || (w = /^(.*?)(?::(?!\d)\s*|[.!]\s+|\s+[-–—]+\s+|\n+\s*)(.+)$/s.exec(r))
      // "my workout, legs are gone", but not a list: "my workout, reading and cardio"
      || (w = /^(\s+(?:it|this|that|my [^,]+)),\s+(?!(?:and )?(?:my )?[^\s,]+(?:(?:,| and|, and) (?:my )?[^\s,]+)*$)(.+)$/i.exec(r))) { end = w[1].length; words = all.slice(start + r.length - w[2].length, start + r.length); }
    if (/^(?:please|thanks|thank you|thx|ok|now)\W*$/i.test(words)) words = "";

    var h = r.slice(0, end).replace(/(?:[\s,]+(?:please|for me|right now|now|thanks|thank you|too|as well|again|ok|okay))+[\s.!?]*$/i, "").replace(/[\s.!?,]+$/, "");
    var kind = function (said) {
      var s = said.trim().replace(/\s+(?:(?:for|from|of|in|on) )?(?:today|tonight|this (?:morning|afternoon|evening)|the (?:morning|afternoon|evening)|so far)(?=\s|$)/gi, "");
      if (!s) return { what: "" };
      if (/^(?:it|this|that|them|these|those|both|(?:this|that|the last) one|all of (?:it|them|that|those)|what i (?:just )?(?:logged|said)|what i just did)$/i.test(s)) return { what: "that" };
      if (/^(?:(?:my|the|today's|whole|entire|full|all) )*(?:day|today|progress|check-?ins?|everything)$|^(?:everything|what) i(?:'ve)? (?:did|done|logged)$/i.test(s)) return { what: "day" };
      if (/^(?:(?:a|an|some|my|new|another) )*(?:post|photo|picture|pic|selfie|message|update|note|something)$/i.test(s)) return { what: "new" };
      var own = /^(?:my|the|our|today's|this (?:morning|afternoon|evening)'s|(?:this|that)(?! (?:i|we|my)\b)) (.+)$/i.exec(s);
      return { what: "name", name: own ? own[1] : s, mine: !!own };
    };
    var who = null, what = h, spare = null, at, re = /(?:^|\s)(?:(to|with|on|in|for|at)\s+|(?=everywhere\b))/gi;
    while (!who && (at = re.exec(h))) {
      var from = at.index + at[0].length, got = readPeople(h.slice(from), places);
      if (got.known) { who = got; what = h.slice(0, at.index); if (got.rest > -1 && !words) words = all.slice(start + from + got.rest, start + end); }
      else if (!spare && /to|with/i.test(at[1] || "")) spare = { got: got, what: h.slice(0, at.index) };
      if (!at[0]) re.lastIndex += 1;
    }
    // Nobody here has that name. Only take it as one when what comes before it makes sense by itself.
    if (!who && spare && (kind(spare.what).what !== "name" || kind(spare.what).mine)) {
      what = spare.what;
      if (!/^(?:a |the |my |this )*(?:photo|picture|pic|selfie|video)s?$/i.test(spare.got.unknown)) who = spare.got;
    }
    if (m[4]) what = m[4];
    var k = kind(what);
    // "post that I ran 5 km": log it first, unless it is already (`told`).
    var told = !log && /^that (?=(?:i|we) )/i.exec(k.name || "");
    if (told) { log = all.substr(start + h.search(/\S/) + told[0].length, k.name.length - told[0].length); k = { what: "that" }; }
    if (!k.what) k.what = log ? "that" : m[3] ? "new" : "";
    if (/^you/i.test(k.name || "") || (log && (k.what === "name" || k.what === "new"))) return null;
    if (k.what === "name" && !k.mine && !m[4] && !who && /share/i.test(m[2] || "")) return null;
    who = who || { to: false, places: [], friends: false, unknown: "" };
    return { log: log, told: !!told, what: k.what, name: k.name || "", mine: !!k.mine, said: m[4] ? "" : all.substr(start, what.length).trim(),
      to: who.to, places: who.places, friends: who.friends, unknown: who.unknown, words: words.trim().replace(/^["“]([^"“”]+)["”]$/, "$1") };
  }
  // "Did I post today?" is a question about what's out already.
  function asksIfPosted(text) {
    return /^\W*(?:(?:hey|ok|okay|coach|so)\W+)*(?:did|have|what (?:did|have)|when did)\s+i\b(?!.*\blog(?:ged)?\b).*\b(?:post(?:ed)?|shared?)(?![\w-])/i.test(String(text || ""));
  }

  var api = {
    readPostAsk: readPostAsk,
    readPeople: readPeople,
    asksIfPosted: asksIfPosted,
    saysDontPost: function (text) { return DONT.test(String(text || "").replace(/’/g, "'")); },
    INSIGHT_THRESHOLDS: INSIGHT_THRESHOLDS,
    computeInsightFacts: computeInsightFacts,
    generateInsightText: generateInsightText,
    generateAIInsight: generateAIInsight,
    isBehind: isBehind
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.PointwellInsight = api;
})(typeof window !== "undefined" ? window : globalThis);
