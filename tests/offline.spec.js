// The offline copy: what the phone keeps, and opening with no signal at all.
const { test, expect, dose, Database, PAGES, HOUR } = require("./helpers");

const NOON = Date.parse("2026-01-15T12:00:00Z");

test("opens with no signal: history, countdown and when it last synced", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", NOON - HOUR, "morning")]);
  const phone = await newPhone({ now: NOON });
  await phone.open();
  await expect(phone.row("morning")).toHaveCount(1);
  await phone.page.close();
  await phone.loseSignal();

  await phone.context.clock.setFixedTime(new Date(NOON + 2 * HOUR));
  await phone.open();
  await expect(phone.row("morning")).toHaveCount(1);
  await expect(phone.tile("calpol").locator(".quick-countdown")).toHaveText("Next dose in 1h 0m (15:00)");
  await expect(phone.page.locator("#accountBtn")).toHaveText("AE");
  await phone.context.clock.setFixedTime(new Date(NOON + 2 * HOUR + 6000));
  await expect(phone.status()).toHaveText("Offline, last synced 12:00");
  await phone.context.clock.setFixedTime(new Date(NOON + 24 * HOUR));
  await phone.page.reload();
  await phone.context.clock.setFixedTime(new Date(NOON + 24 * HOUR + 6000));
  await expect(phone.status()).toHaveText("Offline, last synced Yesterday 12:00");
});

test("a full phone gives up the copy before it gives up a dose", async ({ database, newPhone }) => {
  const old = Array.from({ length: 1000 }, (_, i) => dose("nurofen", Date.now() - (i + 2) * 24 * HOUR, "old " + i));
  await database.fill([dose("calpol", Date.now() - HOUR, "earlier"), ...old]);
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  // Leaves 100 letters free: too few for a dose, enough for Firebase's own small note about its connection.
  await phone.page.evaluate(() => {
    let size = 6e6;
    while (size >= 1) try { localStorage.setItem("filler", (localStorage.getItem("filler") || "") + "x".repeat(size)); } catch (e) { size = Math.floor(size / 2); }
    localStorage.setItem("filler", localStorage.getItem("filler").slice(100));
  });
  await phone.log("nurofen", "kept");
  expect(await phone.waiting()).toBe(1);
  expect(await phone.copy()).toBeNull();
  await expect(phone.row("kept")).toHaveCount(1);
  await expect(phone.row("earlier")).toHaveCount(1);
  phone.getSignal();
  await expect.poll(() => database.notes()).toEqual(expect.arrayContaining(["earlier", "kept", "old 999"]));
});

const TITLES = { "test/": "Meds TEST", "": "Meds Tracker" };
const FIREBASE_FILES = ["app", "auth", "database"].map(part => `/firebasejs/firebase-${part}-compat.js`);
const everythingFor = address => [...FIREBASE_FILES, "/meds-tracker/" + address].sort();

async function signIn(page, { email, password }) {
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#signInForm [type=submit]").click();
  await expect(page.locator(".hero p")).toHaveText("Synced");
}
async function log(page, note) {
  await page.locator('[data-med="calpol"]').click();
  await page.locator("#doseNoteInput").fill(note);
  await page.locator("#logDoseBtn").click();
  await expect(page.locator(".log-note", { hasText: note })).toHaveCount(1);
}

test("the page itself opens with the website unreachable, and updates when it is back", async ({ database, website, address }) => {
  const page = await website.open(address);
  await signIn(page, database.people[0]);
  await expect.poll(() => website.stored(page, address)).toEqual(everythingFor(address));
  await page.close();

  await website.loseSignal();
  const offline = await website.open(address);
  await expect(offline).toHaveTitle(TITLES[address] + " first");
  await log(offline, "no website");
  await offline.close();

  website.version = "second";
  await website.getSignal();
  const back = await website.open(address);
  await expect(back).toHaveTitle(TITLES[address] + " second");
  await expect.poll(() => database.notes()).toEqual(["no website"]);
});

// The live page's offline file is also offered the test page and the mockup, because of
// where it sits. This runs twice, starting with a different page each time.
test("both pages open offline as themselves, whichever was opened first", async ({ database, website, address }) => {
  const second = address === "" ? "test/" : "";
  const otherDatabase = new Database(); // the two pages have separate databases
  await otherDatabase.start();
  website.databases[second] = otherDatabase.ns;
  const people = { [address]: database.people[0], [second]: otherDatabase.people[0] };

  for (const where of [address, second]) {
    const page = await website.open(where);
    await expect(page).toHaveTitle(TITLES[where] + " first");
    await signIn(page, people[where]);
    await expect.poll(() => website.stored(page, where)).toEqual(everythingFor(where));
    await page.close();
  }
  const lab = await website.open("docs/design-lab.html");
  await expect(lab).not.toHaveTitle(/Meds Tracker first|Meds TEST/);
  // Each keeps its own page, and nobody keeps the mockup.
  for (const where of ["", "test/"]) expect(await website.stored(lab, where)).toEqual(everythingFor(where));
  expect((await lab.evaluate(() => caches.keys())).sort()).toEqual(Object.values(PAGES).map(p => p.cache).sort());
  await lab.close();

  await website.loseSignal();
  for (const where of [second, address, second]) {
    const page = await website.open(where);
    await expect(page).toHaveTitle(TITLES[where] + " first");
    await expect(page.locator("#testLabel")).toHaveCount(where === "test/" ? 1 : 0);
    if (await page.locator(".log-row").count() === 0) await log(page, where === "" ? "live dose" : "test dose");
    await expect(page.locator(".log-row")).toHaveCount(1);
    await page.close();
  }
  // Nothing is shown in place of a page that isn't kept.
  await expect(website.open("docs/design-lab.html")).rejects.toThrow(/ERR_CONNECTION_REFUSED/);

  await website.getSignal();
  for (const where of ["", "test/"]) await (await website.open(where)).waitForFunction(() => document.querySelector(".hero p")?.textContent.trim() === "Synced");
  await expect.poll(() => (address === "" ? database : otherDatabase).notes()).toEqual(["live dose"]);
  await expect.poll(() => (address === "" ? otherDatabase : database).notes()).toEqual(["test dose"]);
});

test("the live page's offline file leaves the test page alone, even before the test page has its own", async ({ website }) => {
  website.files["test/sw.js"] = undefined; // as if it never arrived
  const live = await website.open("");
  await expect.poll(() => website.stored(live, "")).toEqual(everythingFor(""));
  await live.waitForFunction(() => navigator.serviceWorker.controller);
  const page = await website.open("test/");
  await expect(page).toHaveTitle("Meds TEST first");
  expect(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL)).toMatch(/\/meds-tracker\/sw\.js$/); // so it was asked, and stood aside
  expect(await website.stored(page, "")).toEqual(everythingFor(""));
  expect(await page.evaluate(() => caches.keys())).toEqual([PAGES[""].cache]);
  await website.loseSignal();
  await expect(website.open("test/")).rejects.toThrow(/ERR_CONNECTION_REFUSED/); // an error, never the live page
  for (const where of ["", "index.html", "?from=home-screen"]) await expect(await website.open(where)).toHaveTitle("Meds Tracker first");
});
