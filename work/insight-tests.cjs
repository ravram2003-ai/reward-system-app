const insight = require("../outputs/insight.js");
const { computeInsightFacts, generateInsightText } = insight;

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function sentence(state) {
  return generateInsightText(computeInsightFacts(state));
}

// 1. Empty state — no entries today
assertEqual(
  sentence({ mode: "personal", total: 0, target: 10, entryCount: 0, rules: [] }),
  "No entries yet — log one thing to start building momentum.",
  "empty state"
);

// 2. Near target — within NEAR_TARGET_POINTS of the goal (beats high-completion)
assertEqual(
  sentence({ mode: "personal", total: 9, target: 10, entryCount: 2, rules: [{ label: "Steps", points: 9, value: 8000, target: 10 }] }),
  "You're close — only 1 points left to hit today's goal.",
  "near target"
);

// 3. Top contributor — names the best-performing rule
assertEqual(
  sentence({
    mode: "personal", total: 5, target: 12, entryCount: 2,
    rules: [{ label: "Steps", points: 3, value: 6000, target: 6 }, { label: "Lifting", points: 2, value: 1, target: 2 }]
  }),
  "Steps is your top contributor today.",
  "top contributor"
);

// 4. High completion — strong day, but not within near-target margin
assertEqual(
  sentence({ mode: "personal", total: 17, target: 20, entryCount: 3, rules: [{ label: "A", points: 17, value: 1, target: 20 }] }),
  "Strong day — you're already 85% of the way to your target.",
  "high completion"
);

// 5. Below pace — only when a real weekly average exists (beats top contributor)
assertEqual(
  sentence({
    mode: "personal", total: 3, target: 20, entryCount: 1, weeklyAverage: 10,
    rules: [{ label: "Steps", points: 3, value: 6000, target: 20 }]
  }),
  "You're below your usual pace, but one strong entry can close the gap.",
  "below pace"
);

// 6. Above weekly average — when there's no single top contributor
assertEqual(
  sentence({ mode: "personal", total: 8, target: 20, entryCount: 2, weeklyAverage: 5, rules: [{ label: "X", points: 0, value: 1, target: 10 }] }),
  "You're above your weekly average.",
  "above weekly average"
);

// 7. Fallback — personal mode wording
assertEqual(
  sentence({ mode: "personal", total: 4, target: 20, entryCount: 1, rules: [{ label: "X", points: 0, value: 1, target: 10 }] }),
  "You're 20% of the way to today's goal.",
  "fallback personal"
);

// 8. Fallback — community mode refers to the user's own community score only
assertEqual(
  sentence({ mode: "community", total: 4, target: 20, entryCount: 1, rules: [{ label: "X", points: 0, value: 1, target: 10 }] }),
  "You're 20% of the way to your community goal today.",
  "fallback community"
);

// 9. computeInsightFacts derives facts and omits absent optional data
const facts = computeInsightFacts({ mode: "personal", total: 6, target: 12, entryCount: 2, rules: [{ label: "Run", points: 4, value: 3, target: 6 }] });
assertEqual(facts.percentComplete, 0.5, "facts percentComplete");
assertEqual(facts.topContributorRule.label, "Run", "facts top contributor label");
assertEqual(facts.entryCountToday, 2, "facts entry count");
assertEqual("weeklyAverage" in facts, false, "facts omits missing weeklyAverage");
assertEqual("streak" in facts, false, "facts omits missing streak");

// 10. "Post it" in someone's own words: what goes on it, who sees it, and only words they wrote.
const { readPostAsk, asksIfPosted, saysDontPost } = insight;
const places = [{ id: 1, name: "Dawn Patrol" }, { id: 2, name: "The Finals Study Hall" }, { id: 3, name: "Food and Fitness 🥗" }, { id: 4, name: "Morning reset", mine: true }];
// "what[:name] | who | words | log", with who = place ids, f = friends, ?x = a name nobody has, * = didn't say
const read = (text) => {
  const p = readPostAsk(text, places);
  if (!p) return null;
  const who = p.places.map((x) => x.id).concat(p.friends ? "f" : [], p.unknown ? "?" + p.unknown : []).join("+") + (p.to ? "" : "*");
  return [p.what + (p.name ? ":" + p.name : ""), who, p.words, p.log].join(" | ");
};
[
  ["I ran 5 km, post it", "that | * |  | I ran 5 km"],
  ["I ran 5 km post it", "that | * |  | I ran 5 km"],
  ["Ran 5 km and post it to Dawn Patrol", "that | 1 |  | Ran 5 km"],
  ["ran 5 km. Post it to my friends please!", "that | f |  | ran 5 km"],
  ["I ran 5 km, post to Dawn Patrol: legs are gone", "that | 1 | legs are gone | I ran 5 km"],
  ["log 5 km and share it", "that | * |  | log 5 km"],
  ["Post my workout", "name:workout | * |  | "],
  ["post my workout to the finals study hall", "name:workout | 2 |  | "],
  ["Can you post my run from this morning?", "name:run | * |  | "],
  ["post that", "that | * |  | "],
  ["ok, post it", "that | * |  | "],
  ["log it and post it", "that | * |  | "],
  ["Post my day", "day | * |  | "],
  ["post today", "day | * |  | "],
  ["share everything I did today", "day | * |  | "],
  ["Post my day to Dawn Patrol and my friends", "day | 1+f |  | "],
  ["post my day: what a week", "day | * | what a week | "],
  ["Post to Dawn Patrol: legs are gone", " | 1 | legs are gone | "],
  ["Post to Dawn Patrol, legs are gone", " | 1 | legs are gone | "],
  ["post to dawn patrol legs are gone", " | 1 | legs are gone | "],
  ["Post “Legs are gone” to Dawn Patrol", " | 1 | Legs are gone | "],
  ["post to food and fitness: Meal prep done", " | 3 | Meal prep done | "],
  ["post it to dawn and finals", "that | 1+2 |  | "],
  ["Post it to my friends", "that | f |  | "],
  ["post it to everyone", "that | f |  | "],
  ["post it everywhere", "that | f* |  | "],
  ["post it to both", "that | * |  | "],
  ["post it to the gym crew", "that | ?gym crew |  | "],
  ["post it to Dawn Patrol and gym crew", "that | 1+?gym crew |  | "],
  ["post it to Morning reset", "that | 4 |  | "],
  ["post it saying Best one yet, honestly", "that | * | Best one yet, honestly | "],
  ["post it with the caption “6:30 club”", "that | * | 6:30 club | "],
  ["Post: up at 6:30 again", " | * | up at 6:30 again | "],
  ["post it :)", "that | * |  | "],
  ["turn my workout into a post", "name:workout | * |  | "],
  ["make it a post", "that | * |  | "],
  ["make a post", "new | * |  | "],
  ["make a post about my run", "name:run | * |  | "],
  ["post a photo", "new | * |  | "],
  ["post this run", "name:run | * |  | "],
  ["post that I ran 5 km to Dawn Patrol", "that | 1 |  | I ran 5 km"],
  ["Post it to Dawn Patrol. Legs are gone", "that | 1 | Legs are gone | "],
  ["post my workout, legs are gone", "name:workout | * | legs are gone | "],
  ["post my workout, reading and cardio", "name:workout, reading and cardio | * |  | "],
  ["lets post it. thanks!", "that | * |  | "],
  ["went for a run\npost it", "that | * |  | went for a run"],
  ["post", " | * |  | "],
  ["post legs are gone", "name:legs are gone | * |  | "],
  ["Did I post today?", null],
  ["should I post it?", null],
  ["I'll post it later", null],
  ["don't post it", null],
  ["I ran 5 km, don’t post it", null],
  ["I ran 5 km but don't share it", null],
  ["wrote a blog post", null],
  ["post-workout stretch", null],
  ["did a post-workout stretch and post-run shake", null],
  ["walked to the post office", null],
  ["share your thoughts on running", null],
  ["ran 5 km", null]
].forEach(([text, want]) => assertEqual(read(text), want, `reads "${text}"`));
assertEqual(asksIfPosted("Did I post today?"), true, "a question about posting");
assertEqual(asksIfPosted("did i log my post-workout stretch?"), false, "a question about logging");
assertEqual(asksIfPosted("post my day"), false, "not a question");
assertEqual(saysDontPost("I ran 5 km, don’t post it"), true, "says not to");

console.log("Insight tests passed");
