import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const python = process.env.PHARMASENSE_PYTHON || "python3";
const temporary = await mkdtemp(join(tmpdir(), "pharmasense-browser-"));
const database = join(temporary, "store.sqlite3");
const outbox = join(temporary, "verification-code.txt");
const ownerEmail = "smoke-owner@example.test";
const staffEmail = "smoke-staff@example.test";
const password = "smoke-only-password";
const medicine = "Smoke Test Tablets";
const supplier = "Smoke Supplier";
const serviceLogs = [];
let browser;

function manage(command, ...args) {
  const result = spawnSync(
    python,
    ["backend/manage.py", command, "--database", database, ...args],
    {
      encoding: "utf8",
    },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

function start(command, args, env) {
  const child = spawn(command, args, { env: { ...process.env, ...env } });
  const log = { child, output: "" };
  serviceLogs.push(log);
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (data) => {
      log.output = (log.output + data).slice(-18_000);
    });
  }
  child.on("error", (error) => {
    log.output += error.message;
  });
}

async function port() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address().port;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return address;
}

async function ready(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return;
    } catch {
      // Allow the service to bind its local port.
    }
    await delay(250);
  }
  throw new Error(`Service did not become ready at ${url}`);
}

function dateAfter(days) {
  const result = new Date();
  result.setDate(result.getDate() + days);
  return result.toLocaleDateString("en-CA");
}

function button(scope, name) {
  return scope.getByRole("button", { name, exact: typeof name === "string" });
}

function heading(scope, name) {
  return scope.getByRole("heading", { name, exact: typeof name === "string" });
}

function link(scope, name) {
  return scope.getByRole("link", { name, exact: typeof name === "string" });
}

async function confirmSale(page) {
  await button(page, "Complete Sale").click();
  await button(
    page.getByRole("dialog", { name: "Confirm sale" }),
    "Save Sale",
  ).click();
}

async function signIn(page, email) {
  await page.getByPlaceholder("Email", { exact: true }).fill(email);
  await page.getByPlaceholder("Password", { exact: true }).fill(password);
  await button(page, "Login to Dashboard").click();
  await heading(page, /^Welcome back,/).waitFor();
}

async function csv(page, name) {
  const downloading = page.waitForEvent("download");
  await button(page, name).click();
  const download = await downloading;
  assert.equal(await download.failure(), null);
  const content = (await readFile(await download.path(), "utf8")).replace(
    /^\uFEFF/,
    "",
  );
  // The app quotes every cell, including values that contain newlines or commas.
  assert.ok(content.startsWith('"'));
  return content;
}

try {
  const apiPort = await port();
  const webPort = await port();
  const api = `http://127.0.0.1:${apiPort}/api`;
  const web = `http://127.0.0.1:${webPort}`;
  const testServer = [
    "import os, sys",
    "from pathlib import Path",
    "sys.path.insert(0, 'backend')",
    "import email_service",
    "from app import app",
    "email_service.send_otp = lambda recipient, code, purpose: Path(sys.argv[1]).write_text(code, encoding='utf-8')",
    "app.run(host='127.0.0.1', port=int(os.environ['PHARMASENSE_PORT']))",
  ].join("\n");
  manage(
    "initialize",
    "--catalogue",
    "backend/database/pharmasense_updated.db",
  );
  const phase5 = process.env.PHARMASENSE_SMOKE_PHASE5 === "1";
  const pilotStoreId = phase5 ? JSON.parse(manage("preflight")).storeId : "";
  start(python, ["-c", testServer, outbox], {
    PHARMASENSE_PHASE5_STORE_ID: pilotStoreId,
    PHARMASENSE_PHASE5_PAYMENT_POLICY: phase5 ? "enforce" : "legacy",
    PHARMASENSE_DATABASE: database,
    PHARMASENSE_STORE_ID: "",
    PHARMASENSE_GMAIL_USERNAME: "",
    PHARMASENSE_GMAIL_APP_PASSWORD: "",
    PHARMASENSE_SECRET_KEY: "disposable-smoke-only-signing-key-32",
    PHARMASENSE_PORT: String(apiPort),
    PHARMASENSE_CORS_ORIGINS: web,
    PHARMASENSE_DEBUG: "false",
    PHARMASENSE_BUSINESS_TIMEZONE: "Asia/Kolkata",
  });
  const vite = "node_modules/vite/bin/vite.js";
  const viteEnv = { VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}` };
  const production = process.env.PHARMASENSE_SMOKE_PRODUCTION === "1";
  const buildPath = join(temporary, "dist");
  if (production) {
    const build = spawnSync(
      process.execPath,
      [vite, "build", "--outDir", buildPath],
      {
        env: { ...process.env, ...viteEnv },
        encoding: "utf8",
      },
    );
    assert.equal(build.status, 0, build.stderr || build.stdout);
  }
  start(
    process.execPath,
    [
      vite,
      ...(production ? ["preview", "--outDir", buildPath] : []),
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--strictPort",
    ],
    viteEnv,
  );
  await Promise.all([ready(`${api}/health`), ready(web)]);

  browser = await chromium.launch({
    executablePath: process.env.PHARMASENSE_CHROMIUM_EXECUTABLE,
  });
  const owner = await browser.newPage({
    acceptDownloads: true,
    timezoneId: "Pacific/Honolulu",
  });
  const staff = await browser.newPage();
  const clientErrors = [];
  for (const page of [owner, staff]) {
    page.setDefaultTimeout(8_000);
    page.on("pageerror", (error) => clientErrors.push(error.message));
  }
  await owner.goto(web);
  await link(owner, "Register").first().click();
  await heading(owner, "Create administrator account").waitFor();
  await staff.goto(`${web}/login`);
  await link(staff, "Register").first().click();
  await heading(staff, "Create administrator account").waitFor();
  for (const [page, email] of [
    [owner, ownerEmail],
    [staff, "second@example.test"],
  ]) {
    await page
      .getByPlaceholder("Full name", { exact: true })
      .fill("Smoke Owner");
    await page.getByPlaceholder("Email", { exact: true }).fill(email);
    await page.getByPlaceholder("Password", { exact: true }).fill(password);
    await page
      .getByPlaceholder("Confirm password", { exact: true })
      .fill(password);
  }
  await button(owner, "Send verification code").click();
  await owner.getByLabel("Verification code").waitFor();
  await owner
    .getByLabel("Verification code")
    .fill(await readFile(outbox, "utf8"));
  await button(owner, "Verify and create administrator").click();
  await heading(owner, "Sign in").waitFor();
  await button(staff, "Send verification code").click();
  await staff
    .getByText("An administrator account already exists. Sign in to continue.")
    .waitFor();
  manage("migrate");
  assert.match(manage("seed-demo-users"), /Created 4 demo/);
  assert.match(manage("seed-demo-users"), /Created 0 demo/);
  await owner.goto(web);
  assert.equal(await link(owner, "Register").count(), 0);
  await heading(owner, "Sign in").waitFor();
  await button(owner, "Forgot Password?").click();
  await owner.getByRole("dialog", { name: "Password recovery" }).waitFor();
  await button(owner.getByRole("dialog"), "Close").click();
  await signIn(owner, ownerEmail);
  const ownerToken = await owner.evaluate(() =>
    localStorage.getItem("pharmaSenseAccessToken"),
  );
  async function get(path, token = ownerToken, status = 200) {
    const response = await fetch(api + path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(response.status, status, path);
    return (await response.json()).data;
  }
  const baseline = await get("/dashboard/summary");
  assert.equal(baseline.totalMedicines, 1310);
  assert.equal(baseline.outOfStockCount, 1310);
  assert.equal(baseline.salesTotal, 0);

  await link(owner, "Stock Management").click();
  await button(owner, "Catalogue review").click();
  const review = owner.getByRole("dialog", { name: "Catalogue review" });
  const queue = await get(
    "/medicines/catalogue-review?reason=gst_missing&pageSize=1",
  );
  const reviewed = queue.items[0];
  await review
    .getByLabel("Verified GST mapping")
    .fill(
      `${reviewed.sku},0\nUNKNOWN-PHASE2,12\nAMBIGUOUS-PHASE2,5\nAMBIGUOUS-PHASE2,18`,
    );
  await review.getByLabel("Source reference").fill("Synthetic approved rates");
  await button(review, "Preview GST changes").click();
  await review.getByText(/UNKNOWN-PHASE2.*No active matching SKU/).waitFor();
  await review.getByText(/AMBIGUOUS-PHASE2.*Conflicting mapping/).waitFor();
  assert.equal((await get(`/medicines/${reviewed.id}`)).gstRate, null);
  await button(review, "Apply reviewed GST rates").click();
  await review.getByText("Verified GST rate saved for 1 SKU(s).").waitFor();
  assert.equal((await get(`/medicines/${reviewed.id}`)).gstRate, 0);
  await button(review, "Close").click();

  await link(owner, "Users").click();
  await button(owner, "Add staff").click();
  let dialog = owner.getByRole("dialog");
  const defaults = dialog.getByRole("checkbox");
  assert.equal(await defaults.count(), phase5 ? 12 : 10);
  assert.equal(await dialog.locator("input:checked").count(), 0);
  assert.equal(await button(dialog, "Verify email").count(), 0);
  await dialog.getByLabel("Email address").fill("invalid");
  assert.equal(await button(dialog, "Verify email").count(), 0);
  await dialog.getByLabel("Email address").fill(staffEmail);
  assert.ok(await button(dialog, "Create staff").isDisabled());
  await button(dialog, "Verify email").click();
  await dialog.getByLabel("Verification code").waitFor();
  await dialog
    .getByLabel("Verification code")
    .fill(await readFile(outbox, "utf8"));
  await button(dialog, "Confirm code").click();
  await dialog
    .getByRole("status")
    .getByText("Verified", { exact: true })
    .waitFor();
  await dialog.getByLabel("Email address").fill("different@example.test");
  assert.ok(await button(dialog, "Create staff").isDisabled());
  assert.equal(
    await dialog
      .getByRole("status")
      .getByText("Verified", { exact: true })
      .count(),
    0,
  );
  const alternateEmail = "verified-smoke-staff@example.test";
  await dialog.getByLabel("Email address").fill(alternateEmail);
  await button(dialog, "Verify email").click();
  await dialog.getByLabel("Verification code").waitFor();
  await dialog
    .getByLabel("Verification code")
    .fill(await readFile(outbox, "utf8"));
  await button(dialog, "Confirm code").click();
  await dialog
    .getByRole("status")
    .getByText("Verified", { exact: true })
    .waitFor();
  await dialog.getByLabel("Full name").fill("Smoke Staff");
  await dialog.getByLabel("Initial password", { exact: true }).fill(password);
  await dialog.getByLabel("Phone", { exact: true }).fill("5550123");
  await button(dialog, "Counter").click();
  await dialog.getByLabel("View inventory and expiry").check();
  assert.equal(await dialog.locator("input:checked").count(), 3);
  await button(dialog, "Create staff").click();
  await owner.getByText("Smoke Staff can now sign in.").waitFor();
  await owner
    .getByRole("listitem")
    .filter({ hasText: "Smoke Staff" })
    .getByText("Verified", { exact: true })
    .waitFor();
  await owner
    .getByRole("listitem")
    .filter({ hasText: "Nancy" })
    .getByText("Unverified", { exact: true })
    .waitFor();

  await staff.goto(`${web}/login`);
  await signIn(staff, alternateEmail);
  const staffToken = await staff.evaluate(() =>
    localStorage.getItem("pharmaSenseAccessToken"),
  );
  await link(staff, "Sales & Invoicing").waitFor();
  assert.equal(await link(staff, "Users").count(), 0);
  await owner
    .getByRole("searchbox", { name: "Search accounts" })
    .fill(alternateEmail);
  await button(owner, "Edit Smoke Staff").click();
  dialog = owner.getByRole("dialog");
  for (const checkbox of await dialog.getByRole("checkbox").all()) {
    if (
      (await checkbox.evaluate((input) =>
        input.labels[0].textContent.trim(),
      )) !== "View inventory and expiry"
    ) {
      await checkbox.uncheck();
    }
  }
  await button(dialog, "Save changes").click();
  await owner.getByText("Smoke Staff’s account was updated.").waitFor();
  assert.deepEqual((await get("/auth/me", staffToken)).permissions, [
    "inventory.view",
  ]);
  await get("/sales", staffToken, 403);
  await get("/sales/1/pdf", staffToken, 403);
  await get("/medicines/brands?q=Health", staffToken, 403);
  assert.equal(
    (await get("/inventory/notifications", staffToken)).outOfStock,
    1310,
  );
  assert.equal(
    "salesTotal" in (await get("/dashboard/summary", staffToken)),
    false,
  );
  await staff.evaluate(() => window.dispatchEvent(new Event("focus")));
  await link(staff, "Sales & Invoicing").waitFor({ state: "detached" });
  await staff.goto(`${web}/sales/1`);
  await heading(staff, "Access restricted").waitFor();
  await link(staff, "Stock Management").click();
  await heading(staff, "Stock Management").waitFor();
  assert.equal(await button(staff, "Add Medicine").count(), 0);
  await button(staff, "Inventory notifications").click();
  const alerts = staff.getByRole("region", { name: "Inventory alerts" });
  await link(alerts, /^Out-of-stock medicines/).click();
  await staff.waitForURL(`${web}/stock?status=out_of_stock`);
  await link(staff, "Settings").click();
  await heading(staff, "Store profile").waitFor();
  assert.equal(await button(staff, "Save store profile").count(), 0);
  console.log(
    "Verified owner provisioning, demo setup, staff sign-in and live permission changes.",
  );

  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Stock Management",
  ).click();
  const firstRow = owner.locator("tbody tr").first();
  await firstRow.getByRole("link").waitFor();
  const firstMedicine = await firstRow.getByRole("link").textContent();
  await button(owner, "Next").click();
  await owner.getByText("21–40 of 1310").waitFor();
  assert.notEqual(
    await firstRow.getByRole("link").textContent(),
    firstMedicine,
  );
  await button(owner, "Previous").click();
  await owner.getByText("1–20 of 1310").waitFor();
  await button(owner, "Add Medicine").click();
  dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Medicine Name").fill("a");
  const nameMatches = owner.getByRole("listbox", {
    name: "Matching medicines",
  });
  await nameMatches.getByRole("option").nth(11).waitFor();
  assert.equal(await nameMatches.getByRole("option").count(), 12);
  const firstNameMatch = await nameMatches
    .getByRole("option")
    .first()
    .textContent();
  const nextNamePage = owner.waitForResponse((response) =>
    response.url().includes("/medicines/name-matches?q=a&page=2&pageSize=12"),
  );
  await nameMatches.locator("..").evaluate((results) => {
    results.scrollTop = results.scrollHeight;
  });
  assert.ok((await nextNamePage).ok());
  await nameMatches.getByRole("option").nth(23).waitFor();
  assert.equal(
    await nameMatches.getByRole("option").first().textContent(),
    firstNameMatch,
  );
  await dialog.getByLabel("Medicine Name").fill(medicine);
  await dialog.getByLabel("SKU").fill("SMOKE-MED");
  await dialog.getByLabel("Opening stock (strips)").fill("0");
  await dialog.getByLabel("Tablets per strip").fill("10");
  await dialog.getByLabel("Expiry Date").fill(dateAfter(40));
  await dialog
    .getByLabel("Selling price per pack (₹, GST inclusive)", { exact: true })
    .fill("112");
  await dialog.getByLabel("Batch Number").fill("EMPTY-BATCH");
  await dialog.getByLabel("Minimum stock (packs)").fill("4");
  await button(dialog, "Add Medicine").click();
  await dialog.waitFor({ state: "detached" });
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await link(owner, medicine).click();
  await owner.getByText("Requires verification").waitFor();
  await button(owner, "Edit catalogue entry").click();
  dialog = owner.getByRole("dialog");
  assert.equal(
    await dialog
      .getByLabel("Verified GST rate (%)", { exact: true })
      .inputValue(),
    "",
  );
  await button(dialog, "Save").click();
  await dialog.waitFor({ state: "detached" });
  await owner.getByText("Requires verification").waitFor();
  const medicineId = Number(owner.url().split("/").at(-1));
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Stock Management",
  ).click();
  await button(owner, "Add Medicine").click();
  const addMedicine = owner.getByRole("dialog", { name: "Add Medicine" });
  const editMatch = owner.getByRole("dialog", { name: "Edit catalogue entry" });
  await addMedicine.getByLabel("Brand", { exact: true }).fill("Draft brand");
  await addMedicine.getByLabel("Medicine Name").fill(medicine);
  await nameMatches.getByRole("option", { name: /SMOKE-MED/ }).click();
  await addMedicine.waitFor({ state: "detached" });
  assert.equal(await editMatch.getByLabel("SKU").inputValue(), "SMOKE-MED");
  await button(editMatch, "Cancel").click();
  assert.equal(
    await addMedicine.getByLabel("Medicine Name").inputValue(),
    medicine,
  );
  assert.equal(
    await addMedicine.getByLabel("Brand", { exact: true }).inputValue(),
    "Draft brand",
  );
  await nameMatches.getByRole("option", { name: /SMOKE-MED/ }).click();
  await editMatch
    .getByLabel("Verified GST rate (%)", { exact: true })
    .fill("12");
  await editMatch.getByLabel("Verified HSN code").fill("30049099");
  await button(editMatch, "Save").click();
  await owner.getByText("Catalogue entry saved.", { exact: true }).waitFor();
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await link(owner, medicine).click();
  await owner.getByText("12%", { exact: true }).waitFor();
  assert.equal(Number(owner.url().split("/").at(-1)), medicineId);

  const saleSearch = owner.getByRole("combobox", {
    name: "Search medicines for sale",
  });
  const saleResults = owner.getByRole("listbox", {
    name: "Medicine search results",
  });
  await link(owner, "Sales & Invoicing").click();
  await owner.getByText("No invoices yet.", { exact: true }).waitFor();
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Dashboard",
  ).click();
  const firstCataloguePage = owner.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/sales/catalogue" &&
      new URL(response.url()).searchParams.get("page") === "1",
  );
  assert.equal(await saleSearch.count(), 0);
  await button(owner, "Create Invoice").click();
  await firstCataloguePage;
  await saleResults.getByRole("option").nth(11).waitFor();
  const firstResult = await saleResults
    .getByRole("option")
    .first()
    .textContent();
  const nextCataloguePage = owner.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/sales/catalogue" &&
      new URL(response.url()).searchParams.get("page") === "2",
  );
  await saleResults.locator("..").evaluate((results) => {
    results.scrollTop = results.scrollHeight;
  });
  await nextCataloguePage;
  await saleResults.getByRole("option").nth(23).waitFor();
  assert.equal(
    await saleResults.getByRole("option").first().textContent(),
    firstResult,
  );
  await saleSearch.fill("SMOKE-MED");
  const unavailableMedicine = saleResults.getByRole("option", {
    name: new RegExp(medicine),
  });
  await unavailableMedicine.waitFor();
  assert.equal(await unavailableMedicine.isDisabled(), true);
  assert.match(
    await unavailableMedicine.textContent(),
    /No stock available for sale/,
  );
  await button(owner, "Clear medicine search").click();
  await button(
    owner.getByRole("dialog", { name: "New Sale" }),
    "Cancel",
  ).click();

  await link(owner, "Suppliers").click();
  await button(owner, "Add Supplier").click();
  dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Supplier name").fill(supplier);
  await button(dialog, "Add supplier").click();
  await link(owner, /Active Suppliers/).click();
  await owner.waitForURL(/\/suppliers\?status=active#supplier-directory$/);
  await owner
    .locator('button[aria-pressed="true"]')
    .filter({ hasText: /^Active$/ })
    .waitFor();
  await link(owner, /Pending Deliveries/).click();
  await owner.waitForURL(/\/orders\?status=open$/);
  await link(owner, "Suppliers").click();
  await link(owner, /Approved Payable/).click();
  await owner.waitForURL(/\/orders\?status=unpaid_received$/);
  await link(owner, "Suppliers").click();
  const desktopSize = owner.viewportSize();
  await owner.setViewportSize({ width: 390, height: 844 });
  const supplierTable = owner.getByRole("region", {
    name: "Supplier directory table",
  });
  await button(supplierTable, `Edit ${supplier}`).waitFor();
  assert.equal(
    await supplierTable.evaluate((el) => el.scrollWidth <= el.clientWidth),
    true,
  );
  await owner.setViewportSize(desktopSize);
  await button(owner, `Edit ${supplier}`).click();
  dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Contact person").fill("Smoke Contact");
  await button(dialog, "Save changes").click();
  await owner.getByText("Smoke Contact", { exact: true }).first().waitFor();
  await button(owner, supplier).click();
  const supplierDetails = owner.getByRole("dialog", {
    name: "Supplier details",
  });
  await supplierDetails.getByText("Smoke Contact", { exact: true }).waitFor();
  await button(supplierDetails, "Done").click();
  await button(owner, `Mark ${supplier} inactive`).click();
  await owner
    .getByText(`${supplier} marked inactive.`, { exact: true })
    .waitFor();
  assert.equal(
    await button(owner, `Create purchase order for ${supplier}`).isDisabled(),
    true,
  );
  await button(owner, `Mark ${supplier} active`).click();
  await owner
    .getByText(`${supplier} marked active.`, { exact: true })
    .waitFor();
  await button(owner, `Create purchase order for ${supplier}`).click();
  dialog = owner.getByRole("dialog");
  const supplierId = await dialog
    .getByRole("combobox", { name: "Supplier", exact: true })
    .inputValue();
  assert.ok(Number(supplierId));
  await dialog.getByLabel("Expected delivery").fill(dateAfter(5));
  await dialog
    .getByRole("combobox", { name: "Search medicines for purchase order" })
    .fill(medicine);
  await dialog
    .getByRole("option", { name: `Add ${medicine}`, exact: true })
    .click();
  await dialog
    .getByLabel(`Purchase cost per pack for ${medicine}`, { exact: true })
    .fill("75");
  for (let i = 0; i < 4; i++)
    await button(dialog, `Increase ${medicine} quantity`).click();
  const orderKeys = [];
  const orderRoute = "**/api/orders";
  await owner.route(orderRoute, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    orderKeys.push(route.request().headers()["idempotency-key"]);
    if (orderKeys.length > 1) return route.continue();
    const committed = await route.fetch();
    assert.equal(committed.status(), 201);
    await route.abort("failed");
  });
  await button(dialog, "Create order").click();
  await owner.getByText(/ORDER_OUTCOME_UNCERTAIN/).waitFor();
  await owner.goto(`${web}/orders`);
  await button(owner, "Retry saved order").click();
  await owner
    .getByRole("dialog", { name: "Confirm pending purchase order" })
    .waitFor({ state: "detached" });
  assert.equal(orderKeys.length, 2);
  assert.equal(orderKeys[0], orderKeys[1]);
  assert.equal((await get("/orders")).total, 1);
  await owner.unroute(orderRoute);
  const orderLink = link(owner, /^PO-/);
  await orderLink.waitFor();
  const orderNumber = await orderLink.textContent();
  assert.equal((await get(`/medicines/${medicineId}`)).quantityOnHand, 0);
  await orderLink.click();
  await heading(owner, orderNumber).waitFor();
  const orderId = Number(owner.url().split("/").at(-1));
  await button(owner, "Mark In Transit").click();
  await owner.getByText("In Transit", { exact: true }).waitFor();
  assert.equal((await get(`/orders/${orderId}`)).workflowStatus, "in_transit");

  const backdate = spawnSync(
    python,
    [
      "-c",
      `import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute("UPDATE purchase_orders SET expected_delivery_date=date('now','localtime','-1 day') WHERE id=?",(int(sys.argv[2]),)); c.commit()`,
      database,
      String(orderId),
    ],
    { encoding: "utf8" },
  );
  assert.equal(backdate.status, 0, backdate.stderr);
  await link(owner, "Back to orders").click();
  await button(owner, "Delayed").click();
  await owner
    .getByRole("row", {
      name: new RegExp(`${orderNumber}.*In Transit.*Delayed`),
    })
    .waitFor();
  await link(owner, "Suppliers").click();
  await link(owner, orderNumber).click();
  await heading(owner, orderNumber).waitFor();
  await owner.getByText("In Transit", { exact: true }).waitFor();

  async function fillLot(scope, packs, batch, cost = "78", expiry = 15) {
    await scope.getByLabel("Packs received").fill(String(packs));
    await scope.getByLabel("Batch number").fill(batch);
    await scope.getByLabel("Expiry date").fill(dateAfter(expiry));
    await scope.getByLabel("Cost per pack (₹)", { exact: true }).fill(cost);
    await scope.getByLabel("MRP per pack (₹)", { exact: true }).fill("120");
  }
  await button(owner, "Receive Stock").click();
  const brokenReceipt = owner.getByRole("dialog", { name: "Receive Stock" });
  await fillLot(
    brokenReceipt.getByRole("group", { name: "Lot 1" }),
    1,
    "SMOKE-BATCH",
  );
  await button(brokenReceipt, `Add lot for ${medicine}`).click();
  await fillLot(
    brokenReceipt.getByRole("group", { name: "Lot 2" }),
    1,
    "smoke-batch",
  );
  await button(brokenReceipt, "Record receipt").click();
  await brokenReceipt
    .getByRole("alert")
    .filter({ hasText: "Combine duplicate batch rows" })
    .waitFor();
  assert.equal((await get(`/orders/${orderId}`)).receipts.length, 0);
  assert.equal((await get(`/medicines/${medicineId}`)).stockInBaseUnits, 0);
  await button(brokenReceipt, "Cancel").click();
  await button(owner.getByRole("alertdialog"), /Discard/).click();

  const keys = [];
  const receiptUrl = `**/api/orders/${orderId}/receive`;
  await owner.route(receiptUrl, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length > 1) return route.continue();
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.abort("failed");
  });
  async function enterReceipt(packs) {
    await button(owner, "Receive Stock").click();
    const receipt = owner.getByRole("dialog", { name: "Receive Stock" });
    await fillLot(receipt, packs, "SMOKE-BATCH");
    await button(receipt, "Record receipt").click();
    return receipt;
  }
  let receipt = await enterReceipt(2);
  await receipt
    .getByRole("alert")
    .filter({ hasText: "NETWORK_ERROR" })
    .waitFor();
  assert.equal(await receipt.getByLabel("Packs received").inputValue(), "2");
  await button(receipt, "Record receipt").click();
  await owner.getByText("Partially Received", { exact: true }).waitFor();
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
  assert.match(keys[0], /^[a-f0-9]{32}$/);
  assert.equal((await get(`/medicines/${medicineId}`)).quantityOnHand, 2);
  assert.equal((await get(`/orders/${orderId}`)).receipts.length, 1);
  await link(owner, "Back to orders").click();
  await button(owner, "Partially received").click();
  await link(owner, orderNumber).click();
  receipt = await enterReceipt(3);
  await receipt.waitFor({ state: "detached" });
  await owner.getByText("Received", { exact: true }).waitFor();
  assert.notEqual(keys[1], keys[2]);
  assert.equal((await get(`/orders/${orderId}`)).receipts.length, 2);
  await owner.unroute(receiptUrl);

  const globalSearch = owner.getByRole("combobox", {
    name: /Search medicines/,
  });
  await globalSearch.fill("SMOKE-MED");
  await owner.getByRole("option", { name: new RegExp(medicine) }).click();
  await button(owner, "Approve lot price for batch SMOKE-BATCH").click();
  dialog = owner.getByRole("dialog", { name: "Approve lot price" });
  await dialog.getByLabel("Printed pack MRP").fill("120");
  await dialog.getByLabel("Verified units per pack").fill("10");
  await dialog.getByLabel("Verified pack unit").fill("strip");
  await dialog.getByLabel("Verified base unit").fill("tablet");
  await dialog
    .getByLabel("Label and price-list reference")
    .fill("Verified synthetic label");
  await button(dialog, "Approve lot price").click();
  await owner.getByText("Lot price approval recorded.").waitFor();
  await button(owner, "Adjust stock for batch SMOKE-BATCH").click();
  dialog = owner.getByRole("dialog", { name: "Adjust batch stock" });
  await dialog.getByLabel(/Quantity change/).fill("-1");
  await dialog.getByLabel("Reason").fill("Damaged pack during count");
  await button(dialog, "Save adjustment").click();
  await owner.getByText("Stock adjustment saved.").waitFor();
  await owner
    .getByRole("row", { name: /SMOKE-BATCH Adjustment -10 tablet Smoke Owner/ })
    .waitFor();

  await link(owner, "Settings").click();
  await owner.getByLabel("Sales document").selectOption("gst_local");
  await owner.getByLabel("Local GST component").selectOption("SGST");
  await owner.getByLabel("Verified seller name").fill("Phase Two Pharmacy");
  await owner
    .getByLabel("Verified seller address")
    .fill("123 Fictional Market Road, Mumbai");
  await owner.getByLabel("Seller GSTIN").fill("27ABCDE1234F1Z5");
  await owner
    .getByLabel("Place of supply state or territory")
    .fill("Maharashtra");
  await owner
    .getByLabel("Seller approval source")
    .fill("Synthetic GST registration");
  await button(owner, "Approve invoice profile").click();
  await owner.getByText("Invoice profile approved.").waitFor();

  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Sales & Invoicing",
  ).click();
  const saleDialog = owner.getByRole("dialog", { name: "New Sale" });
  const customer = saleDialog.getByLabel("Customer name");
  await button(owner, "New Sale").click();
  await owner.waitForFunction(
    () => document.activeElement?.id === "sale-medicine-search",
  );
  await customer.fill("Draft customer");
  await button(saleDialog, "Cancel").click();
  const discard = owner.getByRole("alertdialog", { name: "Discard changes?" });
  await button(discard, "Keep editing").click();
  assert.equal(await customer.inputValue(), "Draft customer");
  await button(saleDialog, "Close").click();
  await button(discard, "Discard").click();
  await saleDialog.waitFor({ state: "detached" });
  await button(owner, "New Sale").click();
  assert.equal(await customer.inputValue(), "");
  await customer.fill("Draft to discard");
  await owner.evaluate(() => history.back());
  const leave = owner.getByRole("dialog", { name: "Discard unfinished sale?" });
  await button(leave, "Keep editing").click();
  assert.equal(await customer.inputValue(), "Draft to discard");
  await owner.evaluate(() => history.back());
  await button(leave, "Discard sale").click();
  await owner.waitForURL((url) => url.pathname !== "/sales");
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Sales & Invoicing",
  ).click();
  await owner.evaluate(() =>
    localStorage.setItem(
      "pharmaSensePreferences",
      JSON.stringify({ confirmDiscard: false }),
    ),
  );
  await button(owner, "New Sale").click();
  await customer.fill("Draft with confirmation disabled");
  await button(saleDialog, "Cancel").click();
  await saleDialog.waitFor({ state: "detached" });
  assert.equal(await discard.count(), 0);
  await owner.evaluate(() => localStorage.removeItem("pharmaSensePreferences"));
  await button(owner, "New Sale").click();
  assert.equal(await customer.inputValue(), "");
  await customer.fill("Smoke Customer");
  await owner
    .getByRole("combobox", { name: "Search medicines for sale" })
    .fill(medicine);
  await saleResults
    .getByRole("option", { name: new RegExp(medicine) })
    .waitFor();
  await saleSearch.press("ArrowDown");
  await saleSearch.press("Enter");
  await button(owner, `Increase ${medicine} quantity`).click();
  await owner.getByLabel("Payment method", { exact: true }).selectOption("UPI");
  await owner.reload();
  await saleDialog.waitFor();
  assert.equal(await customer.inputValue(), "");
  assert.equal(
    await owner.getByLabel("Payment method", { exact: true }).inputValue(),
    "UPI",
  );
  await button(owner, `Remove ${medicine}`).waitFor();
  await customer.fill("Smoke Customer");
  await owner
    .getByLabel("Payment method", { exact: true })
    .selectOption("Cash");
  await saleDialog.getByText("Local GST invoice", { exact: true }).waitFor();
  const invoiceTotal = saleDialog
    .getByText("Invoice total", { exact: true })
    .locator("..");
  await invoiceTotal.getByText("₹224.00", { exact: true }).waitFor();
  await button(saleDialog, `Decrease ${medicine} quantity`).click();
  await invoiceTotal.getByText("₹112.00", { exact: true }).waitFor();
  await button(saleDialog, `Increase ${medicine} quantity`).click();
  await invoiceTotal.getByText("₹224.00", { exact: true }).waitFor();
  const saleRoute = "**/api/sales";
  await owner.route(saleRoute, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const saved = await route.fetch();
    assert.equal(saved.status(), 201);
    await route.abort("failed");
  });
  await confirmSale(owner);
  await saleDialog
    .getByRole("alert")
    .filter({ hasText: /sale outcome is uncertain/ })
    .waitFor();
  assert.equal((await get("/sales")).total, 1);
  assert.equal(
    await owner.evaluate(() =>
      Object.values(sessionStorage).some((value) =>
        value.includes("Smoke Customer"),
      ),
    ),
    false,
  );
  await owner.unroute(saleRoute);
  await owner.reload();
  await button(owner, "Check Interrupted Sale").click();
  assert.equal((await get("/sales")).total, 1);
  const savedInvoice = owner.getByRole("status").filter({ hasText: /INV-/ });
  await savedInvoice.getByText(/Total ₹224\.00/).waitFor();
  await savedInvoice.getByText(/Subtotal ₹200\.00 · GST ₹24\.00/).waitFor();
  const invoiceLink = savedInvoice.getByRole("link");
  const invoiceNumber = await invoiceLink.textContent();
  await invoiceLink.click();
  await heading(owner, invoiceNumber).waitFor();
  await owner
    .getByRole("columnheader", { name: "Unit price", exact: true })
    .waitFor();
  await owner.getByText("Cash", { exact: true }).first().waitFor();
  const printRoute = "**/api/sales/*/pdf";
  await owner.route(printRoute, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 503,
          headers: { "Access-Control-Allow-Origin": web },
          json: {
            success: false,
            error: {
              code: "PRINT_UNAVAILABLE",
              message: "Synthetic print failure.",
            },
          },
        })
      : route.continue(),
  );
  await button(owner, "Download PDF").click();
  await owner
    .getByRole("alert")
    .filter({ hasText: "PRINT_UNAVAILABLE" })
    .waitFor();
  await owner.unroute(printRoute);
  const downloadingInvoice = owner.waitForEvent("download");
  await button(owner, "Download PDF").click();
  const invoicePdf = await downloadingInvoice;
  assert.equal(invoicePdf.suggestedFilename(), `${invoiceNumber}.pdf`);
  const invoiceBytes = await readFile(await invoicePdf.path());
  assert.equal(invoiceBytes.subarray(0, 5).toString(), "%PDF-");
  if (process.env.PHARMASENSE_SMOKE_PDF)
    await writeFile(process.env.PHARMASENSE_SMOKE_PDF, invoiceBytes);
  await owner.getByText("Phase Two Pharmacy", { exact: true }).waitFor();
  await owner.getByText("HSN 30049099", { exact: true }).waitFor();
  await owner.getByText("Smoke Customer", { exact: true }).waitFor();
  await heading(owner, "Line items").waitFor();
  await owner.getByText("₹200.00", { exact: true }).waitFor();
  await globalSearch.fill(invoiceNumber);
  await owner.getByRole("option", { name: /Smoke Customer/ }).click();
  await heading(owner, invoiceNumber).waitFor();
  console.log(
    "Verified supplier, order, partial and final receipts, lost-response replay, adjustment and saved sale.",
  );

  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Dashboard",
  ).click();
  await owner.getByText("₹224.00", { exact: true }).first().waitFor();
  const summary = await get("/dashboard/summary");
  const stock = await get("/medicines?q=SMOKE-MED");
  const expiry = await get("/expiry?status=expiring_soon");
  assert.equal(stock.items[0].quantityOnHand, 2);
  assert.equal(stock.items[0].stockInBaseUnits, 20);
  assert.equal(summary.salesTotal, 224);
  assert.equal(summary.totalMedicines, 1311);
  assert.equal(summary.lowStockCount, 1);
  assert.equal(summary.outOfStockCount, 1310);
  assert.equal(summary.expiringSoonCount, 1);
  assert.equal(expiry.expiringSoonMedicineCount, 1);
  for (const [key, value] of Object.entries(stock.summary))
    assert.equal(summary[key], value);

  const dashboard = owner.getByRole("main");
  await dashboard.getByRole("link", { name: /^Low Stock Items/ }).click();
  assert.equal(new URL(owner.url()).searchParams.get("status"), "low_stock");
  await link(owner, medicine).waitFor();
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Dashboard",
  ).click();
  await dashboard.getByRole("link", { name: /^Expiring Soon/ }).click();
  await owner.waitForURL(`${web}/expiry?status=expiring_soon`);
  await heading(owner, "Expiry Alerts").waitFor();
  await button(owner, "Expiring Soon").click();
  const expiryCell = link(owner, `${medicine}, batch SMOKE-BATCH`);
  await expiryCell.waitFor();
  const expiryRow = expiryCell.locator("../..");
  const normalBackground = await expiryRow.evaluate(
    (row) => getComputedStyle(row).backgroundColor,
  );
  await expiryRow.hover();
  assert.notEqual(
    await expiryRow.evaluate((row) => getComputedStyle(row).backgroundColor),
    normalBackground,
  );
  assert.match(
    await csv(owner, "Generate Expiry Report (CSV)"),
    /"SMOKE-BATCH"/,
  );

  await link(owner, "Reports").click();
  await owner.getByText("1312 records", { exact: true }).waitFor();
  const reportSearch = owner.getByRole("searchbox", { name: "Search records" });
  const reportTable = owner.getByRole("table");
  const reportRoute = "**/api/reports/inventory?*";
  let releaseReport;
  let markReportRequested;
  const reportRequested = new Promise((resolve) => {
    markReportRequested = resolve;
  });
  const resumeReport = new Promise((resolve) => {
    releaseReport = resolve;
  });
  const holdFilteredReport = async (route) => {
    if (
      route.request().method() === "GET" &&
      new URL(route.request().url()).searchParams.has("q")
    ) {
      markReportRequested();
      await resumeReport;
    }
    await route.continue();
  };
  await owner.route(reportRoute, holdFilteredReport);
  const searchPosition = await reportSearch.boundingBox();
  try {
    await reportSearch.fill("SMOKE-BATCH");
    await owner.getByText("Updating results…", { exact: true }).waitFor();
    await Promise.race([
      reportRequested,
      delay(5_000).then(() => {
        throw new Error("Debounced report request did not arrive");
      }),
    ]);
    assert.equal(await reportTable.isVisible(), true);
    assert.equal(await button(owner, "Export CSV").isDisabled(), true);
    const position = await reportSearch.boundingBox();
    assert.equal(position.x, searchPosition.x);
    assert.equal(position.y, searchPosition.y);
  } finally {
    releaseReport();
  }
  await owner.getByText("1 records", { exact: true }).waitFor();
  assert.match(await csv(owner, "Export CSV"), /"Smoke Test Tablets"/);
  await owner.unroute(reportRoute, holdFilteredReport);
  await reportSearch.fill("");
  await owner.getByText("1312 records", { exact: true }).waitFor();
  const snapshots = [];
  const trackSnapshot = (request) => {
    if (new URL(request.url()).pathname === "/api/reports/inventory/snapshot") {
      snapshots.push(request.url());
    }
  };
  owner.on("request", trackSnapshot);
  const catalogue = await csv(owner, "Export CSV");
  owner.off("request", trackSnapshot);
  assert.equal(snapshots.length, 1);
  assert.equal(new URL(snapshots[0]).searchParams.has("page"), false);
  assert.equal(catalogue.trimEnd().split("\r\n").length, 1313);
  assert.match(
    catalogue,
    /"Smoke Test Tablets","SMOKE-MED",[^\r\n]*"SMOKE-BATCH",[^\r\n]*"Smoke Supplier","2","strip","0","tablet"/,
  );
  await owner
    .getByRole("combobox", { name: "Stock availability" })
    .selectOption("true");
  await owner.getByText("1 records", { exact: true }).waitFor();
  assert.equal(
    (await csv(owner, "Export CSV")).trimEnd().split("\r\n").length,
    2,
  );

  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("sales");
  await owner.getByLabel("Payment method", { exact: true }).selectOption("UPI");
  await owner.getByText("No sales records match these filters.").waitFor();
  assert.equal(await button(owner, "Export CSV").isDisabled(), true);
  await owner
    .getByLabel("Payment method", { exact: true })
    .selectOption("Cash");
  await owner.getByLabel("From date").fill(dateAfter(0));
  await owner.getByLabel("To date").fill(dateAfter(0));
  await owner.getByText("1 records", { exact: true }).waitFor();
  assert.match(
    await csv(owner, "Export CSV"),
    new RegExp(
      `"${invoiceNumber}","[^"]+","Smoke Customer","Smoke Test Tablets","2","strip","224","Cash","","Paid"`,
    ),
  );
  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("orders");
  await owner
    .getByRole("combobox", { name: /^Status/ })
    .selectOption("received");
  await owner.getByRole("cell", { name: orderNumber }).waitFor();
  assert.match(
    await csv(owner, "Export CSV"),
    new RegExp(
      `"${orderNumber}","[^"]+","${supplier}","Smoke Test Tablets","5","5","0","strip","75"`,
    ),
  );

  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("expiry");
  await owner.getByLabel("Maximum days to expiry").fill("30");
  await owner.getByRole("cell", { name: "SMOKE-BATCH" }).waitFor();
  assert.match(await csv(owner, "Export CSV"), /"SMOKE-BATCH"/);

  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("credit");
  await owner.getByText("No credit due records match these filters.").waitFor();
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Stock Management",
  ).click();
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await button(owner, `Edit ${medicine}`).click();
  dialog = owner.getByRole("dialog", { name: "Edit catalogue entry" });
  await dialog.getByLabel("Allow loose unit sales").check();
  await dialog
    .getByLabel("Selling price per loose unit (₹, GST inclusive)", {
      exact: true,
    })
    .fill("11.20");
  await button(dialog, "Save").click();
  await dialog.waitFor({ state: "detached" });
  await link(owner, medicine).click();
  await button(owner, "Adjust stock for batch SMOKE-BATCH").click();
  dialog = owner.getByRole("dialog", { name: "Adjust batch stock" });
  await dialog.getByLabel(/Quantity change/).fill("-1");
  await dialog
    .getByLabel("Reason")
    .fill("Use one strip for the loose-sale check");
  await button(dialog, "Save adjustment").click();
  await dialog.waitFor({ state: "detached" });
  for (const [index, method] of ["Cash", "UPI", "Card"].entries()) {
    await link(
      owner.getByRole("navigation", { name: "Workspace pages" }),
      "Sales & Invoicing",
    ).click();
    await button(owner, "New Sale").click();
    await owner
      .getByLabel("Customer name", { exact: true })
      .fill("Credit Smoke Customer");
    await owner.getByLabel(/Customer phone/).fill("5550100");
    await owner
      .getByLabel("Payment method", { exact: true })
      .selectOption("Credit");
    await owner
      .getByRole("combobox", { name: "Search medicines for sale" })
      .fill(medicine);
    await saleResults
      .getByRole("option", { name: new RegExp(medicine) })
      .click();
    if (index === 0) {
      await owner.getByLabel(`Sale unit for ${medicine}`).selectOption("loose");
      await button(owner, `Increase ${medicine} quantity`).click();
    }
    if (index === 0) {
      await owner.route(saleRoute, (route) =>
        route.request().method() === "POST"
          ? route.abort("failed")
          : route.continue(),
      );
      await confirmSale(owner);
      await owner
        .getByRole("alert")
        .filter({ hasText: /sale outcome is uncertain/ })
        .waitFor();
      await owner.unroute(saleRoute);
      await owner.reload();
      await button(owner, "Check Interrupted Sale").click();
      await owner
        .getByText(/previous submission was closed without posting/)
        .waitFor();
      assert.equal((await get("/sales")).total, 1);
      assert.equal(
        await owner.getByLabel("Customer name", { exact: true }).inputValue(),
        "",
      );
      await owner
        .getByLabel("Customer name", { exact: true })
        .fill("Credit Smoke Customer");
      await owner.getByLabel(/Customer phone/).fill("5550100");
    }
    await confirmSale(owner);
    const saved = owner.getByRole("status").filter({ hasText: /INV-/ });
    await saved.getByRole("link").click();
    await owner.getByText("5550100", { exact: true }).waitFor();
    await owner
      .getByRole("columnheader", { name: "Unit price", exact: true })
      .waitFor();
    await owner
      .getByRole("cell", {
        name: index === 0 ? "2 tablet" : "1 tablet",
        exact: true,
      })
      .waitFor();
    const inventory = await get(`/medicines/${medicineId}`);
    assert.equal(inventory.stockInBaseUnits, 8 - index);
    assert.equal(inventory.looseQuantity, 8 - index);
    await button(owner, "Clear Credit").click();
    dialog = owner.getByRole("dialog", { name: "Clear Credit" });
    await dialog
      .getByLabel("Payment method", { exact: true })
      .selectOption(method);
    await button(dialog, "Record payment").click();
    await owner.getByText("Credit payment recorded.").waitFor();
    const settled = await get(`/sales/${owner.url().split("/").at(-1)}`);
    assert.equal(settled.settlementMethod, method);
    assert.equal(settled.paymentMethod, "Credit");
    assert.equal(settled.paymentStatus, "paid");
  }

  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Order Management",
  ).click();
  await link(owner, orderNumber).click();
  await button(owner, "Approve payable").click();
  dialog = owner.getByRole("dialog", { name: "Approve payable" });
  await dialog
    .getByLabel("Source reference")
    .fill("Synthetic receipts confirmed");
  await button(dialog, "Approve payable").click();
  await owner.getByText("Payable approval recorded.").waitFor();
  assert.equal((await get(`/orders/${orderId}`)).payableAmount, 390);
  assert.equal((await get(`/orders/${orderId}`)).totalAmount, 375);
  await button(owner, "Record supplier payment").click();
  dialog = owner.getByRole("dialog", { name: "Record supplier payment" });
  await dialog
    .getByLabel("Payment method", { exact: true })
    .selectOption("UPI");
  await button(dialog, "Record payment").click();
  await owner.getByText("Supplier payment recorded.").waitFor();
  assert.equal((await get(`/orders/${orderId}`)).supplierPaymentMethod, "UPI");
  assert.equal((await get("/suppliers")).summary.payable, 0);
  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Order Management",
  ).click();
  await button(owner, "New purchase order").click();
  dialog = owner.getByRole("dialog", { name: "New purchase order" });
  await dialog
    .getByRole("combobox", { name: "Supplier", exact: true })
    .selectOption(supplierId);
  await dialog.getByLabel("Expected delivery").fill(dateAfter(5));
  await dialog
    .getByRole("combobox", { name: "Search medicines for purchase order" })
    .fill(medicine);
  await dialog
    .getByRole("option", { name: `Add ${medicine}`, exact: true })
    .click();
  const suggested = dialog.getByLabel(
    `Purchase cost per pack for ${medicine}`,
    { exact: true },
  );
  await owner.waitForFunction(
    (label) =>
      [...document.querySelectorAll("input")].some(
        (input) =>
          input.getAttribute("aria-label") === label && input.value === "78",
      ),
    `Purchase cost per pack for ${medicine}`,
  );
  assert.equal(await suggested.inputValue(), "78");
  await dialog.getByText(/Recorded receipt cost.*Smoke Supplier/).waitFor();
  await button(dialog, `Increase ${medicine} quantity`).click();
  await button(dialog, `Increase ${medicine} quantity`).click();
  await button(dialog, "Create order").click();
  await dialog.waitFor({ state: "detached" });
  const secondOrder = (await get("/orders")).items[0];
  await link(owner, secondOrder.orderNumber).click();
  await button(owner, "Receive Stock").click();
  const split = owner.getByRole("dialog", { name: "Receive Stock" });
  await fillLot(
    split.getByRole("group", { name: "Lot 1" }),
    1,
    "SMOKE-CLOSE-A",
    "70",
  );
  await button(split, `Add lot for ${medicine}`).click();
  await fillLot(
    split.getByRole("group", { name: "Lot 2" }),
    1,
    "SMOKE-CLOSE-B",
    "80",
  );
  await split.getByLabel("Supplier invoice number").fill("P2-SPLITS");
  await button(split, "Record receipt").click();
  await split.waitFor({ state: "detached" });
  await button(owner, "Close remainder").click();
  const short = owner.getByRole("dialog", { name: "Close purchase remainder" });
  await short
    .getByLabel("Short-close reason")
    .fill("Fictional supplier ended this shipment");
  await button(short, "Close remainder").click();
  await owner.getByText("Unreceived packs were short closed.").waitFor();
  const shortOrder = await get(`/orders/${secondOrder.id}`);
  assert.equal(shortOrder.workflowStatus, "short_closed");
  assert.equal(shortOrder.lines[0].quantityOrdered, 3);
  assert.equal(shortOrder.lines[0].quantityShortClosed, 1);
  assert.equal(shortOrder.receivedAmount, 150);
  assert.equal(shortOrder.receipts[0].lines.length, 2);
  await owner.goto(`${web}/stock/${medicineId}`);
  for (const batch of ["SMOKE-CLOSE-A", "SMOKE-CLOSE-B"]) {
    await button(owner, `Adjust stock for batch ${batch}`).click();
    const adjustment = owner.getByRole("dialog", {
      name: "Adjust batch stock",
    });
    await adjustment.getByLabel(/Quantity change/).fill("-1");
    await adjustment.getByLabel("Reason").fill("Clear synthetic split lot");
    await button(adjustment, "Save adjustment").click();
    await adjustment.waitFor({ state: "detached" });
  }
  console.log(
    "Verified loose stock, all three Credit settlement methods, supplier payment and cost prefill.",
  );

  await link(owner, "Settings").click();
  await owner.getByLabel("Store name").fill("Smoke Pharmacy");
  await button(owner, "Save store profile").click();
  await owner.getByText("Store profile saved.").waitFor();
  assert.equal((await get("/settings")).storeName, "Smoke Pharmacy");
  const history = owner.getByRole("region", { name: "Administrative history" });
  await owner
    .getByRole("button", { name: "Reload administrative history" })
    .click();
  const event = history
    .getByRole("row")
    .filter({ hasText: "Store profile updated" })
    .first();
  await event.getByText("View change").click();
  await event.getByText(/storeName/).waitFor();
  await get("/settings/admin-audit", staffToken, 403);
  const compact = owner.getByRole("checkbox", { name: /Compact tables/ });
  const confirmDiscardSetting = owner.getByRole("checkbox", {
    name: /Confirm discard/,
  });
  await compact.check();
  await confirmDiscardSetting.uncheck();
  await owner.reload();
  await heading(owner, "Settings").waitFor();
  await compact.waitFor();
  assert.equal(await compact.isChecked(), true);
  assert.equal(await confirmDiscardSetting.isChecked(), false);
  await compact.uncheck();
  await confirmDiscardSetting.check();
  await link(owner, "Users").click();
  await button(owner, "Deactivate Smoke Staff").click();
  await button(owner.getByRole("dialog"), "Deactivate account").click();
  await owner.getByText("Smoke Staff’s account was deactivated.").waitFor();
  await get("/auth/me", staffToken, 401);
  await staff.evaluate(() => window.dispatchEvent(new Event("focus")));
  await button(staff, "Login to Dashboard").waitFor();

  await link(
    owner.getByRole("navigation", { name: "Workspace pages" }),
    "Stock Management",
  ).click();
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await button(owner, `Edit ${medicine}`).click();
  await button(
    owner.getByRole("dialog", { name: "Edit catalogue entry" }),
    "Cancel",
  ).click();
  const removeMedicine = button(owner, `Archive ${medicine}`);
  await removeMedicine.click();
  const deletePrompt = owner.getByRole("alertdialog", {
    name: "Archive medicine?",
  });
  await deletePrompt.waitFor();
  const anchorBounds = await removeMedicine.boundingBox();
  const promptBounds = await deletePrompt.boundingBox();
  assert.ok(promptBounds.y + promptBounds.height <= anchorBounds.y);
  await deletePrompt.getByText(/6 base units/).waitFor();
  assert.ok(await button(deletePrompt, "Archive").isDisabled());
  await button(deletePrompt, "Cancel").click();
  await link(owner, medicine).click();
  await button(owner, "Adjust stock for batch SMOKE-BATCH").click();
  dialog = owner.getByRole("dialog", { name: "Adjust batch stock" });
  await dialog.getByLabel("Adjust by").selectOption("loose");
  await dialog.getByLabel(/Quantity change/).fill("-6");
  await dialog
    .getByLabel("Reason")
    .fill("Clear synthetic stock before archive");
  await button(dialog, "Save adjustment").click();
  await dialog.waitFor({ state: "detached" });
  await button(owner, "Back to stock").click();
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await removeMedicine.click();
  await button(deletePrompt, "Archive").click();
  await owner
    .getByText("Medicine removed from active stock.", { exact: true })
    .waitFor();
  assert.equal((await get("/medicines?q=SMOKE-MED")).total, 0);
  assert.equal(
    (await get("/medicines?q=SMOKE-MED&status=archived")).items[0].id,
    medicineId,
  );

  if (phase5) {
    const fixtureName = "Fictional pilot tablets";
    const fixtureResponse = await owner.request.post(`${api}/medicines`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
      data: {
        name: fixtureName,
        sku: "PILOT-BROWSER",
        unit: "strip",
        dosageForm: "Tablet",
        baseUnit: "tablet",
        packageUnit: "strip",
        packageQuantity: 10,
        gstRate: 0,
        sellingPrice: 50,
        initialBatch: {
          batchNumber: "PILOT-LOT",
          expiryDate: dateAfter(20),
          quantityOnHand: 3,
          stockInBaseUnits: 30,
        },
      },
    });
    assert.equal(fixtureResponse.status(), 201, await fixtureResponse.text());
    const { data: fixture } = await fixtureResponse.json();
    await owner.goto(`${web}/stock/${fixture.id}`);
    await button(owner, "Review medicine identity").click();
    dialog = owner.getByRole("dialog", { name: "Review medicine identity" });
    await dialog.getByLabel("Strength").fill("10 mg");
    await dialog.getByLabel("Active ingredient").fill("Fictional ingredient");
    await dialog.getByLabel("Pack barcode").fill("001234567890");
    await dialog
      .getByLabel("Evidence reference")
      .fill("Fictional pilot pack label");
    await button(dialog, "Approve identity").click();
    await owner
      .getByText("Medicine identity approved.", { exact: true })
      .waitFor();

    await owner.goto(`${web}/sales`);
    await button(owner, "New Sale").click();
    const picker = owner.getByRole("combobox", {
      name: "Search medicines for sale",
    });
    await picker.fill("001234567890");
    const match = owner.getByRole("option", {
      name: /Fictional pilot tablets/,
    });
    await match.getByText(/10 mg.*strip.*10 × tablet/).waitFor();
    assert.equal(
      await owner
        .getByRole("listbox", { name: "Medicine search results" })
        .getByRole("option")
        .count(),
      1,
    );
    await picker.fill("barcode:000000000000");
    await owner.getByText("No matching medicines.", { exact: true }).waitFor();

    await owner.goto(`${web}/stock/${fixture.id}`);
    await button(owner, "Batch quality for PILOT-LOT").click();
    dialog = owner.getByRole("dialog", { name: "Batch quality · PILOT-LOT" });
    await dialog.getByLabel("Hold reason").selectOption("recall");
    await dialog
      .getByLabel("Evidence reference")
      .fill("Fictional recall notice");
    await button(dialog, "Record batch action").click();
    await owner
      .getByText("Batch quality action recorded.", { exact: true })
      .waitFor();

    await owner.goto(`${web}/expiry?status=held`);
    await link(owner, `${fixtureName}, batch PILOT-LOT`).click();
    await owner.getByText("Selected batch", { exact: true }).waitFor();
    await button(owner, "Batch quality for PILOT-LOT").click();
    dialog = owner.getByRole("dialog", { name: "Batch quality · PILOT-LOT" });
    assert.equal(
      await dialog.getByRole("option", { name: "Release batch" }).count(),
      0,
    );
    await dialog
      .getByLabel("Evidence reference")
      .fill("Fictional witnessed disposal");
    await button(dialog, "Record batch action").click();
    await owner
      .getByText("Batch quality action recorded.", { exact: true })
      .waitFor();
    await owner.getByText("Disposed", { exact: true }).waitFor();
    const disposed = (await get(`/medicines/${fixture.id}/batches`)).items[0];
    assert.equal(disposed.stockInBaseUnits, 0);
    assert.equal(
      (
        await get(
          `/stock/movements?batchId=${disposed.id}&movementType=disposal`,
        )
      ).items[0].quantityChange,
      -30,
    );

    await owner.goto(`${web}/sales`);
    await owner.getByRole("checkbox", { name: "Credit due only" }).check();
    await heading(owner, "Credit due").waitFor();
    await owner.goto(`${web}/reports`);
    await owner
      .getByRole("combobox", { name: /^Report/ })
      .selectOption("supplier-due");
    await heading(owner, "Supplier due report").waitFor();
    console.log(
      "Verified pilot pack/barcode review, exact and unknown lookups, recall, held batch navigation, disposal and due views.",
    );
  }

  await owner.emulateMedia({ reducedMotion: "reduce" });
  await owner.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await owner
      .locator(".global-search-border rect")
      .evaluate((rect) => getComputedStyle(rect).animationName),
    "none",
  );
  const account = button(owner, /^Account menu for/);
  await account.click();
  await link(owner, "Profile").click();
  await heading(owner, "Profile").waitFor();
  await account.click();
  await button(owner, "Logout").click();
  await button(owner.getByRole("dialog"), "Log out").click();
  await button(owner, "Login to Dashboard").waitFor();
  await get("/auth/me", ownerToken, 401);
  await owner.goBack();
  await button(owner, "Login to Dashboard").waitFor();
  assert.equal(new URL(owner.url()).pathname, "/login");
  assert.deepEqual(clientErrors, []);
  console.log(
    "Verified every routed page, stock pagination, filtered CSVs, full catalogue export, totals, settings, staff deactivation, sale draft confirmation and protected history.",
  );
} catch (error) {
  for (const log of serviceLogs)
    console.error(log.output.split("\n").slice(-22).join("\n"));
  throw error;
} finally {
  await browser?.close();
  await Promise.all(
    serviceLogs.map(async ({ child }) => {
      if (child.exitCode != null || child.signalCode != null || !child.pid)
        return;
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }),
  );
  await rm(temporary, { recursive: true, force: true });
}
