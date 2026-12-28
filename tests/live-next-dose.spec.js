// Checks the next-dose sum in the live app, with made-up doses.
// Remove this file at go-live, when the new version replaces index.html.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const HOUR = 3600000;
const NOW = Date.parse("2026-06-10T12:00:00Z");

function liveApp() {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join("\n");
  const element = () => ({ innerHTML: "", textContent: "", addEventListener() {} });
  const ref = { on() {}, transaction: () => new Promise(() => {}) }; // a pretend database that never answers
  class FixedDate extends Date {
    constructor(...args) { args.length ? super(...args) : super(NOW); }
    static now() { return NOW; }
  }
  const app = {
    Date: FixedDate, console, setInterval() {},
    firebase: { initializeApp() {}, database: () => ({ ref: () => ref }) },
    localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: element, querySelectorAll: () => [], createElement: element },
  };
  vm.createContext(app);
  vm.runInContext(code, app);
  return js => vm.runInContext(js, app);
}

// Hours until the next dose, given how many hours ago each dose was.
function wait(medId, ...hoursAgo) {
  const run = liveApp();
  const logs = hoursAgo.map((h, i) => ({ id: "madeup-" + i, medId, time: new Date(NOW - h * HOUR).toISOString() }));
  const next = JSON.parse(run(`state.logs = ${JSON.stringify(logs)}; JSON.stringify(nextDoseCountdown("${medId}"))`));
  return next ? next.text : "no wait";
}

test("live app: next dose at or under the maximum", () => {
  expect(wait("calpol")).toBe("no wait");
  expect(wait("calpol", 5)).toBe("no wait");
  expect(wait("calpol", 1)).toBe("3h 0m");
  expect(wait("calpol", 23, 17, 11, 5)).toBe("1h 0m");
  expect(wait("nurofen", 20, 13, 7)).toBe("4h 0m");
  expect(wait("nurofen", 23, 8, 1)).toBe("5h 0m"); // the gap is the longer wait
});

test("live app: next dose after going over the maximum", () => {
  expect(wait("calpol", 23, 17, 11, 8, 5)).toBe("7h 0m");
  expect(wait("calpol", 23, 20, 17, 11, 8, 5)).toBe("7h 0m");
  expect(wait("nurofen", 22, 15, 9, 3)).toBe("9h 0m");
});

test("live app: a half-hour gap on an added medicine is kept", () => {
  const add = gap => JSON.parse(liveApp()(`state.newMedName = "Made up"; state.newMedMax = ""; state.newMedInterval = "${gap}"; addCustomMed(); JSON.stringify(state.customMeds.at(-1).minHoursApart)`));
  expect(add("4.5")).toBe(4.5);
  expect(add("6")).toBe(6);
  expect(add("")).toBe(null);
});
