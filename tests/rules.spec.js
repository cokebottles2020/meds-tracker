// Every database rule, allowed and refused.
const { test, expect, dose } = require("./helpers");

const MINUTE = 60000;
const now = () => Date.now();

// Checks a list of [what it is, who, method, where, value, allowed].
async function check(database, cases) {
  for (const [name, person, method, where, value, allowed] of cases) {
    expect.soft(await database.allows(person, method, where, value), name).toBe(allowed);
  }
}
const without = (record, key) => { const copy = { ...record }; delete copy[key]; return copy; };

let member, other, stranger;
test.beforeEach(async ({ database }) => {
  [member, other] = database.people;
  stranger = await database.addPerson("Not", "Member", { member: false, named: false });
});

const newDose = (extra = {}) => ({ medId: "calpol", at: now(), note: "5ml", by: member.uid, createdAt: now(), updatedAt: now(), updatedBy: member.uid, ...extra });
const newMed = (extra = {}) => ({ name: "Made up", emoji: "💊", colour: "#8B5CF6", updatedAt: now(), updatedBy: member.uid, ...extra });
const places = ["", "medtracker", "medtracker/logs", "v2", "v2/meta/schema", "v2/members", "v2/profiles", "v2/medicines", "v2/doses", "v2/doses/one", "v2/restoring", "somewhere-else"];

test("reading: members only", async ({ database }) => {
  await database.put("medtracker", { logs: [{ id: "old-1", medId: "calpol", time: "2026-01-01T10:00:00Z" }] });
  await database.put("v2/doses/one", newDose());
  await database.put(`v2/members/${stranger.uid}/note`, "left, but not marked active");
  const turnedOff = await database.addPerson("Turned", "Off");
  await database.put(`v2/members/${turnedOff.uid}/active`, false);
  const outside = ["", "somewhere-else"]; // not even members can read these
  await check(database, places.flatMap(where => [
    [`member reads /${where}`, member, "GET", where, undefined, !outside.includes(where)],
    [`not on the list reads /${where}`, stranger, "GET", where, undefined, false],
    [`turned off reads /${where}`, turnedOff, "GET", where, undefined, false],
    [`not signed in reads /${where}`, null, "GET", where, undefined, false],
  ]));
});

test("writing: only members, and only as themselves", async ({ database }) => {
  await check(database, [
    ["member adds a dose", member, "PUT", "v2/doses/one", newDose(), true],
    ["the other member adds a dose", other, "PUT", "v2/doses/two", newDose({ by: other.uid, updatedBy: other.uid }), true],
    ["member adds a medicine", member, "PUT", "v2/medicines/custom-1", newMed(), true],
    ["not on the list adds a dose", stranger, "PUT", "v2/doses/three", newDose({ by: stranger.uid, updatedBy: stranger.uid }), false],
    ["not on the list adds a medicine", stranger, "PUT", "v2/medicines/custom-3", newMed({ updatedBy: stranger.uid }), false],
    ["not on the list adds a name", stranger, "PUT", `v2/profiles/${stranger.uid}`, { firstName: "Not", surname: "Member" }, false],
    ["not signed in adds a dose", null, "PUT", "v2/doses/three", newDose(), false],
    ["not signed in adds a medicine", null, "PUT", "v2/medicines/custom-3", newMed(), false],
    ["a dose logged in the other person's name", member, "PUT", "v2/doses/three", newDose({ by: other.uid }), false],
    ["a change made in the other person's name", member, "PUT", "v2/doses/three", newDose({ updatedBy: other.uid }), false],
    ["a medicine changed in the other person's name", member, "PUT", "v2/medicines/custom-3", newMed({ updatedBy: other.uid }), false],
  ]);
});

test("version 1 doses: marked as imported, added once, and changed only like any other", async ({ database }) => {
  const old = extra => newDose({ by: "imported", source: "v1", at: 1775204100000, createdAt: 1775204100000, updatedAt: 1775204100000, ...extra });
  const put = (name, who, id, record, allowed) => [name, who, "PUT", "v2/doses/" + id, record, allowed];
  await check(database, [
    put("a member adds one", member, "one", old(), true),
    put("someone not on the list adds one", stranger, "two", old({ updatedBy: stranger.uid }), false),
    put("not signed in", null, "two", old(), false),
    put("in the other person's name", member, "two", old({ updatedBy: other.uid }), false),
    put("imported, without saying from where", member, "two", without(old(), "source"), false),
    put("from version 1, but logged by someone", member, "two", old({ by: member.uid }), false),
    put("from somewhere else", member, "two", old({ source: "v3" }), false),
    put("the other parent edits it", other, "one", old({ note: "edited", updatedAt: now(), updatedBy: other.uid }), true),
    put("adding it again over the edit", member, "one", old(), false),
    put("dropping where it came from", member, "one", without(old({ updatedAt: now() }), "source"), false),
    put("deleting, which only hides it", member, "one", old({ updatedAt: now() + 1, deletedAt: now() }), true),
  ]);
  await database.put("v2/doses/normal", newDose());
  await check(database, [put("an ordinary dose becoming an imported one", member, "normal", newDose({ source: "v1", updatedAt: now() + 1 }), false)]);
});

test("restoring: records go back exactly as they were, only while restoring", async ({ database }) => {
  const mine = `v2/restoring/${member.uid}`;
  const theirs = newDose({ by: other.uid, updatedBy: other.uid });
  const gone = newDose({ by: "someone-who-left", updatedBy: "someone-who-left" });
  const missing = await database.addPerson("Missing", "Name", { named: false });
  const name = { firstName: "Missing", surname: "Name" };
  const put = (what, who, where, record, allowed) => [what, who, "PUT", where, record, allowed];
  await check(database, [
    put("the other parent's dose, before starting", member, "v2/doses/a", theirs, false),
    put("a missing name, before starting", member, `v2/profiles/${missing.uid}`, name, false),
    put("starting at a made-up time", member, mine, now() + 864e5, false),
    put("starting for the other parent", member, `v2/restoring/${other.uid}`, { ".sv": "timestamp" }, false),
    put("starting without being on the list", stranger, `v2/restoring/${stranger.uid}`, { ".sv": "timestamp" }, false),
    put("starting", member, mine, { ".sv": "timestamp" }, true),
    put("the other parent's dose", member, "v2/doses/a", theirs, true),
    put("a dose by someone who has left", member, "v2/doses/b", gone, true),
    put("a medicine they changed", member, "v2/medicines/custom-1", newMed({ updatedBy: other.uid }), true),
    put("a missing name", member, `v2/profiles/${missing.uid}`, name, true),
    put("changing a name that is there", member, `v2/profiles/${other.uid}`, { firstName: "A", surname: "B" }, false),
    put("an older version of a dose", member, "v2/doses/a", { ...theirs, updatedAt: theirs.updatedAt - 1 }, false),
    put("changing who logged it", member, "v2/doses/a", { ...theirs, by: member.uid }, false),
    put("a dose that isn't valid", member, "v2/doses/c", { ...theirs, at: 0 }, false),
    ["erasing a dose", member, "DELETE", "v2/doses/a", undefined, false],
    ["replacing the whole list", member, "PUT", "v2/doses", { c: theirs }, false],
    put("the other parent, who is not restoring", other, "v2/doses/c", newDose(), false),
    ["finishing", member, "DELETE", mine, undefined, true],
    put("the other parent's dose, after finishing", member, "v2/doses/c", theirs, false),
  ]);
  await database.put(mine, now() - 61 * MINUTE); // never finished: it runs out after an hour
  await check(database, [put("the other parent's dose, an hour later", member, "v2/doses/c", theirs, false)]);
});

test("nothing can be wiped, by anyone", async ({ database }) => {
  await database.put("medtracker", { logs: [{ id: "old-1", medId: "calpol", time: "2026-01-01T10:00:00Z" }] });
  await database.put("v2/doses/one", newDose());
  await database.put("v2/medicines/custom-1", newMed());
  const before = await database.get("");
  const everywhere = [...places, "v2/medicines/custom-1", `v2/profiles/${member.uid}`, `v2/members/${member.uid}`];
  await check(database, [
    ...everywhere.map(where => [`member deletes /${where}`, member, "DELETE", where, undefined, false]),
    ["replaces the whole list with one dose", member, "PUT", "v2/doses", { two: newDose() }, false],
    ["replaces the whole list with nothing", member, "PUT", "v2/doses", {}, false],
    ["replaces every medicine", member, "PUT", "v2/medicines", { two: newMed() }, false],
    ["replaces everything", member, "PUT", "v2", { doses: { two: newDose() } }, false],
    ["deletes one dose as part of an update to the list", member, "PATCH", "v2/doses", { one: null }, false],
    ["empties a dose", member, "PUT", "v2/doses/one", {}, false],
    ...["medId", "at", "by", "createdAt", "updatedAt", "updatedBy"].map(key => [`removes a dose's ${key}`, member, "DELETE", "v2/doses/one/" + key, undefined, false]),
    ...["name", "emoji", "colour", "updatedAt", "updatedBy"].map(key => [`removes a medicine's ${key}`, member, "DELETE", "v2/medicines/custom-1/" + key, undefined, false]),
  ]);
  expect(await database.get("")).toEqual(before);
});

test("version 1's history, the members list and the format number cannot be changed from the app", async ({ database }) => {
  await check(database, [
    ["version 1 history", member, "PUT", "medtracker", { logs: [] }, false],
    ["one version 1 dose", member, "PUT", "medtracker/logs/0", { id: "a", medId: "calpol", time: "2026-01-01T10:00:00Z" }, false],
    ["letting someone in", member, "PUT", `v2/members/${stranger.uid}/active`, true, false],
    ["letting yourself in", stranger, "PUT", `v2/members/${stranger.uid}/active`, true, false],
    ["turning someone off", member, "PUT", `v2/members/${other.uid}/active`, false, false],
    ["the format number", member, "PUT", "v2/meta/schema", 3, false],
    ["a new place", member, "PUT", "somewhere-else", 1, false],
    ["a new place inside version 2", member, "PUT", "v2/other", 1, false],
  ]);
});

test("names: your own only, both required", async ({ database }) => {
  const mine = `v2/profiles/${member.uid}`;
  await check(database, [
    ["your own", member, "PUT", mine, { firstName: "Alexandra", surname: "O'Example-Smith" }, true],
    ["the other person's", member, "PUT", `v2/profiles/${other.uid}`, { firstName: "A", surname: "B" }, false],
    ["no surname", member, "PUT", mine, { firstName: "A" }, false],
    ["no first name", member, "PUT", mine, { surname: "B" }, false],
    ["empty", member, "PUT", mine, { firstName: "", surname: "B" }, false],
    ["only spaces", member, "PUT", mine, { firstName: "A", surname: "   " }, false],
    ["50 letters", member, "PUT", mine, { firstName: "a".repeat(50), surname: "b".repeat(50) }, true],
    ["51 letters", member, "PUT", mine, { firstName: "a".repeat(51), surname: "B" }, false],
    ["51 letters in the surname", member, "PUT", mine, { firstName: "A", surname: "b".repeat(51) }, false],
    ["not text", member, "PUT", mine, { firstName: 1, surname: "B" }, false],
    ["anything extra", member, "PUT", mine, { firstName: "A", surname: "B", email: "a@example.com" }, false],
  ]);
});

test("doses are checked", async ({ database }) => {
  let n = 0;
  const add = (name, record, allowed, id = "dose-" + ++n) => [name, member, "PUT", "v2/doses/" + id, record, allowed];
  await check(database, [
    add("everything filled in", newDose({ amount: "5ml", deletedAt: now() }), true),
    add("only what is required", without(newDose(), "note"), true),
    add("backdated a week", newDose({ at: now() - 7 * 864e5 }), true),
    add("4 minutes ahead, for a phone whose clock is fast", newDose({ at: now() + 4 * MINUTE }), true),
    add("6 minutes ahead", newDose({ at: now() + 6 * MINUTE }), false),
    ...["medId", "at", "by", "createdAt", "updatedAt", "updatedBy"].map(key => add("no " + key, without(newDose(), key), false)),
    ...["at", "createdAt", "updatedAt", "deletedAt"].flatMap(key => [add(key + " as text", newDose({ [key]: "yesterday" }), false), add(key + " as zero", newDose({ [key]: 0 }), false)]),
    ...["medId", "amount", "note"].map(key => add(key + " as a number", newDose({ [key]: 5 }), false)),
    add("code as the medicine", newDose({ medId: '"><script>' }), false),
    add("medicine ID of 60 letters", newDose({ medId: "a".repeat(60) }), true),
    add("medicine ID of 61 letters", newDose({ medId: "a".repeat(61) }), false),
    add("note of 2000 letters", newDose({ note: "a".repeat(2000) }), true),
    add("note of 2001 letters", newDose({ note: "a".repeat(2001) }), false),
    add("amount of 100 letters", newDose({ amount: "a".repeat(100) }), true),
    add("amount of 101 letters", newDose({ amount: "a".repeat(101) }), false),
    add("anything extra", newDose({ colour: "red" }), false),
    add("just text", "a dose", false),
    add("ID of 60 letters", newDose(), true, "a".repeat(60)),
    add("ID of 61 letters", newDose(), false, "a".repeat(61)),
    add("ID with code in it", newDose(), false, encodeURIComponent('"><b>')),
  ]);
});

test("editing a dose: either parent can, but who, what and when logged never change", async ({ database }) => {
  const original = newDose({ at: now() - 60 * MINUTE, createdAt: now() - 60 * MINUTE, updatedAt: now() - 60 * MINUTE });
  await database.put("v2/doses/one", original);
  const edit = (extra, by = other) => ({ ...original, updatedAt: now(), updatedBy: by.uid, ...extra });
  const change = (name, who, record, allowed) => [name, who, "PUT", "v2/doses/one", record, allowed];
  await check(database, [
    change("the medicine", member, edit({ medId: "nurofen" }, member), false),
    change("who logged it", other, edit({ by: other.uid }), false),
    change("when it was logged", other, edit({ createdAt: now() }), false),
    change("an edit older than the one stored", other, edit({ updatedAt: original.updatedAt - 1 }), false),
    change("moved into the future", other, edit({ at: now() + 6 * MINUTE }), false),
    change("no longer complete", other, without(edit({}), "at"), false),
    change("the other parent changes the time and note", other, edit({ at: now() - 90 * MINUTE, note: "2.5ml" }), true),
    change("deleting, which only hides it", member, edit({ deletedAt: now() }, member), true),
    change("putting it back", other, edit({ updatedAt: now() + 1 }), true),
    ["only the note, in the other's name", member, "PUT", "v2/doses/one/note", "changed", false],
  ]);
  expect((await database.get("v2/doses/one")).by).toBe(member.uid);
});

test("medicines are checked", async ({ database }) => {
  let n = 0;
  const add = (name, record, allowed, id = "custom-" + ++n) => [name, member, "PUT", "v2/medicines/" + id, record, allowed];
  await check(database, [
    add("everything filled in", newMed({ description: "120mg/5ml", amounts: ["2.5ml", "5ml"], max24h: 4, gapHours: 4.5, order: 1, pinned: true, hidden: false }), true),
    add("only what is required", newMed(), true),
    add("changing a built-in one", newMed({ name: "Calpol" }), true, "calpol"),
    ...["name", "emoji", "colour", "updatedAt", "updatedBy"].map(key => add("no " + key, without(newMed(), key), false)),
    add("blank name", newMed({ name: "  " }), false),
    add("name of 100 letters", newMed({ name: "a".repeat(100) }), true),
    add("name of 101 letters", newMed({ name: "a".repeat(101) }), false),
    add("name as a number", newMed({ name: 1 }), false),
    ...["👨‍👩‍👧‍👦", "👩🏽‍⚕️", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "1️⃣"].map(emoji => add("emoji " + emoji, newMed({ emoji }), true)),
    add("code as the emoji", newMed({ emoji: "<b>" }), false),
    add("emoji too long", newMed({ emoji: "💊".repeat(21) }), false),
    add("emoji as a number", newMed({ emoji: 1 }), false),
    add("colour name", newMed({ colour: "red" }), false),
    add("code as the colour", newMed({ colour: '#8B5CF6"><b>' }), false),
    add("description too long", newMed({ description: "a".repeat(201) }), false),
    add("description as a number", newMed({ description: 1 }), false),
    add("quick amounts as numbers", newMed({ amounts: [5] }), false),
    add("quick amount too long", newMed({ amounts: ["a".repeat(101)] }), false),
    add("quick amounts not in a list", newMed({ amounts: { a: "5ml" } }), false),
    add("100 quick amounts", newMed({ amounts: Array(100).fill("5ml") }), true),
    add("101 quick amounts", newMed({ amounts: Array(101).fill("5ml") }), false),
    ...[0, -1, 1.5, 101, "4"].map(max24h => add("maximum of " + JSON.stringify(max24h), newMed({ max24h }), false)),
    add("maximum of 100", newMed({ max24h: 100 }), true),
    ...[0, -1, 721, "4"].map(gapHours => add("gap of " + JSON.stringify(gapHours), newMed({ gapHours }), false)),
    add("half-hour gap", newMed({ gapHours: 0.5 }), true),
    add("order as text", newMed({ order: "first" }), false),
    add("pinned as text", newMed({ pinned: "yes" }), false),
    add("hidden as text", newMed({ hidden: "yes" }), false),
    add("changed time as text", newMed({ updatedAt: "now" }), false),
    add("changed time as zero", newMed({ updatedAt: 0 }), false),
    add("anything extra", newMed({ icon: "x" }), false),
    add("ID too long", newMed(), false, "a".repeat(61)),
    add("ID with code in it", newMed(), false, encodeURIComponent("<b>")),
    ["an edit older than the one stored", member, "PUT", "v2/medicines/calpol", newMed({ updatedAt: 1000 }), false],
    ["a later edit", member, "PUT", "v2/medicines/calpol", newMed({ updatedAt: now() + 1, hidden: true }), true],
  ]);
});
