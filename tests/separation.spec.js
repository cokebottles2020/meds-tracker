// The test address and the live app share one web address, so check they cannot mix.
const { test, expect, Database, PAGES, ROOT } = require("./helpers");
const fs = require("fs");
const path = require("path");

const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
const setting = (html, key) => html.match(new RegExp(`\\b${key}:\\s*"([^"]*)"`))[1];

test("neither page mentions the other's database", () => {
  const live = read("index.html");
  const page = read("test/index.html");
  for (const key of ["apiKey", "databaseURL", "projectId", "messagingSenderId", "appId"]) {
    expect(setting(live, key)).not.toBe("");
    expect(page).not.toContain(setting(live, key));
    expect(live).not.toContain(setting(page, key));
  }
  // Firebase commands run from this repo must go to the test project.
  expect(JSON.parse(read(".firebaserc")).projects).toEqual({ default: setting(page, "projectId") });
});

test("the live page has version 1's name on the phone, and no sign of being a test", () => {
  const live = read("index.html");
  expect(live).toContain('const STORAGE_NAME = "medtracker";');
  expect(live).toContain('const BACKUP_NAME = "meds-tracker-backup-";');
  expect(live).not.toMatch(/TEST|test-label|testLabel|made-up/);
  expect(read("test/index.html")).toContain('const STORAGE_NAME = "medtracker-test";');
  // Each page's offline file keeps its copies under its own name.
  expect(read("sw.js")).toContain(`const CACHE = "${PAGES[""].cache}";`);
  expect(read("test/sw.js")).toContain(`const CACHE = "${PAGES["test/"].cache}";`);
});

test("version 1's page, kept for the tests, cannot reach a database", () => {
  for (const key of ["apiKey", "databaseURL", "projectId"]) expect(setting(read("tests/version-1.txt"), key)).toBe("made-up");
});

test("the test page is clearly labelled, and the live app is not", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await expect(phone.page.locator("#testLabel")).toBeVisible();
  await expect(phone.page).toHaveTitle("Meds TEST");
  await phone.tile("calpol").click();
  await expect(phone.page.locator("#testLabel")).toBeVisible();
  phone.address = "";
  phone.signedIn = false;
  await phone.open();
  await expect(phone.page.locator("#testLabel")).toHaveCount(0);
  await expect(phone.page).toHaveTitle("Meds Tracker");
});

test("doses, logins and backups on one phone never cross between the two", async ({ database, newPhone }) => {
  const live = new Database(); // a second pretend database, as there will really be two
  await live.start();
  const phone = await newPhone();
  phone.databases[""] = live.ns;
  const use = (address, person) => Object.assign(phone, { address, person, signedIn: false });
  const [testPerson, livePerson] = [database.people[0], live.people[0]];

  use("test/", testPerson);
  await phone.open();
  use("", livePerson);
  await phone.open(); // not signed in by the other page's login: this fills in the form
  await phone.loseSignal();
  await phone.log("calpol", "live dose");
  await phone.page.close();
  use("test/", testPerson);
  await phone.open();
  await expect(phone.row("live dose")).toHaveCount(0);
  await phone.log("nurofen", "test dose");
  expect(await phone.waiting()).toBe(1);

  // Signing out of one leaves the other signed in, with its dose still waiting.
  await phone.page.locator("#accountBtn").click();
  await phone.page.getByRole("button", { name: "Sign out" }).click();
  await phone.page.getByRole("button", { name: "Sign out anyway" }).click();
  await expect(phone.page.locator("#signInForm")).toBeVisible();
  phone.getSignal();
  use("", livePerson).signedIn = true;
  await phone.open();
  await expect(phone.row("live dose")).toHaveCount(1);
  await expect(phone.row("test dose")).toHaveCount(0);
  await expect.poll(() => live.notes()).toEqual(["live dose"]);
  expect(await database.notes()).toEqual([]);

  use("test/", testPerson);
  await phone.open();
  await expect.poll(() => database.notes()).toEqual(["test dose"]);
  expect(await live.notes()).toEqual(["live dose"]);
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
