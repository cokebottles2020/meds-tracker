// Pretend phones for the tests.
//
// Each phone is a separate browser profile running the real page. Its database
// and logins are the Firebase emulator on this machine, with a fresh database and
// made-up accounts for every test. Every other address is blocked, so a test
// cannot reach a real database or a real login.
const { test: base, expect } = require("@playwright/test");
const { randomUUID } = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = "http://localhost/meds-tracker/";
const EMULATOR = "127.0.0.1:9000";
const LOGINS = "http://127.0.0.1:9099";
const PROJECT = "demo-meds-tracker";
const PASSWORD = "made-up-Password-1";
const HOUR = 3600000;

// Points a page at the emulator. Fails if the page's settings have moved, so a
// page can never be tested with its real database address left in.
function pointAtEmulator(html, ns) {
  for (const [key, value] of [["apiKey", "made-up"], ["projectId", PROJECT], ["databaseURL", `ws://${EMULATOR}?ns=${ns}`]]) {
    const setting = new RegExp(`(\\b${key}:\\s*)"[^"]*"`, "g");
    if ((html.match(setting) || []).length !== 1) throw new Error(`Expected one ${key} setting in the page`);
    html = html.replace(setting, `$1"${value}"`);
  }
  return html;
}

const owner = { Authorization: "Bearer owner", "Content-Type": "application/json" };

// Calls the pretend login service.
async function logins(where, body, headers = { "Content-Type": "application/json" }) {
  const res = await fetch(`${LOGINS}/${where}`, { method: body ? "POST" : "GET", headers, body: body && JSON.stringify(body) });
  return res.json();
}
const signInFor = (email, password) => logins("identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=made-up", { email, password, returnSecureToken: true });

class Database {
  constructor() { this.ns = "demo-" + randomUUID(); }
  async request(method, where, body, { token, admin = true } = {}) {
    const auth = token ? `&auth=${token}` : "";
    return fetch(`http://${EMULATOR}/${where}.json?ns=${this.ns}${auth}`, { method, headers: admin && !token ? owner : {}, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async start() {
    const rules = fs.readFileSync(path.join(ROOT, "database.rules.json"), "utf8");
    const res = await fetch(`http://${EMULATOR}/.settings/rules.json?ns=${this.ns}`, { method: "PUT", headers: owner, body: rules });
    if (!res.ok) throw new Error("Rules were refused: " + await res.text());
    // Sets this up the way the owner does in the Firebase console.
    await this.put("v2/meta/schema", 2);
    this.people = [await this.addPerson("Alex", "Example"), await this.addPerson("Sam", "Sample")];
  }
  // Creates an account. Members are on the list; named ones have already said who they are.
  async addPerson(firstName, surname, { member = true, named = true } = {}) {
    const email = `${firstName}-${randomUUID()}@example.com`.toLowerCase();
    const { localId: uid } = await logins(`identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, { email, password: PASSWORD }, owner);
    if (member) await this.put(`v2/members/${uid}/active`, true);
    if (named) await this.put(`v2/profiles/${uid}`, { firstName, surname });
    return { uid, email, password: PASSWORD, token: (await signInFor(email, PASSWORD)).idToken };
  }
  // With full access, skipping the rules.
  async put(where, value) {
    const res = await this.request("PUT", where, value);
    if (!res.ok) throw new Error(await res.text());
  }
  async get(where) { return (await this.request("GET", where)).json(); }
  async fill(doses) {
    await this.put("v2/doses", Object.fromEntries(doses.map(({ id, ...record }) => [id, record])));
  }
  async allDoses() { return Object.entries((await this.get("v2/doses")) || {}).map(([id, d]) => ({ id, ...d })); }
  async doses() { return (await this.allDoses()).filter(d => !d.deletedAt); }
  async notes() { return (await this.doses()).map(d => d.note).sort(); }
  // With only what this person is allowed. No person means someone who is not signed in.
  async allows(person, method, where, value) {
    const { status } = await this.request(method, where, value, { token: person && person.token, admin: false });
    if (![200, 204, 401, 403].includes(status)) throw new Error(`Unexpected reply ${status}`);
    return status < 300;
  }
  // The link that would be in the latest password reset email, as Firebase will send it.
  async resetLink(email) {
    const { oobCodes } = await logins(`emulator/v1/projects/${PROJECT}/oobCodes`);
    const latest = oobCodes.filter(c => c.email === email && c.requestType === "PASSWORD_RESET").pop();
    return latest && `test/?mode=resetPassword&oobCode=${latest.oobCode}&apiKey=made-up&lang=en`;
  }
}

class Phone {
  constructor(context, ns, person) {
    this.context = context;
    this.ns = ns;
    this.person = person;
    this.signal = "on"; // on | off | "no replies"
    this.sockets = new Set();
    this.blocked = [];
  }

  async start() {
    await this.context.route("**/*", route => this.serve(route));
    await this.context.routeWebSocket(/.*/, ws => this.connect(ws));
  }

  async serve(route) {
    const url = route.request().url();
    const login = url.match(/^https:\/\/((?:identitytoolkit|securetoken)\.googleapis\.com\/.*)$/);
    if (login) {
      if (this.signal === "off") return route.abort("internetdisconnected");
      const response = await route.fetch({ url: `${LOGINS}/${login[1]}` }).catch(() => null);
      return response && this.signal === "on" ? route.fulfill({ response }) : route.abort("internetdisconnected");
    }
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
    ws.onMessage(message => {
      if (this.onSend) this.onSend(message); // history.spec.js watches what leaves the phone
      if (this.signal !== "off") server.send(message);
    });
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

  // Opens the page. The first time, signs in the way a person would.
  async open(where = "test/") {
    this.page = await this.context.newPage();
    await this.page.goto(SITE + where);
    if (where !== "test/" || this.signal !== "on") return;
    if (!this.signedIn) await this.signIn();
    await this.synced();
  }
  async signIn({ email, password } = this.person) {
    await this.page.locator("#email").fill(email);
    await this.page.locator("#password").fill(password);
    await this.page.locator("#signInForm [type=submit]").click();
    this.signedIn = true;
  }
  async synced() { await expect(this.status()).toHaveText("Synced"); }
  status() { return this.page.locator(".hero p"); }
  waiting() { return this.page.evaluate(() => JSON.parse(localStorage.getItem("medtracker-test-v2-outbox") || "[]").length); }
  copy() { return this.page.evaluate(() => localStorage.getItem("medtracker-test-v2-copy")); }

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
    await use(async ({ now, as } = {}) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
        locale: "en-GB", timezoneId: "Europe/London",
        serviceWorkers: "block", // offline.spec.js tests that part, with a real server
        permissions: ["local-network-access"], // lets the page reach the emulator on this machine
      });
      if (now) await context.clock.setFixedTime(new Date(now));
      const phone = new Phone(context, database.ns, as || database.people[phones.length % 2]);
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
const dose = (medId, time, note = "", extra = {}) => {
  const at = new Date(time).getTime();
  return { id: "madeup-" + ++count, medId, at, note, by: "someone", createdAt: at, updatedAt: at, updatedBy: "someone", ...extra };
};

module.exports = { test, expect, dose, signInFor, logins, pointAtEmulator, HOUR, PASSWORD, ROOT, SITE };
