const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests",
  fullyParallel: true, // each test has its own database, so they cannot clash
  forbidOnly: !!process.env.CI,
  timeout: 45000,
  expect: { timeout: 20000 }, // a phone can take a few seconds to reconnect
  reporter: "list",
});
