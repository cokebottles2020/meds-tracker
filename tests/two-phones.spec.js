// No dose may be lost or doubled, whatever the signal does.
const { test, expect, dose, PAGES } = require("./helpers");

test("both phones logging at the same moment keeps every dose", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now() - 864e5, "earlier")]);
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  for (const n of [1, 2, 3]) await Promise.all([a.log("calpol", `a${n}`), b.log("nurofen", `b${n}`)]);

  const all = ["a1", "a2", "a3", "b1", "b2", "b3", "earlier"];
  await expect.poll(() => database.notes()).toEqual(all);
  for (const phone of [a, b]) for (const note of all) await expect(phone.row(note)).toHaveCount(1);
});

test("a dose logged with no signal is kept and sent later", async ({ database, newPhone }) => {
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await a.loseSignal();
  await a.log("calpol", "no signal");
  await b.log("nurofen", "meanwhile");
  await expect(a.row("no signal")).toHaveCount(1);
  await expect(a.status()).toContainText("1 waiting to save");
  await expect.poll(() => database.notes()).toEqual(["meanwhile"]);

  a.getSignal();
  await expect.poll(() => database.notes()).toEqual(["meanwhile", "no signal"]);
  await expect(a.row("meanwhile")).toHaveCount(1);
  await expect(b.row("no signal")).toHaveCount(1);
  await a.synced();
});

test("a dose survives closing the app while offline", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now() - 864e5, "earlier")]);
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  await phone.log("calpol", "then closed");
  await phone.page.close();

  await phone.open(); // still offline
  await expect(phone.row("then closed")).toHaveCount(1);
  await phone.page.close();
  expect(await database.notes()).toEqual(["earlier"]);

  phone.getSignal();
  await phone.open();
  await expect.poll(() => database.notes()).toEqual(["earlier", "then closed"]);
});

test("signal lost part-way through a save does not double the dose", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  phone.loseReplies();
  await phone.log("calpol", "half saved");
  await expect.poll(() => database.notes()).toEqual(["half saved"]); // it arrived, but the phone does not know
  await phone.loseSignal();
  await expect(phone.status()).toContainText("1 waiting to save");

  phone.getSignal();
  await phone.synced();
  await expect.poll(() => phone.waiting()).toBe(0);
  expect(await database.notes()).toEqual(["half saved"]);
  await expect(phone.row("half saved")).toHaveCount(1);
});

test("closing the app part-way through a save does not double the dose", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  phone.loseReplies();
  await phone.log("calpol", "half saved");
  await expect.poll(() => database.notes()).toEqual(["half saved"]);
  await phone.page.close();

  phone.getSignal();
  await phone.open();
  await expect.poll(() => phone.waiting()).toBe(0);
  expect(await database.notes()).toEqual(["half saved"]);
});

test("deleting on one phone does not disturb a dose logged on the other", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now() - 864e5, "mistake"), dose("calpol", Date.now() - 2 * 864e5, "keep")]);
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await a.loseSignal();
  await a.remove("mistake");
  await b.log("nurofen", "new");
  await expect.poll(() => database.notes()).toEqual(["keep", "mistake", "new"]);
  a.getSignal();
  await expect.poll(() => database.notes()).toEqual(["keep", "new"]);
  await expect(b.row("mistake")).toHaveCount(0);
});

test("deleting hides a dose but keeps it in the database", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now() - 864e5, "only one")]);
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await expect(b.row("only one")).toHaveCount(1);
  await a.remove("only one");
  await expect(b.row("only one")).toHaveCount(0); // version 1 kept showing this until reopened
  expect(await database.allDoses()).toMatchObject([{ note: "only one", deletedAt: expect.any(Number), updatedBy: a.person.uid }]);
});

test("a save sent twice does not bring back a dose the other phone deleted", async ({ database, newPhone }) => {
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  a.loseReplies();
  await a.log("calpol", "half saved");
  await expect(b.row("half saved")).toHaveCount(1);
  await a.loseSignal();
  await b.remove("half saved");
  await expect.poll(() => database.notes()).toEqual([]);
  a.getSignal();
  await a.synced();
  await expect.poll(() => a.waiting()).toBe(0);
  await expect(a.row("half saved")).toHaveCount(0);
  expect(await database.notes()).toEqual([]);
  expect(await database.allDoses()).toHaveLength(1);
});

test("a delete works even if the other phone's clock is ahead", async ({ database, newPhone }) => {
  const ahead = Date.now() + 3600000;
  await database.fill([dose("calpol", Date.now() - 60000, "mistake", { updatedAt: ahead })]);
  const phone = await newPhone();
  await phone.open();
  await phone.remove("mistake");
  await expect.poll(() => database.notes()).toEqual([]);
});

test("a dose the database refuses is kept, explained, and does not block others", async ({ database, newPhone }) => {
  const phone = await newPhone({ now: Date.now() + 3600000 }); // this phone's clock is an hour fast
  await phone.open();
  await phone.log("calpol", "too far ahead");
  await expect(phone.page.getByText("A change could not be saved")).toBeVisible();
  await expect(phone.status()).toContainText("1 waiting to save");
  await phone.log("nurofen", "fine", await phone.page.evaluate(() => toLocalDatetime(new Date(Date.now() - 2 * 3600000))));
  await expect.poll(() => database.notes()).toEqual(["fine"]);
  await expect.poll(() => phone.waiting()).toBe(1);
});

test("nothing is written if the data belongs to a newer version of the app", async ({ database, newPhone }) => {
  await database.put("v2/meta/schema", 3);
  const phone = await newPhone();
  await phone.open();
  await expect(phone.page.getByText("This app is out of date")).toBeVisible();
  await phone.log("calpol", "waits");
  await expect(phone.row("waits")).toHaveCount(1);
  await phone.page.waitForTimeout(1000);
  expect(await database.allDoses()).toEqual([]);
  expect(await phone.waiting()).toBe(1);
});

test("changes version 1 had not finished sending are carried over once", async ({ database, newPhone, address }) => {
  const queuedAt = Date.now() - 60000;
  const old = [
    { queuedAt, type: "addLog", log: { id: "1798000000000abcd", medId: "custom-1", time: new Date(queuedAt).toISOString(), note: "from version 1", backdated: false } },
    { queuedAt, type: "addMed", med: { id: "custom-1", name: "Old one", color: "#14B8A6", icon: "💊", maxIn24h: 2, minHoursApart: null } },
    { queuedAt, type: "deleteLog", id: "still-in-version-1" },
  ];
  const phone = await newPhone();
  await phone.context.addInitScript(([key, value]) => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem(key, value); } }, [PAGES[address].storage + "-outbox", JSON.stringify(old)]);
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  await phone.signIn();
  await expect(phone.row("from version 1")).toHaveCount(1);
  await expect(phone.tile("custom-1")).toContainText("1/2 in 24h");
  await expect.poll(() => database.allDoses()).toEqual([{ id: "1798000000000abcd", medId: "custom-1", at: queuedAt, note: "from version 1", by: phone.person.uid, createdAt: queuedAt, updatedAt: queuedAt, updatedBy: phone.person.uid }]);
  await expect.poll(() => phone.waiting()).toBe(1); // the delete waits until version 1's history is brought across
  expect(await database.get("v2/medicines/custom-1")).toMatchObject({ name: "Old one", colour: "#14B8A6", emoji: "💊", max24h: 2 });
  expect(await phone.kept("-outbox")).toBeNull();
});

test("typing a note is never interrupted, while warnings still keep up", async ({ database, newPhone }) => {
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await a.tile("calpol").click();
  const note = a.page.locator("#doseNoteInput");
  await note.pressSequentially("5");
  await expect(a.page.locator("#logDoseBtn")).toHaveText("Log Calpol Now");

  await b.log("calpol", "from the other phone");
  await expect(a.page.locator("#logDoseBtn")).toHaveText("Too Soon — Log Anyway");
  await a.loseSignal();
  await a.page.evaluate(() => tick()); // what the 15 second timer does
  await expect(note).toBeFocused();
  await a.page.keyboard.type("ml");
  await expect(note).toHaveValue("5ml");
  a.getSignal();
  await a.page.locator("#logDoseBtn").click();
  await expect.poll(() => database.notes()).toEqual(["5ml", "from the other phone"]);

  await a.page.locator("#addMedBtn").click();
  await a.page.locator("#newMedName").pressSequentially("Made ");
  await b.log("nurofen", "another");
  await expect.poll(() => a.page.evaluate(() => state.logs.length)).toBe(3);
  await a.page.keyboard.type("up");
  await expect(a.page.locator("#newMedName")).toHaveValue("Made up");
});
