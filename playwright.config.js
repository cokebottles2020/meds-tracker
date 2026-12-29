const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests",
  fullyParallel: true, // each test has its own database, so they cannot clash
  forbidOnly: !!process.env.CI,
  timeout: 45000,
  expect: { timeout: 20000 }, // a phone can take a few seconds to reconnect
  reporter: "list",
  // Both pages get the same tests. The live one also gets the tests for updating from
  // version 1. The database rules, and keeping the two pages apart, need checking only once.
  projects: [
    { name: "test page", use: { address: "test/" }, testIgnore: "update.spec.js" },
    { name: "live page", use: { address: "" }, testIgnore: ["rules.spec.js", "separation.spec.js"] },
  ],
});
