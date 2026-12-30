const scoring = require("../outputs/scoring.js");

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "every",
    everyAmount: 5000,
    everyPoints: 1
  }), 10000).totalPoints,
  2,
  "points for every amount"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "goal",
    dailyTarget: 10000,
    goalPoints: 3
  }), 9500).totalPoints,
  0,
  "goal bonus below target"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "both",
    dailyTarget: 10000,
    goalPoints: 2,
    everyAmount: 5000,
    everyPoints: 1
  }), 10000).totalPoints,
  4,
  "both every and goal bonus"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "yesNo",
    yesNoPoints: 2
  }), 1).totalPoints,
  2,
  "yes no completion"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "penalty",
    minimumRequired: 7,
    everyAmount: 1,
    penaltyMode: "proportional",
    penaltyPoints: -0.5
  }), 6).totalPoints,
  -0.5,
  "proportional minimum penalty"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "penalty",
    penaltyDirection: "over",
    minimumRequired: 0,
    everyAmount: 1,
    penaltyMode: "proportional",
    penaltyPoints: -1
  }), 1).totalPoints,
  -1,
  "over zero penalty"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "both",
    dailyTarget: 10000,
    goalPoints: 2,
    everyAmount: 5000,
    everyPoints: 1,
    extraThresholds: [{ amount: 15000, points: 1 }]
  }), 15000).totalPoints,
  6,
  "extra threshold"
);

assertEqual(
  scoring.calculateRule(scoring.createRule({
    simpleStyle: "every",
    everyAmount: 5000,
    everyPoints: 1,
    maxDailyPoints: 5
  }), 40000).totalPoints,
  5,
  "max daily points"
);

const edited = scoring.createRule({ label: "Steps", simpleStyle: "goal", dailyTarget: 10000, goalPoints: 2 });
edited.dailyTarget = 12000;
assertEqual(scoring.normalizeRule(edited).dailyTarget, 12000, "editing saved rule");

const result = scoring.calculateRule(edited, 12000);
if (!result.explanation.includes("hitting your goal")) {
  throw new Error("explanation should match point calculation");
}

// Timed: nothing but the timer feeds it, and only something with an amount can be timed.
const timed = scoring.normalizeRule(scoring.createRule({ label: "Study", unit: "minutes", simpleStyle: "goal", dailyTarget: 60, timed: true, dataSources: ["whoop"], sourceMetric: "sleep-hours" }));
assertEqual(timed.timed, true, "timed survives normalizing");
assertEqual(timed.dataSources.length, 0, "a timer has no tracker");
assertEqual(scoring.normalizeRule({ label: "Read", simpleStyle: "yesNo", timed: true }).timed, false, "yes or no is never timed");
assertEqual(scoring.normalizeRule({ label: "Steps", unit: "steps", simpleStyle: "goal", dailyTarget: 1 }).timed, false, "off unless asked for");
const morning = scoring.normalizeRule({ label: "Morning steps", unit: "steps", simpleStyle: "goal", dailyTarget: 5000, dataSources: ["google-health"], sourceMetric: "steps", allowManualOverride: false });
assertEqual(morning.dataSources.join(), "google-health", "a tracker someone picked is kept, whatever the name");

assertEqual(scoring.normalizeRule({ label: "Journal", simpleStyle: "yesNo", icon: "✍️" }).icon, "✍️", "a picked picture is kept");
assertEqual(scoring.normalizeRule({ label: "Journal", simpleStyle: "yesNo" }).icon, "", "none unless someone picked one");

// Certain days only: 0 is Sunday, and all seven is the same as every day.
const gym = scoring.normalizeRule({ label: "Gym", simpleStyle: "yesNo", days: [5, "1", 3, 3, 9] });
assertEqual(gym.days.join(), "1,3,5", "days are kept, once each and in order");
assertEqual(scoring.isDueOn(gym, "2026-12-30"), true, "due on a Wednesday");
assertEqual(scoring.isDueOn(gym, "2026-12-31"), false, "not on a Thursday");
assertEqual(scoring.normalizeRule({ label: "Read", simpleStyle: "yesNo", days: [0, 1, 2, 3, 4, 5, 6] }).days.length, 0, "all seven is every day");
assertEqual(scoring.isDueOn({ label: "Read" }, "2026-12-31"), true, "every day unless someone picked");

console.log("Scoring tests passed");
