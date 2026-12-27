// When the app says the next dose is allowed. Clock times are UK time.
const { test, expect, dose, HOUR } = require("./helpers");

const NOON = Date.parse("2027-01-15T12:00:00Z");
const ago = hours => NOON - hours * HOUR;

// name, now, medicine, dose times, doses counted, countdown shown
const cases = [
  ["the gap after one dose", NOON, "calpol", [ago(1)], "1/4", "Next dose in 3h 0m (15:00)"],
  ["no wait once the gap has passed", NOON, "calpol", [ago(4)], "1/4", null],
  ["at the maximum, waits for the oldest dose to drop out", NOON, "calpol", [ago(23), ago(17), ago(11), ago(5)], "4/4", "Next dose in 1h 0m (13:00)"],
  ["at the maximum and inside the gap, the later time wins", NOON, "calpol", [ago(23), ago(17), ago(11), ago(1)], "4/4", "Next dose in 3h 0m (15:00)"],
  ["a dose exactly 24 hours ago no longer counts", NOON, "calpol", [ago(24), ago(17), ago(11), ago(5)], "3/4", null],
  ["a dose one minute inside 24 hours still counts", NOON, "calpol", [ago(24) + 60000, ago(17), ago(11), ago(5)], "4/4", "Next dose in 1m (12:01)"],
  ["Nurofen uses its own gap", NOON, "nurofen", [ago(2)], "1/3", "Next dose in 4h 0m (16:00)"],
  ["Nurofen uses its own maximum", NOON, "nurofen", [ago(22), ago(14), ago(7)], "3/3", "Next dose in 2h 0m (14:00)"],
  ["across midnight", "2027-01-16T01:00:00Z", "calpol", ["2027-01-15T22:30:00Z"], "1/4", "Next dose in 1h 30m (02:30)"],
  // Clocks go forward at 01:00 on 28 March 2027: 23:00 plus four real hours is 04:00.
  ["when the clocks go forward", "2027-03-28T00:30:00Z", "calpol", ["2027-03-27T23:00:00Z"], "1/4", "Next dose in 2h 30m (04:00)"],
  // Clocks go back at 02:00 on 31 October 2027: 23:00 plus four real hours is 02:00.
  ["when the clocks go back", "2027-10-30T23:30:00Z", "calpol", ["2027-10-30T22:00:00Z"], "1/4", "Next dose in 2h 30m (02:00)"],
];

for (const [name, now, medId, times, counted, countdown] of cases) {
  test(name, async ({ database, newPhone }) => {
    await database.fill({ logs: times.map(t => dose(medId, t)) });
    const phone = await newPhone({ now });
    await phone.open();
    await expect(phone.tile(medId).locator(".dose-bar-label")).toHaveText(`${counted} in 24h`);
    if (countdown) await expect(phone.tile(medId).locator(".quick-countdown")).toHaveText(countdown);
    else await expect(phone.tile(medId).locator(".quick-countdown")).toHaveCount(0);
  });
}

test("one medicine's doses do not affect another", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", ago(1)), dose("antibiotics", ago(1))] });
  const phone = await newPhone({ now: NOON });
  await phone.open();
  await expect(phone.tile("nurofen")).toContainText("0/3 in 24h");
  await expect(phone.tile("nurofen").locator(".quick-countdown")).toHaveCount(0);
  await expect(phone.tile("antibiotics").locator(".quick-countdown")).toHaveCount(0);
});

test("a backdated dose counts from the time entered", async ({ database, newPhone }) => {
  const phone = await newPhone({ now: "2027-01-16T00:30:00Z" });
  await phone.open();
  await phone.log("calpol", "late entry", "2027-01-15T23:00");
  await expect(phone.tile("calpol").locator(".quick-countdown")).toHaveText("Next dose in 2h 30m (03:00)");
  await expect(phone.page.locator(".day-label")).toHaveText("Yesterday");
  await expect.poll(async () => (await database.logs()).map(l => l.time)).toEqual(["2027-01-15T23:00:00.000Z"]);
});

test("a dose given too soon is warned about but can still be logged", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", ago(1), "first")] });
  const phone = await newPhone({ now: NOON });
  await phone.open();
  await phone.tile("calpol").click();
  await expect(phone.page.getByText("Minimum 4h gap not yet reached")).toBeVisible();
  await expect(phone.page.locator("#logDoseBtn")).toHaveText("Too Soon — Log Anyway");
  await phone.page.locator("#logDoseBtn").click();
  await expect.poll(async () => (await database.logs()).length).toBe(2);
});

test("deleting a dose clears its countdown", async ({ database, newPhone }) => {
  await database.fill({ logs: [dose("calpol", ago(1), "mistake")] });
  const phone = await newPhone({ now: NOON });
  await phone.open();
  await phone.remove("mistake");
  await expect(phone.tile("calpol").locator(".quick-countdown")).toHaveCount(0);
  await expect.poll(async () => (await database.logs()).length).toBe(0);
});
