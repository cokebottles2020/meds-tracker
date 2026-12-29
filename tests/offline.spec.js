// The offline copy: what the phone keeps, and opening with no signal at all.
const { test, expect, dose, pointAtEmulator, HOUR, ROOT } = require("./helpers");
const http = require("http");
const fs = require("fs");
const path = require("path");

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

// A real web server that can be switched off, because the part of the page that
// keeps it on the phone only runs with one.
test("the page itself opens with the website unreachable, and updates when it is back", async ({ database, browser }) => {
  let version = "first";
  const server = http.createServer((req, res) => {
    const where = new URL(req.url, "http://localhost").pathname;
    const local = text => text.replaceAll(/https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\//g, "/firebasejs/").replace("/^https:\\/\\/www\\.gstatic\\.com\\/firebasejs\\//", "/\\/firebasejs\\//");
    const send = (type, body) => { res.setHeader("Content-Type", type); res.end(body); };
    const read = file => fs.readFileSync(path.join(ROOT, file), "utf8");
    if (where === "/meds-tracker/test/") return send("text/html; charset=utf-8", local(pointAtEmulator(read("test/index.html"), database.ns)).replace("made-up doses only", version));
    if (where === "/meds-tracker/test/sw.js") return send("text/javascript", local(read("test/sw.js")));
    if (/^\/firebasejs\/firebase-[a-z-]+\.js$/.test(where)) return send("text/javascript", read("node_modules/firebase/" + path.basename(where)));
    res.statusCode = 404; res.end();
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  const context = await browser.newContext({ permissions: ["local-network-access"] });
  try {
    let signal = true;
    const sockets = new Set();
    await context.route(/googleapis\.com/, async route => {
      const url = route.request().url();
      if (!signal || url.includes("fonts")) return route.abort();
      return route.fulfill({ response: await route.fetch({ url: "http://127.0.0.1:9099/" + url.slice("https://".length) }) });
    });
    await context.routeWebSocket(/.*/, ws => { if (!signal) return ws.close(); ws.connectToServer(); sockets.add(ws); });

    const page = await context.newPage();
    await page.goto(`http://localhost:${port}/meds-tracker/test/`);
    await page.locator("#email").fill(database.people[0].email);
    await page.locator("#password").fill(database.people[0].password);
    await page.locator("#signInForm [type=submit]").click();
    await expect(page.locator(".hero p")).toHaveText("Synced");
    await expect.poll(() => page.evaluate(async () => (await (await caches.open("medtracker-test-page")).keys()).length)).toBe(4); // the page and three Firebase files
    await page.close();

    signal = false;
    await Promise.all([...sockets].map(ws => ws.close().catch(() => {})));
    server.closeAllConnections();
    await new Promise(done => server.close(done));

    const offline = await context.newPage();
    await offline.goto(`http://localhost:${port}/meds-tracker/test/`);
    await expect(offline.locator("#testLabel")).toHaveText("TEST: first");
    await offline.locator('[data-med="calpol"]').click();
    await offline.locator("#doseNoteInput").fill("no website");
    await offline.locator("#logDoseBtn").click();
    await expect(offline.locator(".log-note")).toHaveText("no website");
    await offline.close();

    signal = true;
    version = "second";
    await new Promise(done => server.listen(port, "127.0.0.1", done));
    const back = await context.newPage();
    await back.goto(`http://localhost:${port}/meds-tracker/test/`);
    await expect(back.locator("#testLabel")).toHaveText("TEST: second");
    await expect.poll(() => database.notes()).toEqual(["no website"]);
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
  }
});
