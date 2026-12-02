import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const python = process.env.PHARMASENSE_PYTHON || "python3";
const temporary = await mkdtemp(join(tmpdir(), "pharmasense-browser-"));
const database = join(temporary, "store.sqlite3");
const ownerEmail = "smoke-owner@example.test";
const staffEmail = "smoke-staff@example.test";
const password = "smoke-only-password";
const medicine = "Smoke Test Tablets";
const supplier = "Smoke Supplier";
const serviceLogs = [];
let browser;

function manage(command) {
  const result = spawnSync(
    python,
    ["backend/manage.py", command, "--database", database],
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
  start(python, ["backend/app.py"], {
    PHARMASENSE_DATABASE: database,
    PHARMASENSE_AUTO_INITIALIZE_DATABASE: "true",
    PHARMASENSE_SECRET_KEY: "smoke-only-signing-key",
    PHARMASENSE_PORT: String(apiPort),
    PHARMASENSE_CORS_ORIGINS: web,
    PHARMASENSE_DEBUG: "false",
  });
  start(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--strictPort",
    ],
    {
      VITE_API_BASE_URL: `http://127.0.0.1:${apiPort}`,
    },
  );
  await Promise.all([ready(`${api}/health`), ready(web)]);

  browser = await chromium.launch({
    executablePath: process.env.PHARMASENSE_CHROMIUM_EXECUTABLE,
  });
  const owner = await browser.newPage({ acceptDownloads: true });
  const staff = await browser.newPage();
  const clientErrors = [];
  for (const page of [owner, staff]) {
    page.setDefaultTimeout(8_000);
    page.on("pageerror", (error) => clientErrors.push(error.message));
  }
  await owner.goto(web);
  await heading(owner, "Create administrator account").waitFor();
  await staff.goto(`${web}/login`);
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
  await button(owner, "Create administrator account").click();
  await heading(owner, "Sign in").waitFor();
  await button(staff, "Create administrator account").click();
  await staff
    .getByText("An administrator account already exists. Sign in to continue.")
    .waitFor();
  manage("migrate");
  assert.match(manage("seed-demo-users"), /Created 4 demo/);
  assert.match(manage("seed-demo-users"), /Created 0 demo/);
  await owner.goto(web);
  assert.equal(await link(owner, "Register").count(), 0);
  await link(owner, "Login to Dashboard").click();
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

  await link(owner, "Users").click();
  await button(owner, "Add staff").click();
  let dialog = owner.getByRole("dialog");
  const defaults = dialog.getByRole("checkbox");
  assert.equal(await defaults.count(), 10);
  assert.equal(await dialog.locator("input:checked").count(), 10);
  await dialog.getByLabel("Full name").fill("Smoke Staff");
  await dialog.getByLabel("Email address").fill(staffEmail);
  await dialog.getByLabel("Initial password").fill(password);
  await button(dialog, "Create staff account").click();
  await owner.getByText("Smoke Staff can now sign in.").waitFor();

  await staff.goto(`${web}/login`);
  await signIn(staff, staffEmail);
  const staffToken = await staff.evaluate(() =>
    localStorage.getItem("pharmaSenseAccessToken"),
  );
  await link(staff, "Sales & Invoicing").waitFor();
  assert.equal(await link(staff, "Users").count(), 0);
  await owner
    .getByRole("searchbox", { name: "Search accounts" })
    .fill(staffEmail);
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
  await link(staff, "Settings").click();
  await heading(staff, "Store profile").waitFor();
  assert.equal(await button(staff, "Save store profile").count(), 0);
  console.log(
    "Verified owner provisioning, demo setup, staff sign-in and live permission changes.",
  );

  await link(owner, "Stock Management").click();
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
  await dialog.getByLabel("Medicine Name").fill(medicine);
  await dialog.getByLabel("SKU").fill("SMOKE-MED");
  await dialog.getByLabel("Opening stock (strips)").fill("0");
  await dialog.getByLabel("Tablets per strip").fill("10");
  await dialog.getByLabel("Expiry Date").fill(dateAfter(40));
  await dialog
    .getByLabel("Selling price per pack (₹, GST inclusive)")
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
    await dialog.getByLabel("Verified GST rate (%)").inputValue(),
    "",
  );
  await button(dialog, "Save").click();
  await dialog.waitFor({ state: "detached" });
  await owner.getByText("Requires verification").waitFor();
  await button(owner, "Edit catalogue entry").click();
  dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Verified GST rate (%)").fill("12");
  await button(dialog, "Save").click();
  await owner.getByText("12%", { exact: true }).waitFor();
  const medicineId = Number(owner.url().split("/").at(-1));

  await link(owner, "Suppliers").click();
  await button(owner, "Add Supplier").click();
  dialog = owner.getByRole("dialog");
  await dialog.getByLabel("Supplier name").fill(supplier);
  await button(dialog, "Add supplier").click();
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
  const supplierId = await dialog.getByRole("combobox").inputValue();
  assert.ok(Number(supplierId));
  await dialog.getByLabel("Expected delivery").fill(dateAfter(5));
  await dialog
    .getByRole("textbox", { name: "Search medicines for purchase order" })
    .fill(medicine);
  await button(dialog, `Add ${medicine}`).click();
  await dialog.getByLabel(`Purchase cost per pack for ${medicine}`).fill("75");
  for (let i = 0; i < 4; i++)
    await button(dialog, `Increase ${medicine} quantity`).click();
  await button(dialog, "Create order").click();
  const orderLink = link(owner, /^PO-/);
  await orderLink.waitFor();
  const orderNumber = await orderLink.textContent();
  assert.equal((await get(`/medicines/${medicineId}`)).quantityOnHand, 0);
  await orderLink.click();
  await heading(owner, orderNumber).waitFor();
  const orderId = Number(owner.url().split("/").at(-1));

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
    await receipt.getByLabel("Packs received").fill(String(packs));
    await receipt.getByLabel("Batch number").fill("SMOKE-BATCH");
    await receipt.getByLabel("Expiry date").fill(dateAfter(15));
    await receipt.getByLabel("Cost per pack (₹)").fill("75");
    await receipt.getByLabel("MRP per pack (₹)").fill("120");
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
  await button(owner, "Adjust stock for batch SMOKE-BATCH").click();
  dialog = owner.getByRole("dialog", { name: "Adjust batch stock" });
  await dialog.getByLabel(/Quantity change in packs/).fill("-1");
  await dialog.getByLabel("Reason").fill("Damaged pack during count");
  await button(dialog, "Save adjustment").click();
  await owner.getByText("Stock adjustment saved.").waitFor();
  await owner
    .getByRole("row", { name: /SMOKE-BATCH Adjustment -10 tablet Smoke Owner/ })
    .waitFor();

  await link(owner, "Sales & Invoicing").click();
  const customer = owner.getByLabel("Customer name");
  await customer.fill("Draft customer");
  await button(owner, "New Sale").click();
  let discard = owner.getByRole("dialog", { name: "Discard unfinished sale?" });
  await button(discard, "Keep editing").click();
  assert.equal(await customer.inputValue(), "Draft customer");
  await link(owner, "Order Management").click();
  discard = owner.getByRole("dialog", { name: "Discard unfinished sale?" });
  await button(discard, "Keep editing").click();
  assert.equal(await customer.inputValue(), "Draft customer");
  await button(owner, "New Sale").click();
  await button(discard, "Discard sale").click();
  assert.equal(await customer.inputValue(), "");
  await customer.fill("Draft to discard");
  await link(owner, "Order Management").click();
  await button(discard, "Discard sale").click();
  await heading(owner, "Order Management").waitFor();
  await link(owner, "Sales & Invoicing").click();
  assert.equal(await customer.inputValue(), "");
  await owner.evaluate(() =>
    localStorage.setItem(
      "pharmaSensePreferences",
      JSON.stringify({ confirmDiscard: false }),
    ),
  );
  await customer.fill("Draft with confirmation disabled");
  await button(owner, "New Sale").click();
  assert.equal(await customer.inputValue(), "");
  await customer.fill("Draft with confirmation disabled");
  await link(owner, "Order Management").click();
  await heading(owner, "Order Management").waitFor();
  assert.equal(await discard.count(), 0);
  await owner.evaluate(() => localStorage.removeItem("pharmaSensePreferences"));
  await link(owner, "Sales & Invoicing").click();
  await customer.fill("Smoke Customer");
  await owner
    .getByRole("textbox", { name: "Search medicines for sale" })
    .fill(medicine);
  await button(owner, new RegExp(medicine)).click();
  await button(owner, `Increase ${medicine} quantity`).click();
  await owner.getByLabel("Payment method").selectOption("UPI");
  await button(owner, "Complete Sale").click();
  const savedInvoice = owner.getByRole("status").filter({ hasText: /INV-/ });
  await savedInvoice.getByText(/Total ₹224\.00/).waitFor();
  await savedInvoice.getByText(/Subtotal ₹200\.00 · GST ₹24\.00/).waitFor();
  const invoiceLink = savedInvoice.getByRole("link");
  const invoiceNumber = await invoiceLink.textContent();
  await invoiceLink.click();
  await heading(owner, invoiceNumber).waitFor();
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
  assert.equal(
    new URL(owner.url()).searchParams.get("status"),
    "expiring_soon",
  );
  await link(owner, medicine).waitFor();

  await link(owner, "Expiry Alerts").click();
  await button(owner, "Expiring Soon").click();
  await owner.getByRole("cell", { name: "SMOKE-BATCH" }).waitFor();
  assert.match(
    await csv(owner, "Generate Expiry Report (CSV)"),
    /"SMOKE-BATCH"/,
  );

  await link(owner, "Reports").click();
  await owner.getByText("1311 records", { exact: true }).waitFor();
  const catalogue = await csv(owner, "Export CSV");
  assert.equal(catalogue.trimEnd().split("\r\n").length, 1312);
  assert.match(
    catalogue,
    /"Smoke Test Tablets","SMOKE-MED","","2","Low Stock · Expiring Soon"/,
  );
  await owner
    .getByRole("combobox", { name: /^Status/ })
    .selectOption("low_stock");
  await owner.getByText("1 records", { exact: true }).waitFor();
  assert.equal(
    (await csv(owner, "Export CSV")).trimEnd().split("\r\n").length,
    2,
  );

  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("sales");
  await owner.getByLabel("Payment method").selectOption("Cash");
  await owner.getByText("No sales records match these filters.").waitFor();
  assert.equal(await button(owner, "Export CSV").isDisabled(), true);
  await owner.getByLabel("Payment method").selectOption("UPI");
  await owner.getByLabel("From date").fill(dateAfter(0));
  await owner.getByLabel("To date").fill(dateAfter(0));
  await owner.getByText(/1 records · Total ₹224\.00/).waitFor();
  assert.match(
    await csv(owner, "Export CSV"),
    new RegExp(`"${invoiceNumber}","Smoke Customer","2","UPI","224","Paid"`),
  );
  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("orders");
  await owner
    .getByRole("combobox", { name: /^Status/ })
    .selectOption("received");
  await owner.getByRole("cell", { name: orderNumber }).waitFor();
  assert.match(
    await csv(owner, "Export CSV"),
    new RegExp(`"${orderNumber}","${supplier}"`),
  );

  await owner.getByRole("combobox", { name: /^Report/ }).selectOption("expiry");
  await owner.getByLabel("Maximum days to expiry").fill("30");
  await owner.getByRole("cell", { name: "SMOKE-BATCH" }).waitFor();
  assert.match(await csv(owner, "Export CSV"), /"SMOKE-BATCH"/);

  await link(owner, "Settings").click();
  await owner.getByLabel("Store name").fill("Smoke Pharmacy");
  await button(owner, "Save store profile").click();
  await owner.getByText("Store profile saved.").waitFor();
  assert.equal((await get("/settings")).storeName, "Smoke Pharmacy");
  await link(owner, "Users").click();
  await button(owner, "Deactivate Smoke Staff").click();
  await button(owner.getByRole("dialog"), "Deactivate account").click();
  await owner.getByText("Smoke Staff’s account was deactivated.").waitFor();
  await get("/auth/me", staffToken, 401);
  await staff.evaluate(() => window.dispatchEvent(new Event("focus")));
  await button(staff, "Login to Dashboard").waitFor();

  await link(owner, "Stock Management").click();
  await owner.getByRole("textbox", { name: "Search medicines" }).fill(medicine);
  await button(owner, `Edit ${medicine}`).click();
  await button(
    owner.getByRole("dialog", { name: "Edit catalogue entry" }),
    "Cancel",
  ).click();
  const removeMedicine = button(owner, `Delete ${medicine}`);
  await removeMedicine.click();
  const deletePrompt = owner.getByRole("alertdialog", {
    name: "Delete medicine?",
  });
  await deletePrompt.waitFor();
  const anchorBounds = await removeMedicine.boundingBox();
  const promptBounds = await deletePrompt.boundingBox();
  assert.ok(promptBounds.y + promptBounds.height <= anchorBounds.y);
  await button(deletePrompt, "Cancel").click();
  await link(owner, medicine).waitFor();
  await removeMedicine.click();
  await button(deletePrompt, "Delete").click();
  await owner
    .getByText("Medicine removed from active stock.", { exact: true })
    .waitFor();
  assert.equal((await get("/medicines?q=SMOKE-MED")).total, 0);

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
