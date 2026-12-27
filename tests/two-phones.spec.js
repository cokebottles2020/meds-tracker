// No dose may be lost or doubled, whatever the signal does.
const { test, expect, dose } = require("./helpers");

const notes = async database => (await database.logs()).map(l => l.note).sort();

test("both phones logging at the same moment keeps every dose", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", Date.now() - 864e5, "earlier")] });
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  for (const n of [1, 2, 3]) await Promise.all([a.log("calpol", `a${n}`), b.log("nurofen", `b${n}`)]);

  const all = ["a1", "a2", "a3", "b1", "b2", "b3", "earlier"];
  await expect.poll(() => notes(database)).toEqual(all);
  for (const phone of [a, b]) for (const note of all) await expect(phone.row(note)).toHaveCount(1);
});

test("a dose logged with no signal is kept and sent later", async ({ database, newPhone }) => {
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await a.loseSignal();
  await a.log("calpol", "no signal");
  await b.log("nurofen", "meanwhile");
  await expect(a.row("no signal")).toHaveCount(1);
  await expect(a.page.locator(".hero p")).toContainText("1 waiting to save");
  await expect.poll(() => notes(database)).toEqual(["meanwhile"]);

  a.getSignal();
  await expect.poll(() => notes(database)).toEqual(["meanwhile", "no signal"]);
  await expect(a.row("meanwhile")).toHaveCount(1);
  await expect(b.row("no signal")).toHaveCount(1);
  await a.synced();
});

test("a dose survives closing the app while offline", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", Date.now() - 864e5, "earlier")] });
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  await phone.log("calpol", "then closed");
  await phone.page.close();

  await phone.open(); // still offline
  await expect(phone.row("then closed")).toHaveCount(1);
  await phone.page.close();
  expect(await notes(database)).toEqual(["earlier"]);

  phone.getSignal();
  await phone.open();
  await expect.poll(() => notes(database)).toEqual(["earlier", "then closed"]);
});

test("signal lost part-way through a save does not double the dose", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  phone.loseReplies();
  await phone.log("calpol", "half saved");
  await expect.poll(() => notes(database)).toEqual(["half saved"]); // it arrived, but the phone does not know
  await phone.loseSignal();
  await expect(phone.page.locator(".hero p")).toContainText("1 waiting to save");

  phone.getSignal();
  await phone.synced();
  await expect.poll(() => phone.page.evaluate(() => localStorage.getItem("medtracker-test-outbox"))).toBe("[]");
  expect(await notes(database)).toEqual(["half saved"]);
  await expect(phone.row("half saved")).toHaveCount(1);
});

test("closing the app part-way through a save does not double the dose", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  phone.loseReplies();
  await phone.log("calpol", "half saved");
  await expect.poll(() => notes(database)).toEqual(["half saved"]);
  await phone.page.close();

  phone.getSignal();
  await phone.open();
  await expect.poll(() => phone.page.evaluate(() => localStorage.getItem("medtracker-test-outbox"))).toBe("[]");
  expect(await notes(database)).toEqual(["half saved"]);
});

test("deleting on one phone does not disturb a dose logged on the other", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", Date.now() - 864e5, "mistake"), dose("calpol", Date.now() - 2 * 864e5, "keep")] });
  const [a, b] = [await newPhone(), await newPhone()];
  await Promise.all([a.open(), b.open()]);
  await a.loseSignal();
  await a.remove("mistake");
  await b.log("nurofen", "new");
  await expect.poll(() => notes(database)).toEqual(["keep", "mistake", "new"]);
  a.getSignal();
  await expect.poll(() => notes(database)).toEqual(["keep", "new"]);
  await expect(b.row("mistake")).toHaveCount(0);
});
