// Signing in, passwords, names, and who gets in.
const { test, expect, dose, signInFor, logins, PASSWORD } = require("./helpers");

test.beforeAll(async () => {
  // New Firebase projects never reveal whether an email has an account. The pretend one must match.
  const res = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v2/projects/demo-meds-tracker/config?updateMask=emailPrivacyConfig", {
    method: "PATCH", headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ emailPrivacyConfig: { enableImprovedEmailPrivacy: true } }),
  });
  expect((await res.json()).emailPrivacyConfig.enableImprovedEmailPrivacy).toBe(true);
});

const attributes = locator => locator.evaluate(e => ({ type: e.type, name: e.name, autocomplete: e.autocomplete, label: e.labels[0] && e.labels[0].textContent, inForm: !!e.form }));

test("the sign-in form has what iPhone's Passwords app looks for", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.loseSignal();
  await phone.open();
  const { page } = phone;
  expect(await attributes(page.locator("#email"))).toEqual({ type: "email", name: "username", autocomplete: "username", label: "Email", inForm: true });
  expect(await attributes(page.locator("#password"))).toEqual({ type: "password", name: "current-password", autocomplete: "current-password", label: "Password", inForm: true });
  await expect(page.locator("form")).toHaveCount(1);
  await expect(page.locator("form")).toHaveAttribute("method", "post"); // a password can never end up in the address
  for (const field of ["#email", "#password"]) expect(await page.locator(field).evaluate(e => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16); // iPhone zooms in below this
});

test("show password, pasting, and signing in with the keyboard's Go key", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.context.grantPermissions(["clipboard-read", "clipboard-write", "local-network-access"]);
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  const { page } = phone;
  const password = page.locator("#password");
  await page.locator("#email").fill(phone.person.email);
  await page.evaluate(text => navigator.clipboard.writeText(text), PASSWORD);
  await password.focus();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(password).toHaveValue(PASSWORD);

  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue(PASSWORD);
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");

  await password.press("Enter");
  await phone.synced();
  await expect(password).toHaveCount(0); // the form going away is what prompts the phone to save it
});

test("the form is left alone while it is being filled in", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.context.clock.install();
  await phone.loseSignal();
  await phone.open();
  await phone.page.locator("#email").fill("half@typed");
  await phone.context.clock.runFor(60000); // the home screen redraws every 15 seconds
  await expect(phone.page.locator("#email")).toHaveValue("half@typed");
  await expect(phone.page.locator("#email")).toBeFocused();
});

test("wrong details and no signal are explained, without revealing who has an account", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.loseSignal();
  await phone.open();
  const { page } = phone;
  await phone.signIn();
  await expect(page.getByRole("alert")).toHaveText("No signal. Try again when you're back online.");
  phone.getSignal();
  await phone.signIn({ email: phone.person.email, password: "wrong" });
  await expect(page.getByRole("alert")).toHaveText("That email or password isn't right.");
  await phone.signIn({ email: "nobody@example.com", password: "wrong" });
  await expect(page.getByRole("alert")).toHaveText("That email or password isn't right.");
  expect(await phone.copy()).toBeNull();
  await phone.signIn();
  await phone.synced();
});

test("staying signed in after closing the app", async ({ newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.page.close();
  await phone.open(); // signs in only the first time
  await expect(phone.page.locator("#signInForm")).toHaveCount(0);
});

test("the first sign-in asks for both names, and they can be changed later", async ({ database, newPhone }) => {
  const person = await database.addPerson("New", "Person", { named: false });
  const phone = await newPhone({ as: person });
  await phone.page?.close();
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  await phone.signIn();
  const { page } = phone;
  await expect(page.getByRole("heading", { name: "What's your name?" })).toBeVisible();
  expect((await attributes(page.locator("#firstName"))).autocomplete).toBe("given-name");
  expect((await attributes(page.locator("#surname"))).autocomplete).toBe("family-name");
  await page.locator("#firstName").fill("  Jo ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#namesForm")).toBeVisible(); // surname is required
  await page.locator("#surname").fill("   ");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter both names.");
  await page.locator("#surname").fill("Bloggs");
  await page.getByRole("button", { name: "Save" }).click();
  await phone.synced();
  await expect(page.locator("#accountBtn")).toHaveText("JB");
  await expect.poll(() => database.get(`v2/profiles/${person.uid}`)).toEqual({ firstName: "Jo", surname: "Bloggs" });

  await page.locator("#accountBtn").click();
  await expect(page.getByText(/^Version /)).toBeVisible();
  await page.locator("#firstName").fill('<img src=x onerror="window.hacked=1">');
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#accountBtn")).toHaveText("<B");
  await page.locator("#accountBtn").click();
  await expect(page.locator("#firstName")).toHaveValue('<img src=x onerror="window.hacked=1">');
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("an account that isn't on the members list sees no data", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now(), "private")]);
  const person = await database.addPerson("Not", "Member", { member: false, named: false });
  const phone = await newPhone({ as: person });
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  await phone.signIn();
  const { page } = phone;
  await expect(page.getByText("This account doesn't have access.")).toBeVisible();
  expect(await page.content()).not.toContain("private");
  expect(await phone.copy()).toBeNull();

  // Still refused after reopening, and let in once the owner adds them.
  await page.reload();
  await expect(page.getByText("This account doesn't have access.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("This account doesn't have access.")).toBeVisible();
  await database.put(`v2/members/${person.uid}/active`, true);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "What's your name?" })).toBeVisible();
});

test("someone taken off the list loses access straight away", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now(), "private")]);
  const phone = await newPhone();
  await phone.open();
  await expect(phone.row("private")).toHaveCount(1);
  await database.put(`v2/members/${phone.person.uid}/active`, false);
  await expect(phone.page.getByText("This account doesn't have access.")).toBeVisible();
  expect(await phone.page.content()).not.toContain("private");
  expect(await phone.copy()).toBeNull();
  await phone.page.getByRole("button", { name: "Sign out" }).click();
  await expect(phone.page.locator("#signInForm")).toBeVisible();
});

test("signing out clears the history from the phone", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now(), "private")]);
  const phone = await newPhone();
  await phone.open();
  await expect(phone.row("private")).toHaveCount(1);
  expect(await phone.copy()).toContain("private");
  await phone.page.locator("#accountBtn").click();
  await phone.page.getByRole("button", { name: "Sign out" }).click();
  await expect(phone.page.getByText("You're signed out.")).toBeVisible();
  expect(await phone.page.evaluate(() => JSON.stringify(localStorage))).not.toContain("private");
  await phone.page.reload();
  await expect(phone.page.locator("#signInForm")).toBeVisible();
});

test("signing out with a dose still waiting warns first and never loses it", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  const { page } = phone;
  await phone.loseSignal();
  await phone.log("calpol", "waiting");
  await page.locator("#accountBtn").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "1 waiting to save" })).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in" }).click();
  await expect(phone.row("waiting")).toHaveCount(1);

  await page.locator("#accountBtn").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign out anyway" }).click();
  await expect(page.locator("#signInForm")).toBeVisible();
  await expect(page.getByText("1 waiting to save")).toBeVisible();
  expect(await phone.copy()).toBeNull();

  // The other parent signing in here neither sees it nor saves it in their name.
  phone.getSignal();
  await phone.signIn(database.people[1]);
  await phone.synced();
  await expect(phone.row("waiting")).toHaveCount(0);
  expect(await database.notes()).toEqual([]);
  await page.locator("#accountBtn").click();
  await page.getByRole("button", { name: "Sign out" }).click();

  await phone.signIn();
  await phone.synced();
  await expect.poll(() => database.doses()).toMatchObject([{ note: "waiting", by: phone.person.uid }]);
  expect(await phone.waiting()).toBe(0);
});

test("signing out just after logging saves the dose first", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.log("calpol", "just now");
  await phone.page.locator("#accountBtn").click();
  await phone.page.getByRole("button", { name: "Sign out" }).click();
  await expect(phone.page.getByText("You're signed out.")).toBeVisible();
  expect(await database.notes()).toEqual(["just now"]);
});

test("resetting a password on our own page (built, but not in use)", async ({ database, newPhone }) => {
  await database.fill([dose("calpol", Date.now(), "private")]);
  const phone = await newPhone();
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  const { page, person } = phone;
  await page.locator("#email").fill(person.email);
  await page.getByRole("button", { name: "Forgotten password" }).click();
  await expect(page.locator("#email")).toHaveValue(person.email); // no need to type it twice
  await page.getByRole("button", { name: "Email me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  const link = await database.resetLink(person.email);
  await page.goto("http://localhost/meds-tracker/" + link);
  await expect(page.locator("#email")).toHaveValue(person.email);
  expect(await attributes(page.locator("#email"))).toEqual({ type: "email", name: "username", autocomplete: "username", label: "Email", inForm: true });
  expect(await attributes(page.locator("#password"))).toEqual({ type: "password", name: "new-password", autocomplete: "new-password", label: "New password", inForm: true });
  await expect(page.locator("#testLabel")).toBeVisible();

  await page.locator("#password").fill("short");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("alert")).toContainText("too weak");
  await page.getByRole("button", { name: "Show password" }).click();
  await page.locator("#password").fill("a-New-made-up-1");
  await page.getByRole("button", { name: "Save new password" }).click();

  await expect(page.getByText("Your new password is saved.")).toBeVisible();
  expect(page.url()).toBe("http://localhost/meds-tracker/test/"); // the used link is not left in the address
  await phone.signIn({ email: person.email, password: "a-New-made-up-1" });
  await phone.synced();
  await expect(phone.row("private")).toHaveCount(1);
  expect((await signInFor(person.email, PASSWORD)).error.message).toBe("INVALID_LOGIN_CREDENTIALS");

  // The same link again.
  await page.goto("http://localhost/meds-tracker/" + link);
  await expect(page.getByRole("heading", { name: "This link no longer works" })).toBeVisible();
  await page.getByRole("button", { name: "Send a new link" }).click();
  await expect(page.getByRole("heading", { name: "Forgotten password" })).toBeVisible();
});

test("asking for a reset link does not reveal who has an account", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.loseSignal();
  await phone.open();
  phone.getSignal();
  await phone.page.getByRole("button", { name: "Forgotten password" }).click();
  await phone.page.locator("#email").fill("nobody@example.com");
  await phone.page.getByRole("button", { name: "Email me a link" }).click();
  await expect(phone.page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  expect(await database.resetLink("nobody@example.com")).toBeUndefined();
});

test("a phone whose login has ended asks again, and keeps a waiting dose", async ({ database, newPhone }) => {
  const phone = await newPhone();
  await phone.open();
  await phone.loseSignal();
  await phone.log("calpol", "waiting");
  await phone.page.close();
  // What Firebase does to other phones after a password reset.
  await logins("identitytoolkit.googleapis.com/v1/projects/demo-meds-tracker/accounts:update", { localId: phone.person.uid, disableUser: true }, { Authorization: "Bearer owner", "Content-Type": "application/json" });
  phone.getSignal();
  phone.signedIn = true;
  phone.page = await phone.context.newPage();
  await phone.page.goto("http://localhost/meds-tracker/test/");
  await expect(phone.page.getByText("Please sign in again.")).toBeVisible();
  await expect(phone.page.getByText("1 waiting to save")).toBeVisible();
  expect(await phone.copy()).toBeNull();
  await phone.signIn();
  await expect(phone.page.getByRole("alert")).toHaveText("This account has been turned off.");
  await logins("identitytoolkit.googleapis.com/v1/projects/demo-meds-tracker/accounts:update", { localId: phone.person.uid, disableUser: false }, { Authorization: "Bearer owner", "Content-Type": "application/json" });
  await phone.signIn();
  await phone.synced();
  await expect.poll(() => database.notes()).toEqual(["waiting"]);
});
