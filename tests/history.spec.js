// Bringing version 1's history across, Back up and Restore.
const { test, expect, dose, PAGES, HOUR } = require("./helpers");
const fs = require("fs");

const DAY = 24 * HOUR;
const SECRET = "zebra-made-up-secret"; // in every private part of a chosen file, to see where it goes

// A made-up version 1 history, in the shape the Firebase console exports.
let n = 0;
const v1Dose = (medId, at, note = "", extra = {}) => ({ id: `${at}v${(n++).toString(36).padStart(3, "0")}`, medId, time: new Date(at).toISOString(), note, backdated: false, ...extra });
const v1Med = (extra = {}) => ({ id: "custom-1790000000000", name: "Made up syrup", color: "#14B8A6", icon: "💊", maxIn24h: 2, minHoursApart: 4.5, ...extra });
const start = Date.parse("2026-04-03T08:15:00Z");
const manyDoses = (many, note = i => `made-up ${i}`) => Array.from({ length: many }, (_, i) => v1Dose(["calpol", "nurofen", "salbutamol"][i % 3], start + i * 5 * HOUR + i, note(i)));

const openAccount = phone => phone.page.locator("#accountBtn").click();
const card = phone => phone.page.locator("#jobCard");
const value = (phone, label) => phone.page.locator("#jobSummary .safety-row", { has: phone.page.getByText(label, { exact: true }) }).locator(".value");
async function findV1(phone) { await openAccount(phone); await phone.page.getByRole("button", { name: "Bring version 1 history across" }).click(); }
async function choose(phone, content, name = "made-up.json") {
  if (!(await phone.page.locator("#restoreFile").count())) await openAccount(phone);
  const chooser = phone.page.waitForEvent("filechooser");
  await phone.page.getByRole("button", { name: "Restore from a file" }).click();
  await (await chooser).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)) });
}
const press = (phone, name) => phone.page.getByRole("button", { name, exact: true }).click();

// Stands in for iPhone's share sheet. `answer` is "save" or "cancel".
async function shareSheet(phone, answer) {
  await phone.context.addInitScript(first => {
    window.shareAnswer = first; window.shared = [];
    navigator.canShare = data => data.files.length === 1;
    navigator.share = async data => {
      if (!navigator.userActivation.isActive) throw new DOMException("needs a tap", "NotAllowedError"); // as iPhone does
      if (Object.keys(data).join() !== "files") throw new Error("only the file should be shared");
      if (window.shareAnswer === "cancel") throw new DOMException("closed", "AbortError");
      window.shared.push({ name: data.files[0].name, type: data.files[0].type, text: await data.files[0].text() });
    };
  }, answer);
}
const shared = phone => phone.page.evaluate(() => window.shared);

// Everything that leaves a phone from now on: web requests, and messages to the database.
function watch(phone) {
  const sent = [];
  phone.page.on("request", r => sent.push(r.url() + " " + (r.postData() || "")));
  phone.onSend = message => sent.push(String(message));
  return sent;
}
// Everything the page has kept on the phone.
const keptOnPhone = phone => phone.page.evaluate(async () => {
  const kept = [location.href, JSON.stringify(history.state), document.cookie, JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((yes, no) => { const r = indexedDB.open(name); r.onsuccess = () => yes(r.result); r.onerror = no; });
    for (const store of db.objectStoreNames) kept.push(JSON.stringify(await new Promise((yes, no) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => yes(r.result); r.onerror = no; })));
    db.close();
  }
  for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) kept.push(r.url);
  return kept.join("\n");
});

const privateFiles = {
  "version 1 export": { medtracker: {
    logs: [...manyDoses(1200, () => SECRET), v1Dose(SECRET, start, SECRET), { ...v1Dose("calpol", start), id: "bad id " + SECRET, note: SECRET }],
    customMeds: [v1Med({ name: SECRET })],
  } },
  "version 2 backup": { app: "meds-tracker", schema: 2, savedAt: start,
    doses: { [SECRET + "-1"]: { ...dose("calpol", start, SECRET), id: undefined }, [SECRET + "-2"]: { medId: SECRET } },
    medicines: { [SECRET]: { name: SECRET, emoji: "💊", colour: "#14B8A6", updatedAt: 1, updatedBy: SECRET } },
    profiles: { [SECRET]: { firstName: SECRET, surname: SECRET } } },
};
for (const [kind, file] of Object.entries(privateFiles)) {
  test(`looking at a file and cancelling sends nothing and keeps nothing: ${kind}`, async ({ database, newPhone }) => {
    await database.fill([dose("calpol", Date.now() - DAY, "already here")]);
    const phone = await newPhone();
    await phone.open();
    await openAccount(phone);
    const before = await database.get("");
    const keptBefore = await keptOnPhone(phone);
    const sent = watch(phone);
    const logged = [];
    phone.page.on("console", m => logged.push(m.text()));

    await choose(phone, file);
    await expect(value(phone, "Doses")).toHaveText(kind === "version 1 export" ? "1,201" : "1");
    await phone.page.evaluate(() => { tick(); dispatchEvent(new Event("online")); }); // what happens if it is left open
    await phone.page.waitForTimeout(2500);
    // Not even something harmless: apart from Firebase's "still here" signal, the phone is silent.
    expect(sent.filter(message => message !== "0")).toEqual([]);
    await press(phone, "Cancel");
    await expect(phone.page.locator("#restoreBtn")).toBeVisible();
    await phone.page.evaluate(() => tick());
    await phone.page.waitForTimeout(1000);

    expect(sent.filter(message => message !== "0")).toEqual([]);
    expect(await database.get("")).toEqual(before);
    const kept = await keptOnPhone(phone);
    expect(kept).not.toContain(SECRET);
    expect(kept.length).toBe(keptBefore.length);
    expect(logged.join()).not.toContain(SECRET);
    expect(await phone.page.evaluate(() => job)).toBeNull();
    expect(await phone.page.content()).not.toContain(SECRET);

    // The same watching does notice a restore, so the checks above mean something.
    await choose(phone, file);
    await press(phone, "Restore");
    await expect.poll(() => sent.join().includes(SECRET)).toBe(true);
  });
}

test("a file can be checked with no signal, and Restore then sends nothing", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  await openAccount(phone);
  await choose(phone, { logs: manyDoses(3, () => SECRET) });
  await expect(value(phone, "New, not in the app yet")).toHaveText("3");
  await press(phone, "Restore");
  await expect(phone.page.getByRole("alert")).toHaveText("This needs a signal. Nothing has been sent.");
  await press(phone, "Cancel");
  phone.getSignal();
  await phone.page.waitForTimeout(3000);
  expect(await database.allDoses()).toEqual([]);
  expect(await keptOnPhone(phone)).not.toContain(SECRET);
});

test("closing the app, going back or signing out forgets the file", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  const file = { logs: manyDoses(3, () => SECRET) };
  await choose(phone, file);
  await phone.page.locator("#backBtn").click();
  expect(await phone.page.evaluate(() => job)).toBeNull();
  await choose(phone, file);
  await expect(value(phone, "Doses")).toHaveText("3");
  await phone.page.reload();
  await phone.synced();
  expect(await phone.page.evaluate(() => job)).toBeNull();
  await choose(phone, file);
  await expect(value(phone, "Doses")).toHaveText("3");
  await database.put(`v2/members/${phone.person.uid}/active`, false);
  await expect(phone.page.getByText("This account doesn't have access.")).toBeVisible();
  expect(await phone.page.evaluate(() => job)).toBeNull();
  expect(await database.allDoses()).toEqual([]);
});

test("the summary gives the numbers to check", async ({ newPhone, address }) => {
  const phone = await newPhone();
  await phone.open();
  await choose(phone, { medtracker: { logs: [...manyDoses(1000), v1Dose("custom-1790000000000", start - DAY)], customMeds: [v1Med()] } });
  await expect(value(phone, "File")).toHaveText("Version 1");
  await expect(value(phone, "Doses")).toHaveText("1,001");
  await expect(value(phone, "First dose")).toHaveText("2 Apr 2026, 09:15"); // 08:15 UTC is 09:15 in a British summer
  await expect(value(phone, "Last dose")).toHaveText("28 Oct 2026, 11:15");
  await expect(value(phone, "Calpol")).toHaveText("334");
  await expect(value(phone, "Nurofen")).toHaveText("333");
  await expect(value(phone, "Salbutamol")).toHaveText("333");
  await expect(value(phone, "Made up syrup")).toHaveText("1");
  await expect(value(phone, "New, not in the app yet")).toHaveText("1,001");
  await expect(value(phone, "Already in the app")).toHaveText("0");
  await expect(card(phone).getByText("Only restore made-up doses here")).toHaveCount(address === "test/" ? 1 : 0);
});

test("files that aren't backups are explained, and typed text in one is never run", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  for (const bad of ["", "not json", "[]", "null", "5", '"text"', "{}", '{"doses": 5}', '{"logs": "x"}']) {
    await choose(phone, bad);
    await expect(phone.page.getByRole("alert"), bad).toHaveText("This isn't a Meds Tracker backup, or the file is damaged.");
    await press(phone, "Close");
  }
  await choose(phone, { app: "meds-tracker", schema: 3, doses: {} });
  await expect(phone.page.getByRole("alert")).toContainText("newer version of the app");
  await press(phone, "Close");

  const code = '<img src=x onerror="window.hacked=1">';
  await choose(phone, { app: "meds-tracker", schema: 2, savedAt: code, doses: { [code]: { medId: code }, constructor: dose("constructor", start, code), "__proto__x": 1 }, medicines: { a: { name: code } }, logs: [v1Dose(code, start), v1Dose("custom-1", start, code)], customMeds: [v1Med({ id: "custom-1", name: code }), v1Med({ id: code, name: code })] });
  await expect(card(phone)).toContainText(code);
  await expect(phone.page.locator("#app img")).toHaveCount(0);
  expect(await phone.page.evaluate(() => window.hacked)).toBeUndefined();
});

test("bringing across 1,200 doses: every one arrives with the same ID, medicine, time and note", async ({ database, newPhone }) => {
  test.setTimeout(90000);
  const notes = ["5ml", "", "  two  spaces ", "“quotes” & <b>bold</b>", "👩🏽‍⚕️ said so", "line\nbreak"];
  const logs = manyDoses(1200, i => notes[i % notes.length]);
  const typedLater = v1Dose("calpol", start + 1, "backdated", { id: `${start + 3 * HOUR}late`, backdated: true });
  const orphan = v1Dose("custom-1780000000000", start + 2, "its medicine was removed");
  const v1 = { logs: [...logs, typedLater, orphan], customMeds: [v1Med()] };
  await database.put("medtracker", v1);
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await expect(value(phone, "Doses")).toHaveText("1,202");
  await expect(card(phone)).toContainText("Nothing has been copied yet");
  expect(await database.allDoses()).toEqual([]);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("Checked 1,202 doses one by one against version 1", { timeout: 60000 });
  await expect(card(phone)).toContainText("Added 1,202 doses.");

  const now = await database.get("v2/doses");
  expect(Object.keys(now).sort()).toEqual(v1.logs.map(l => l.id).sort());
  for (const l of v1.logs) {
    const at = Date.parse(l.time);
    const loggedAt = l === typedLater ? start + 3 * HOUR : at;
    expect(now[l.id]).toEqual({ medId: l.medId, at, by: "imported", source: "v1", createdAt: loggedAt, updatedAt: loggedAt, updatedBy: phone.person.uid, ...(l.note && { note: l.note }) });
  }
  const medicines = await database.get("v2/medicines");
  expect(Object.keys(medicines).sort()).toEqual(["custom-1780000000000", "custom-1790000000000"]);
  expect(medicines["custom-1790000000000"]).toMatchObject({ name: "Made up syrup", colour: "#14B8A6", emoji: "💊", max24h: 2, gapHours: 4.5 });
  expect(medicines["custom-1780000000000"]).toMatchObject({ name: "custom-1780000000000", hidden: true });
  expect(await database.get("medtracker")).toEqual(v1); // untouched

  await press(phone, "Done");
  await expect(phone.page.locator(".log-row")).toHaveCount(1202);
  await expect(phone.page.locator(".log-backdated")).toHaveCount(1);
  await expect(phone.tile("custom-1790000000000")).toHaveCount(1);
  await expect(phone.tile("custom-1780000000000")).toHaveCount(0); // hidden
});

test("running it again adds only late entries, and keeps edits and deletes", async ({ database, newPhone }) => {
  const logs = manyDoses(4);
  await database.put("medtracker", { logs, customMeds: [v1Med()] });
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("All across");
  await press(phone, "Done");
  await phone.remove("made-up 0");
  await expect.poll(async () => (await database.doses()).length).toBe(3);
  await database.put(`v2/doses/${logs[1].id}/note`, "edited here");
  await database.put(`v2/doses/${logs[1].id}/updatedAt`, Date.now());
  await database.put("v2/medicines/custom-1790000000000/name", "Renamed here");

  await findV1(phone); // nothing new, so it only checks
  await expect(card(phone)).toContainText("There was nothing new to add.");
  await expect(card(phone)).toContainText("2 doses had been changed or deleted in the app since. Those changes were kept.");
  await press(phone, "Done");

  await database.put("medtracker/logs/4", v1Dose("nurofen", Date.now() - HOUR, "late, from an old copy"));
  await findV1(phone);
  await expect(value(phone, "New, not in the app yet")).toHaveText("1");
  await expect(value(phone, "Already in the app")).toHaveText("4");
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("Added 1 dose.");
  expect(await database.notes()).toEqual(["edited here", "late, from an old copy", "made-up 2", "made-up 3"]);
  expect((await database.allDoses()).length).toBe(5);
  expect(await database.get("v2/medicines/custom-1790000000000/name")).toBe("Renamed here");
});

test("odd version 1 entries are listed, never guessed, and don't stop the rest", async ({ database, newPhone }) => {
  const good = v1Dose("calpol", start, "good");
  const same = v1Dose("calpol", start + HOUR, "twice");
  await database.put("medtracker", { logs: {
    0: good, 3: same, 4: same, // gaps in the list, and an exact repeat
    5: { ...good, note: "same ID, different note" },
    6: { ...v1Dose("calpol", start), id: null },
    7: { ...v1Dose("calpol", start), time: "yesterday-ish" },
    8: { ...v1Dose("calpol", start), medId: "<b>" },
    9: v1Dose("nurofen", start, "x".repeat(2001)),
    10: v1Dose("nurofen", Date.now() + DAY, "tomorrow"),
    11: "just text",
    12: { id: "no-note", medId: "salbutamol", time: "2026-05-01T10:00:00Z" },
  }, customMeds: [v1Med({ maxIn24h: 200, minHoursApart: -1 })] });
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await expect(value(phone, "Doses")).toHaveText("3");
  await expect(value(phone, "Exact repeats, counted once")).toHaveText("1");
  const problems = ["8 entries to look at", "a different dose has the same ID", "its ID can't be read", "Calpol, no time: its time can't be read", "its medicine can't be read", "its note is too long", "its time is in the future", "Made up syrup”: its limit (200 maximum, -1 hour gap) can't be kept"];
  for (const text of problems) await expect(card(phone)).toContainText(text);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("Finished, with something to look at");
  await expect(card(phone)).toContainText("8 entries to look at");
  expect(await database.notes()).toEqual(["good", "twice", undefined]);
  expect(await database.get("v2/medicines/custom-1790000000000")).not.toHaveProperty("max24h");
});

test("a dose that does not match afterwards is reported", async ({ database, newPhone }) => {
  const logs = manyDoses(3);
  await database.put("medtracker", { logs });
  const converted = l => ({ medId: l.medId, at: Date.parse(l.time), note: l.note, by: "imported", source: "v1", createdAt: Date.parse(l.time), updatedAt: Date.parse(l.time), updatedBy: "x" });
  await database.put(`v2/doses/${logs[0].id}`, { ...converted(logs[0]), at: start + 60000 }); // as if an earlier run had gone wrong
  await database.put(`v2/doses/${logs[1].id}`, { ...converted(logs[1]), note: "wrong" });
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("2 doses don't match");
  await expect(card(phone)).toContainText("Calpol, 3 Apr 2026, 09:15: it doesn't match");
  await expect(card(phone)).toContainText("Version 1's own history hasn't changed.");
});

test("no version 1 history, or no signal, is explained", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await expect(phone.page.getByRole("alert")).toHaveText("No version 1 history was found.");
  await press(phone, "Close");
  await phone.loseSignal();
  await phone.page.locator("#moveBtn").click();
  await expect(phone.page.getByRole("alert")).toContainText("This needs a signal.");
});

test("losing signal, or closing the app, part-way through loses and doubles nothing", async ({ database, newPhone }) => {
  test.setTimeout(90000);
  const logs = manyDoses(400);
  await database.put("medtracker", { logs });
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect.poll(async () => (await database.allDoses()).length, { intervals: [20] }).toBeGreaterThan(20);
  await phone.loseSignal();
  const reached = (await database.allDoses()).length;
  expect(reached).toBeLessThan(400);
  // A dose can still be logged meanwhile.
  await phone.page.locator("#backBtn").click();
  await phone.log("calpol", "logged meanwhile");
  await expect(phone.row("logged meanwhile")).toHaveCount(1);
  await phone.page.close();

  phone.getSignal();
  await phone.open();
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("Checked 400 doses", { timeout: 60000 });
  await expect.poll(async () => (await database.allDoses()).length).toBe(401);
});

test("signal lost and found again part-way carries on by itself, and the other phone keeps up", async ({ database, newPhone }) => {
  test.setTimeout(90000);
  await database.put("medtracker", { logs: manyDoses(400) });
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await findV1(a);
  await press(a, "Bring them across");
  await expect.poll(async () => (await database.allDoses()).length, { intervals: [20] }).toBeGreaterThan(20);
  await a.loseSignal();
  await expect(a.page.locator("#jobProgress")).toContainText("Waiting for a signal");
  await b.log("nurofen", "from the other phone");
  a.getSignal();
  await expect(card(a)).toContainText("Checked 400 doses", { timeout: 60000 });
  await press(a, "Done");
  for (const phone of [a, b]) await expect(phone.page.locator(".log-row")).toHaveCount(401);
});

test("a delete left over from version 1 is applied once its dose is across, and dropped if there is no such dose", async ({ database, newPhone, address }) => {
  const logs = manyDoses(2);
  await database.put("medtracker", { logs });
  const queuedAt = Date.now() - HOUR;
  const phone = await newPhone();
  await phone.context.addInitScript(([key, value]) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem(key, value); } },
    [PAGES[address].storage + "-outbox", JSON.stringify([{ queuedAt, type: "deleteLog", id: logs[0].id }, { queuedAt, type: "deleteLog", id: "already-gone" }])]);
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  await phone.signIn();
  await expect(phone.status()).toHaveText("Synced · 2 waiting to save");
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("All across");
  await expect.poll(() => phone.waiting()).toBe(0);
  expect(await database.notes()).toEqual(["made-up 1"]);
  expect((await database.allDoses()).length).toBe(2);
});

// A bit of everything a real history will have, logged by both parents.
async function mixedHistory(database) {
  const [a, b] = database.people;
  const by = person => ({ by: person.uid, updatedBy: person.uid });
  await database.fill([
    dose("calpol", start, "by one", by(a)), dose("nurofen", start + HOUR, "by the other", by(b)),
    dose("nurofen", start + 2 * HOUR, "", { ...by(a), updatedBy: b.uid, amount: "5ml", updatedAt: start + DAY }),
    dose("custom-1", start + 3 * HOUR, "deleted", { ...by(b), updatedAt: start + DAY, deletedAt: start + DAY }),
    dose("old-1", start + 4 * HOUR, "imported", { by: "imported", source: "v1", updatedBy: b.uid }),
  ]);
  await database.put("v2/medicines", {
    "custom-1": { name: "Made up", emoji: "👨‍👩‍👧‍👦", colour: "#8B5CF6", description: "120mg/5ml", amounts: ["2.5ml", "5ml"], max24h: 4, gapHours: 4.5, order: 1, pinned: true, hidden: false, updatedAt: start, updatedBy: b.uid },
    "old-1": { name: "Old", emoji: "💊", colour: "#888888", hidden: true, updatedAt: start, updatedBy: a.uid },
  });
}
const history = async database => { const { doses, medicines, profiles } = await database.get("v2"); return { doses, medicines, profiles }; };

test("a backup restores to an empty database exactly", async ({ database, newPhone, address }) => {
  await mixedHistory(database);
  const before = await history(database);
  const phone = await newPhone();
  await shareSheet(phone, "save");
  await phone.open();
  await openAccount(phone);
  await expect(phone.page.locator("#backupNote")).toHaveText("No backup has been made on this phone yet.");
  await press(phone, "Back up");
  await expect(phone.page.locator("#backupNote")).toHaveText("Backed up 5 doses, including 1 deleted.");
  const [backup] = await shared(phone);
  expect(backup.name).toMatch(address === "test/" ? /^meds-tracker-TEST-backup-\d{4}-\d\d-\d\d-\d{4}\.json$/ : /^meds-tracker-backup-\d{4}-\d\d-\d\d-\d{4}\.json$/);
  expect(backup.type).toBe("application/json");

  // Everything lost, including the other parent's name.
  await database.put("v2/doses", null);
  await database.put("v2/medicines", null);
  await database.put(`v2/profiles/${database.people[1].uid}`, null);
  await phone.page.reload();
  await phone.synced();
  await openAccount(phone);
  await expect(phone.page.locator("#backupNote")).toContainText("Last backup made on this phone: ");
  await choose(phone, backup.text);
  await expect(value(phone, "File")).toContainText("Backup made ");
  await expect(value(phone, "Doses")).toHaveText("5, including 1 deleted");
  await press(phone, "Restore");
  await expect(card(phone)).toContainText("Checked 5 doses one by one against the file");
  expect(await shared(phone)).toEqual([]); // nothing here to back up first
  expect(await history(database)).toEqual(before);
  await expect.poll(() => database.get("v2/restoring")).toBeNull(); // the special permission is handed back
});

test("restoring adds what is missing, keeps the latest of each dose, and removes nothing", async ({ database, newPhone }) => {
  await mixedHistory(database);
  const phone = await newPhone();
  await shareSheet(phone, "save");
  await phone.open();
  await openAccount(phone);
  await press(phone, "Back up");
  await expect(phone.page.locator("#backupNote")).toContainText("Backed up");
  const file = JSON.parse((await shared(phone))[0].text);
  const [one, two, three, four] = Object.keys(file.doses);
  file.doses[two].note = "changed later, in the file";
  file.doses[two].updatedAt = start + 5 * DAY;
  await database.put(`v2/doses/${one}/note`, "changed later, here");
  await database.put(`v2/doses/${one}/updatedAt`, start + 9 * DAY);
  await database.put(`v2/doses/${three}`, null);
  await database.put("v2/doses/new-one", { ...file.doses[one], note: "logged since" });
  await expect.poll(() => phone.page.evaluate(() => "new-one" in server.doses)).toBe(true);

  await choose(phone, file);
  await expect(value(phone, "New, not in the app yet")).toHaveText("1");
  await expect(value(phone, "Changed more recently in the file")).toHaveText("1");
  await expect(value(phone, "Already in the app")).toHaveText("3");

  // Closing the share sheet stops it: nothing is sent.
  const before = await database.get("");
  await phone.page.evaluate(() => { window.shareAnswer = "cancel"; });
  await press(phone, "Restore");
  await expect(phone.page.getByRole("alert")).toContainText("Nothing has been restored.");
  expect(await database.get("")).toEqual(before);

  await phone.page.evaluate(() => { window.shareAnswer = "save"; });
  await press(phone, "Restore");
  await expect(card(phone)).toContainText("Added 1 dose and updated 1.");
  await expect(card(phone)).toContainText("1 dose had been changed or deleted in the app since.");
  const safety = JSON.parse((await shared(phone)).pop().text);
  expect(safety.doses).toEqual(before.v2.doses); // what was here before, saved first
  const now = await database.get("v2/doses");
  expect(now[one].note).toBe("changed later, here");
  expect(now[two]).toEqual(file.doses[two]);
  expect(now[three]).toEqual(file.doses[three]);
  expect(now[four].deletedAt).toBe(file.doses[four].deletedAt);
  expect(now["new-one"].note).toBe("logged since");
  expect(Object.keys(now).length).toBe(6);
});

test("a dose deleted since the backup stays deleted", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", start, "mistake")]);
  const phone = await newPhone();
  await phone.open();
  const file = { app: "meds-tracker", schema: 2, savedAt: start, ...(await history(database)) };
  await phone.remove("mistake");
  await expect.poll(() => database.notes()).toEqual([]);
  await choose(phone, file);
  await expect(card(phone)).toContainText("Everything in this file is already in the app.");
  await expect(phone.page.locator("#jobConfirm")).toHaveCount(0);
});

test("exports from the Firebase console can be restored", async ({ database, newPhone }) => {
  const logs = manyDoses(3);
  const phone = await newPhone();
  await phone.open();
  await choose(phone, { logs, customMeds: [v1Med()] }); // exported from inside /medtracker
  await press(phone, "Restore");
  await expect(card(phone)).toContainText("Checked 3 doses");
  expect(await database.notes()).toEqual(["made-up 0", "made-up 1", "made-up 2"]);
  const everything = await database.get(""); // exported from the top
  delete everything.v2.medicines; // the app knows this medicine's name even if the file doesn't
  everything.medtracker = { logs: [...logs, v1Dose("custom-1790000000000", start + 9 * DAY, "only in version 1")] };
  everything.v2.doses[logs[0].id].note = "edited";
  everything.v2.doses[logs[0].id].updatedAt = Date.now();
  await press(phone, "Done");
  await choose(phone, everything);
  await expect(value(phone, "Doses")).toHaveText("4");
  await expect(value(phone, "Made up syrup")).toHaveText("1");
  await phone.page.evaluate(() => { navigator.canShare = () => false; });
  const download = phone.page.waitForEvent("download"); // no share sheet, so the safety backup is downloaded
  await press(phone, "Restore");
  expect(Object.keys(JSON.parse(fs.readFileSync(await (await download).path(), "utf8")).doses).length).toBe(3);
  await expect(card(phone)).toContainText("Added 1 dose and updated 1.");
  expect(await database.notes()).toEqual(["edited", "made-up 1", "made-up 2", "only in version 1"]);
});

test("a backup includes a dose still waiting, and says when the phone is offline", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await shareSheet(phone, "save");
  await phone.open();
  await phone.loseSignal();
  await phone.log("calpol", "waiting");
  await openAccount(phone);
  await press(phone, "Back up");
  await expect(phone.page.locator("#backupNote")).toContainText("Backed up 1 dose. This phone is offline");
  expect((await shared(phone))[0].text).toContain('"waiting"');
  await phone.page.evaluate(() => { window.shareAnswer = "cancel"; });
  await press(phone, "Back up");
  await expect(phone.page.locator("#backupNote")).toHaveText("Backup cancelled. No file was saved.");
});

test("if the database's rules are out of date, both say so and change nothing", async ({ database, newPhone }) => {
  await database.put("medtracker", { logs: manyDoses(2) });
  const res = await database.request("GET", ".settings/rules");
  const rules = (await res.text()).replaceAll("restoring", "not-there").replaceAll("'imported'", "'not-there'");
  await database.request("PUT", ".settings/rules", JSON.parse(rules.replace(/^\s*\/\/.*$/gm, "")));
  const phone = await newPhone();
  await phone.open();
  await findV1(phone);
  await press(phone, "Bring them across");
  await expect(card(phone)).toContainText("2 doses don't match");
  await expect(card(phone)).toContainText("The database refused 2 records.");
  await press(phone, "Done");
  await choose(phone, { logs: manyDoses(2) });
  await press(phone, "Restore");
  await expect(phone.page.getByRole("alert")).toHaveText("The database refused to start. Nothing has been changed.");
  expect(await database.allDoses()).toEqual([]);
});
