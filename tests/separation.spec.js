// The test address and the live app share one web address, so check they cannot mix.
const { test, expect, dose, ROOT } = require("./helpers");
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

  await phone.open("test/");
  await expect(phone.row("live dose")).toHaveCount(0);
  await phone.log("nurofen", "test dose");
  await phone.page.close();

  phone.getSignal();
  await phone.open("test/");
  await expect.poll(async () => (await database.logs()).map(l => l.note)).toEqual(["test dose"]);
  expect(await phone.page.evaluate(() => localStorage.getItem("medtracker-outbox"))).toBe(liveOutbox);
});

test("typed text is shown as text, never run as code", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.log("calpol", '<img src=x onerror="window.hacked=1">');
  await expect(phone.page.locator(".log-note")).toHaveText('<img src=x onerror="window.hacked=1">');
  expect(await phone.page.evaluate(() => window.hacked)).toBeUndefined();
});

test("the test database accepts only plain doses and medicines", async ({ database }) => {
  const good = dose("calpol", Date.now(), "5ml");
  const med = { id: "custom-1", name: "Made up", color: "#8B5CF6", icon: "💊", maxIn24h: 2 };
  const allowed = 200, refused = 401;
  expect(await database.writeAsAnyone("medtracker", { logs: [good], customMeds: [med] })).toBe(allowed);
  expect(await database.writeAsAnyone("somewhere-else", { a: 1 })).toBe(refused);
  for (const bad of [
    { logs: [{ ...good, id: '"><script>' }] },
    { logs: [{ ...good, medId: '"><script>' }] },
    { logs: [{ ...good, time: "yesterday" }] },
    { logs: [{ ...good, extra: 1 }] },
    { customMeds: [{ ...med, color: 'red"><script>' }] },
    { customMeds: [{ ...med, icon: "<script>" }] },
    { other: 1 },
  ]) expect(await database.writeAsAnyone("medtracker", bad), JSON.stringify(bad)).toBe(refused);
  expect(await database.logs()).toEqual([good]);
});
