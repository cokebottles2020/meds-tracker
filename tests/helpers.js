// Pretend phones for the tests.
//
// Each phone is a separate browser profile running the real page. Its database
// is the Firebase emulator on this machine, with a fresh one for every test.
// Every other address is blocked, so a test cannot reach a real database.
const { test: base, expect } = require("@playwright/test");
const { randomUUID } = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = "http://localhost/meds-tracker/";
const EMULATOR = "127.0.0.1:9000";
const HOUR = 3600000;

// Points a page at the emulator. Fails if the page's settings have moved, so a
// page can never be tested with its real database address left in.
function pointAtEmulator(html, ns) {
  for (const [key, value] of [["apiKey", "made-up"], ["projectId", "demo-meds-tracker"], ["databaseURL", `ws://${EMULATOR}?ns=${ns}`]]) {
    const setting = new RegExp(`(\\b${key}:\\s*)"[^"]*"`, "g");
    if ((html.match(setting) || []).length !== 1) throw new Error(`Expected one ${key} setting in the page`);
    html = html.replace(setting, `$1"${value}"`);
  }
  return html;
}

class Database {
  constructor() { this.ns = "demo-" + randomUUID(); }
  async request(method, where, body, headers = { Authorization: "Bearer owner" }) {
    return fetch(`http://${EMULATOR}/${where}.json?ns=${this.ns}`, { method, headers, body });
  }
  async start() {
    const rules = fs.readFileSync(path.join(ROOT, "database.rules.json"), "utf8");
    const res = await this.request("PUT", ".settings/rules", rules);
    if (!res.ok) throw new Error("Rules were refused: " + await res.text());
  }
  async fill(data) {
    const res = await this.request("PUT", "medtracker", JSON.stringify(data));
    if (!res.ok) throw new Error(await res.text());
  }
  async logs() {
    const data = await (await this.request("GET", "medtracker")).json();
    return Object.values((data && data.logs) || {});
  }
  // Writes the way a stranger or the app would: with no special access.
  async writeAsAnyone(where, value) {
    return (await this.request("PUT", where, JSON.stringify(value), {})).status;
  }
}

class Phone {
  constructor(context, ns) {
    this.context = context;
    this.ns = ns;
    this.signal = "on"; // on | off | "no replies"
    this.sockets = new Set();
    this.blocked = [];
  }

  async start() {
    await this.context.route("**/*", route => this.serve(route));
    await this.context.routeWebSocket(/.*/, ws => this.connect(ws));
  }

  serve(route) {
    const url = route.request().url();
    if (url.startsWith(SITE)) {
      let file = url.slice(SITE.length).split(/[?#]/)[0];
      if (file === "" || file.endsWith("/")) file += "index.html";
      if (!["index.html", "test/index.html"].includes(file)) return route.fulfill({ status: 404 });
      const html = fs.readFileSync(path.join(ROOT, file), "utf8");
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: pointAtEmulator(html, this.ns) });
    }
    const sdk = url.match(/^https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/(firebase-[a-z-]+\.js)$/);
    if (sdk) {
      const { version } = require("firebase/package.json");
      if (sdk[1] !== version) throw new Error(`The page uses Firebase ${sdk[1]} but the tests have ${version}`);
      return route.fulfill({ path: path.join(ROOT, "node_modules/firebase", sdk[2]) });
    }
    // Fonts are expected and not needed. Anything else is reported by the test.
    if (!/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url) && !url.endsWith("/favicon.ico")) this.blocked.push(url);
    return route.abort();
  }

  connect(ws) {
    if (new URL(ws.url()).host !== EMULATOR) { this.blocked.push(ws.url()); return ws.close(); }
    if (this.signal === "off") return ws.close();
    const server = ws.connectToServer();
    this.sockets.add(ws);
    ws.onMessage(message => { if (this.signal !== "off") server.send(message); });
    server.onMessage(message => { if (this.signal === "on") ws.send(message); });
  }

  async loseSignal() {
    this.signal = "off";
    await Promise.all([...this.sockets].map(ws => ws.close().catch(() => {})));
    this.sockets.clear();
  }
  // What this phone sends still arrives, but it never hears back.
  loseReplies() { this.signal = "no replies"; }
  getSignal() { this.signal = "on"; }

  async open(where = "test/") {
    this.page = await this.context.newPage();
    await this.page.goto(SITE + where);
    if (this.signal === "on") await this.synced();
  }
  async synced() { await expect(this.page.locator(".hero p")).toHaveText("Synced"); }

  tile(medId) { return this.page.locator(`[data-med="${medId}"]`); }
  row(note) { return this.page.locator(".log-row", { has: this.page.locator(".log-note", { hasText: new RegExp(`^${note}$`) }) }); }

  async log(medId, note, time) {
    await this.tile(medId).click();
    if (time) await this.page.locator("#doseTimeInput").fill(time);
    await this.page.locator("#doseNoteInput").fill(note);
    await this.page.locator("#logDoseBtn").click();
  }
  async remove(note) {
    await this.row(note).locator("[data-delete]").click();
    await this.row(note).locator("[data-delete-confirm]").click();
  }
}

const test = base.extend({
  database: async ({}, use) => {
    const database = new Database();
    await database.start();
    await use(database);
  },
  newPhone: async ({ browser, database }, use) => {
    const phones = [];
    await use(async ({ now } = {}) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
        locale: "en-GB", timezoneId: "Europe/London",
        permissions: ["local-network-access"], // lets the page reach the emulator on this machine
      });
      if (now) await context.clock.setFixedTime(new Date(now));
      const phone = new Phone(context, database.ns);
      await phone.start();
      phones.push(phone);
      return phone;
    });
    const blocked = phones.flatMap(p => p.blocked);
    for (const phone of phones) await phone.context.close();
    expect(blocked, "the page tried to reach an address it should not").toEqual([]);
  },
});

let count = 0;
const dose = (medId, time, note = "") => ({ id: "madeup-" + ++count, medId, time: new Date(time).toISOString(), note, backdated: false });

module.exports = { test, expect, dose, HOUR, ROOT };
