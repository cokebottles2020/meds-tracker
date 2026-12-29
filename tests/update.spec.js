// Moving from version 1 to version 2 on the live page, and going back.
// version-1.txt is the page the phones had before go-live.
const { test, expect, PAGES, VERSION_1 } = require("./helpers");

const onVersion1 = async newPhone => { const phone = await newPhone(); phone.files[""] = VERSION_1; return phone; };
const publish = (...phones) => phones.forEach(phone => { phone.files[""] = PAGES[""].file; });
const version = async phone => {
  await phone.page.locator("#accountBtn").click();
  const text = await phone.page.locator(".version").textContent();
  await phone.page.locator("#backBtn").click();
  return text;
};
async function bringAcross(phone) {
  await phone.page.locator("#accountBtn").click();
  await phone.page.getByRole("button", { name: "Bring version 1 history across" }).click();
  await phone.page.getByRole("button", { name: "Bring them across" }).click();
  await expect(phone.page.locator("#jobCard")).toContainText("All across");
  await phone.page.getByRole("button", { name: "Done" }).click();
}

test("updating with everything version 1 can leave waiting: doses, an added medicine and a delete", async ({ database, newPhone }) => {
  const old = { id: "1775204100000old1", medId: "calpol", time: "2026-04-03T08:15:00.000Z", note: "logged by mistake", backdated: false };
  const keep = { ...old, id: "1775204200000old2", note: "kept" };
  await database.put("medtracker", { logs: [old, keep] });
  const phone = await onVersion1(newPhone);
  await phone.loseSignal();
  await phone.open();
  await phone.log("calpol", "waiting");
  await phone.log("nurofen", "waiting, backdated", await phone.page.evaluate(() => toLocalDatetime(new Date(Date.now() - 3 * 3600000))));
  await phone.page.locator("#addMedBtn").click();
  await phone.page.locator("#newMedName").fill("Made up");
  await phone.page.locator("#newMedMax").fill("2");
  await phone.page.locator("#newMedInterval").fill("4.5");
  await phone.page.locator("#confirmAddMed").click();
  await phone.page.locator(".quick-card", { hasText: "Made up" }).click();
  await phone.page.locator("#logDoseBtn").click();
  await phone.page.evaluate(id => deleteLog(id), old.id);
  const times = await phone.page.evaluate(() => state.logs.map(l => [l.id, Date.parse(l.time)]));
  await expect(phone.status()).toContainText("5 waiting to save");
  await phone.page.close();

  publish(phone);
  phone.getSignal();
  await phone.open();
  expect(await version(phone)).toBe("Version 2.0");
  await expect(phone.row("waiting")).toHaveCount(1);
  await expect(phone.row("waiting, backdated").locator(".log-backdated")).toHaveCount(1);
  await expect(phone.page.locator(".quick-card", { hasText: "Made up" })).toContainText("1/2 in 24h");
  await expect.poll(async () => (await database.doses()).map(d => [d.id, d.at]).sort()).toEqual(times.sort()); // same IDs, same times
  for (const d of await database.doses()) expect(d.by).toBe(phone.person.uid);
  expect(await phone.kept("-outbox")).toBeNull();

  await bringAcross(phone); // the delete was waiting for its dose
  await expect.poll(() => phone.waiting()).toBe(0);
  await phone.synced();
  expect((await database.notes()).filter(Boolean)).toEqual(["kept", "waiting", "waiting, backdated"]);
  expect((await database.allDoses()).find(d => d.id === old.id).deletedAt).toBeGreaterThan(0);
});

test("a waiting dose that had in fact reached version 1 is not doubled", async ({ database, newPhone }) => {
  const phone = await onVersion1(newPhone);
  await phone.loseSignal();
  await phone.open();
  await phone.log("calpol", "half saved");
  const [log] = await phone.page.evaluate(() => state.logs);
  await database.put("medtracker/logs/0", log); // it arrived, but the phone never heard back
  await database.put("medtracker/logs/1", { ...log, id: "1775204100000old1", note: "older", time: "2026-04-03T08:15:00.000Z" });
  await phone.page.close();

  publish(phone);
  phone.getSignal();
  await phone.open();
  await expect.poll(() => database.notes()).toEqual(["half saved"]);
  await bringAcross(phone);
  expect(await database.notes()).toEqual(["half saved", "older"]);
});

test("an old copy still open on the other phone: what is logged there is kept, and saved once it updates", async ({ database, newPhone }) => {
  const [a, b] = [await onVersion1(newPhone), await onVersion1(newPhone)];
  await b.open();
  publish(a, b);
  await a.open();
  await a.log("calpol", "on the new version");

  // Version 1 has no login, so once only members can write, its doses wait on the phone.
  await b.log("nurofen", "on the old copy");
  await b.page.evaluate(() => sendOutbox());
  expect(JSON.parse(await b.kept("-outbox"))).toHaveLength(1);
  expect(await database.notes()).toEqual(["on the new version"]);

  await b.page.close();
  await b.open();
  for (const phone of [a, b]) for (const note of ["on the new version", "on the old copy"]) await expect(phone.row(note)).toHaveCount(1);
  await expect.poll(async () => (await database.doses()).map(d => [d.note, d.by]).sort()).toEqual([["on the new version", a.person.uid], ["on the old copy", b.person.uid]]);
});

test("an old copy still open beside the new one, on the same phone, doubles nothing", async ({ database, newPhone }) => {
  const phone = await onVersion1(newPhone);
  await phone.loseSignal();
  await phone.open();
  await phone.log("calpol", "first");
  const oldCopy = phone.page;
  publish(phone);
  phone.getSignal();
  await phone.open();
  await expect(phone.row("first")).toHaveCount(1);
  await phone.remove("first");
  // The old copy still remembers "first" as waiting, and writes it back with a new one.
  const newCopy = phone.page;
  phone.page = oldCopy;
  await phone.log("nurofen", "second");
  phone.page = newCopy;
  expect(JSON.parse(await phone.kept("-outbox"))).toHaveLength(2);
  await phone.page.reload();
  await expect(phone.row("second")).toHaveCount(1);
  await expect.poll(() => database.notes()).toEqual(["second"]); // the deleted one stays deleted
  await phone.synced();
  expect(await database.allDoses()).toHaveLength(2);
});

test("going back to version 1 keeps a waiting version 2 dose on the phone, for when version 2 returns", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  await phone.log("calpol", "waiting in version 2");
  await phone.page.close();
  phone.getSignal();
  phone.files[""] = VERSION_1;
  await phone.open();
  await expect(phone.page.locator("#addMedBtn")).toBeVisible();
  await phone.log("nurofen", "waiting in version 1");
  expect(await phone.waiting()).toBe(1);
  await phone.page.close();

  publish(phone);
  await phone.open();
  await expect.poll(() => database.notes()).toEqual(["waiting in version 1", "waiting in version 2"]);
});

test("going back to version 1 is not blocked by the copy kept for offline use", async ({ website }) => {
  const page = await website.open("");
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await expect.poll(() => website.stored(page, "").then(files => files.length)).toBe(4);
  await page.close();

  // What reverting the pull request does: the old page is back, and sw.js is gone.
  website.files[""] = VERSION_1;
  website.files["sw.js"] = undefined;
  website.version = "old";
  const back = await website.open("");
  await expect(back).toHaveTitle("Meds Tracker old");
  await expect(back.locator("#addMedBtn")).toBeVisible();
  await expect.poll(() => website.stored(back, "").then(files => files.length)).toBe(3); // version 1's page and two Firebase files
  await back.close();
  await website.loseSignal();
  const offline = await website.open("");
  await expect(offline).toHaveTitle("Meds Tracker old");
  await expect(offline.locator("#addMedBtn")).toBeVisible();
});
