// The test address and the live app share one web address, so check they cannot mix.
const { test, expect, ROOT } = require("./helpers");
const fs = require("fs");
const path = require("path");

const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const setting = (html, key) => html.match(new RegExp(`\\b${key}:\\s*"([^"]*)"`))[1];

test("the test page never mentions the live database", () => {
  const live = read("index.html");
  const page = read("test/index.html");
  for (const key of ["apiKey", "databaseURL", "projectId", "messagingSenderId", "appId"]) {
    expect(setting(live, key)).not.toBe("");
    expect(page).not.toContain(setting(live, key));
  }
  // Firebase commands run from this repo must go to the test project.
  expect(JSON.parse(read(".firebaserc")).projects).toEqual({ default: setting(page, "projectId") });
});

test("the test page is clearly labelled, and the live app is not", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.open("test/");
  await expect(phone.page.locator("#testLabel")).toBeVisible();
  await expect(phone.page).toHaveTitle("Meds TEST");
  await phone.tile("calpol").click();
  await expect(phone.page.locator("#testLabel")).toBeVisible();
  await phone.open("");
  await expect(phone.page.locator("#testLabel")).toHaveCount(0);
});

test("doses waiting on the phone never cross between the two", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.loseSignal();
  await phone.open(""); // the live page, pointed at the pretend database
  await phone.log("calpol", "live dose");
  const liveOutbox = await phone.page.evaluate(() => localStorage.getItem("medtracker-outbox"));
  expect(liveOutbox).toContain("live dose");
  await phone.page.close();

  phone.getSignal();
  await phone.open("test/");
  await expect(phone.row("live dose")).toHaveCount(0);
  await phone.log("nurofen", "test dose");
  await expect.poll(() => database.notes()).toEqual(["test dose"]);
  await phone.page.locator("#accountBtn").click();
  await phone.page.getByRole("button", { name: "Sign out" }).click();
  await expect(phone.page.locator("#signInForm")).toBeVisible();
  expect(await phone.page.evaluate(() => localStorage.getItem("medtracker-outbox"))).toBe(liveOutbox);
});

test("typed text is shown as text, never run as code", async ({ database, newPhone }) => {
  const code = '"><img src=x onerror="window.hacked=1">';
  await database.put("v2/medicines/custom-1", { name: code, emoji: code, colour: code, updatedAt: 1, updatedBy: "x" }); // as if the rules had failed
  const phone = await newPhone();
  await phone.open();
  await phone.log("calpol", code);
  await expect(phone.page.locator(".log-note")).toHaveText(code);
  await phone.tile("custom-1").click();
  await phone.page.locator("#doseNoteInput").fill(code);
  await phone.page.evaluate(() => { el("app").dataset.screen = ""; render(); }); // draw it again from scratch
  await expect(phone.page.locator("#doseNoteInput")).toHaveValue(code);
  await phone.page.locator("#logDoseBtn").click();
  await phone.page.locator("#addMedBtn").click();
  await phone.page.locator("#newMedName").fill(code);
  await phone.page.locator("#cancelAddMed").click();
  await phone.page.locator("#addMedBtn").click();
  await expect(phone.page.locator("#newMedName")).toHaveValue(code);
  await expect(phone.page.locator("#app img")).toHaveCount(0);
  expect(await phone.page.evaluate(() => window.hacked)).toBeUndefined();
});
