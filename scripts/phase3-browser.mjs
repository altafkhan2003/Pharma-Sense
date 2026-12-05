import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const baseline = process.argv.includes("--baseline");
const source = resolve(process.env.PHARMASENSE_PHASE3_SOURCE ?? ".");
const python =
  process.env.PHARMASENSE_PYTHON ?? resolve("backend/.venv/bin/python");
const out = process.env.PHARMASENSE_PHASE3_OUTPUT;
const fixture = await mkdtemp(join(tmpdir(), "pharmasense-phase3-"));
const database = join(fixture, "store.sqlite3");
const children = [];
const logs = [];
const report = {
  version: baseline ? "before" : "after",
  sales: [],
  viewports: [],
};
const staffName = "Phase Three Account With a Deliberately Long Staff Name";
const names = [
  "Counter saline spray",
  "Counter zinc tablets",
  "ExtendedReleaseCounterFixtureWithAnUnbrokenProductName125mg tablets",
];
const skus = ["P3-A", "P3-B", "P3-C"];
const email = "phase3-owner@example.test";
const password = "disposable-phase-three-owner";
let browser;

function command(args, env) {
  const result = spawnSync(python, args, {
    cwd: source,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  assert.equal(
    result.status,
    0,
    result.error?.message || result.stderr || result.stdout,
  );
  return result.stdout;
}

async function port() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const number = server.address().port;
  await new Promise((done) => server.close(done));
  return number;
}

function start(executable, args, env) {
  const child = spawn(executable, args, {
    cwd: source,
    env: { ...process.env, ...env },
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (value) => {
      logs.push(String(value).trim());
      if (logs.length > 50) logs.shift();
    });
}

async function ready(url) {
  for (let attempt = 0; attempt < 75; attempt++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await delay(200);
  }
  throw new Error(`Could not start ${url}`);
}

const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
const heading = (scope, name) =>
  scope.getByRole("heading", { name, exact: true });
const focused = (locator) =>
  locator.evaluate((node) => node === document.activeElement);
const viewportOverflow = (page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

try {
  if (out) await mkdir(out, { recursive: true });
  const apiPort = await port(),
    webPort = await port();
  const api = `http://127.0.0.1:${apiPort}/api`,
    web = `http://127.0.0.1:${webPort}`;
  const env = {
    PHARMASENSE_DATABASE: database,
    PHARMASENSE_PORT: String(apiPort),
    PHARMASENSE_SECRET_KEY: "disposable-phase3-chromium-signing-key",
    PHARMASENSE_CORS_ORIGINS: web,
    PHARMASENSE_STORE_ID: "",
    PHARMASENSE_GMAIL_USERNAME: "",
    PHARMASENSE_GMAIL_APP_PASSWORD: "",
  };
  command(["backend/manage.py", "initialize", "--database", database], env);
  const seeded = JSON.parse(
    command(
      [
        "-c",
        `
import json, sys
from datetime import date, timedelta
from uuid import uuid4
from werkzeug.security import generate_password_hash
sys.path.insert(0, "backend")
from app import app
from functions.auth_functions import create_user
cfg = json.loads(sys.argv[1])
with app.app_context():
    create_user("Phase Three Owner", cfg["email"], generate_password_hash(cfg["password"]), None)
    create_user(cfg["staff"], "long.staff.identity.for.narrow.widths@pharmasense-fixture.example.test",
                generate_password_hash(cfg["password"]), "+91 9876543210", "staff", ["inventory.view"])
client = app.test_client()
def api(path, body, token=None):
    response = client.post("/api" + path, json=body, headers={
        "Authorization": f"Bearer {token}", "Idempotency-Key": uuid4().hex,
    })
    assert response.status_code in (200, 201), response.get_json()
    return response.get_json()["data"]
token = api("/auth/login", {"email":cfg["email"],"password":cfg["password"]})["accessToken"]
staff_token = api("/auth/login", {"email":"long.staff.identity.for.narrow.widths@pharmasense-fixture.example.test",
                                 "password":cfg["password"]})["accessToken"]
results = []
for index, (sku, name) in enumerate(zip(cfg["skus"],cfg["names"])):
    medicine = api("/medicines", {"sku":sku,"name":name,"brand":"Counter Fixtures","unit":"strip",
        "packageUnit":"strip","baseUnit":"tablet","packageQuantity":10,"sellingPrice":112,"gstRate":12,
        "looseSaleAllowed":True,"unitSellingPrice":11.2,
        "initialBatch":{"batchNumber":f"COUNTER-{index+1}","quantityOnHand":80,"stockInBaseUnits":800,
                        "expiryDate":(date.today()+timedelta(days=4)).isoformat()}}, token)
    batches = client.get(f"/api/medicines/{medicine['id']}/batches",
                          headers={"Authorization":f"Bearer {token}"}).get_json()["data"]["items"]
    batch = batches[0]
    api(f"/medicines/{medicine['id']}/batches/{batch['id']}/price-approval", {
        "printedMrp":120,"packQuantity":10,"packUnit":"strip","baseUnit":"tablet",
        "sourceReference":"Fictional pack label"}, token)
    results.append({"id":medicine["id"],"batchId":batch["id"],"batch":batch["batchNumber"]})
extra = api(f"/medicines/{results[0]['id']}/batches", {
    "batchNumber":"COUNTER-SECOND-LOT","quantityOnHand":2,"stockInBaseUnits":20,
    "expiryDate":(date.today()+timedelta(days=6)).isoformat()},token)
import sqlite3
from contextlib import closing
with closing(sqlite3.connect(app.config["DATABASE"])) as conn, conn:
    conn.executemany("INSERT INTO medicine_batches (medicine_id,batch_number,expiry_date,quantity_on_hand,stock_in_base_units) VALUES (?, ?, ?, 1, 10)", [
        (results[0]["id"],f"COUNTER-PAGE-{i:02}",(date.today()+timedelta(days=5)).isoformat()) for i in range(21)
    ])
    conn.execute("INSERT INTO medicine_batches (medicine_id,batch_number,expiry_date,quantity_on_hand,stock_in_base_units) VALUES (?, 'COUNTER-EXPIRED', ?, 1, 10)",
                 (results[0]["id"], (date.today()-timedelta(days=1)).isoformat()))
print(json.dumps({"token":token,"staffToken":staff_token,"results":results,"extra":extra}))
`,
        JSON.stringify({ email, password, staff: staffName, skus, names }),
      ],
      env,
    ),
  );
  start(python, ["backend/app.py"], env);
  const dist = join(fixture, "dist");
  const build = spawnSync(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "--outDir", dist],
    {
      cwd: source,
      env: { ...process.env, VITE_API_BASE_URL: new URL(api).origin },
      encoding: "utf8",
    },
  );
  assert.equal(build.status, 0, build.stderr || build.stdout);
  start(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "preview",
      "--outDir",
      dist,
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--strictPort",
    ],
    {},
  );
  await Promise.all([ready(`${api}/health`), ready(web)]);
  browser = await chromium.launch({
    executablePath: process.env.PHARMASENSE_CHROMIUM_EXECUTABLE,
  });
  report.chromium = browser.version();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((token) => {
    if (!localStorage.getItem("pharmaSenseAccessToken"))
      localStorage.setItem("pharmaSenseAccessToken", token);
  }, seeded.token);
  async function get(path, token = seeded.token) {
    const response = await fetch(api + path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result.data;
  }

  async function capture(name) {
    if (out)
      await page.screenshot({
        path: join(out, `${report.version}-${name}.png`),
        animations: "disabled",
      });
  }

  // Same Cash sale in both versions. Count every click and every typed or
  // editing key individually. Navigation and entry begin at the Sales page.
  await page.goto(`${web}/sales`);
  const audit = {
    width: 390,
    clicks: 0,
    keys: 0,
    groups: [],
    focusAfterAdd: [],
  };
  async function click(locator) {
    await locator.click();
    audit.clicks++;
  }
  async function key(locator, value) {
    await locator.press(value);
    audit.keys++;
  }
  async function type(locator, value) {
    await locator.pressSequentially(value);
    audit.keys += value.length;
  }
  const started = performance.now();
  await click(button(page, "New Sale"));
  const dialog = page.getByRole("dialog", { name: "New Sale" });
  const search = dialog.getByLabel("Search medicines for sale", {
    exact: true,
  });
  for (let index = 0; index < skus.length; index++) {
    const clicks = audit.clicks,
      keys = audit.keys;
    if (!(await focused(search))) await click(search);
    await type(search, skus[index]);
    const option = dialog.getByRole(baseline ? "button" : "option", {
      name: new RegExp(names[index]),
    });
    await option.waitFor();
    if (index === 2) await capture("sale-picker-390");
    await click(option);
    audit.focusAfterAdd.push(await focused(search));
    audit.groups.push({
      step: `Add ${skus[index]}`,
      clicks: audit.clicks - clicks,
      keys: audit.keys - keys,
    });
  }
  for (const [index, value] of [
    [1, 2],
    [2, 20],
  ]) {
    const clicks = audit.clicks,
      keys = audit.keys;
    if (baseline) {
      for (let number = 1; number < value; number++)
        await click(button(dialog, `Increase ${names[index]} quantity`));
    } else {
      const quantity = dialog.getByRole("spinbutton", {
        name: `Quantity for ${names[index]}`,
        exact: true,
      });
      await click(quantity);
      await key(quantity, "Control+a");
      await type(quantity, String(value));
      await key(quantity, "Tab");
    }
    audit.groups.push({
      step: `Set ${skus[index]} to ${value}`,
      clicks: audit.clicks - clicks,
      keys: audit.keys - keys,
    });
  }
  if (baseline) await click(button(dialog, "Review Prices"));
  await click(button(dialog, "Complete Sale"));
  if (!baseline)
    await click(
      button(page.getByRole("dialog", { name: "Confirm sale" }), "Save Sale"),
    );
  await dialog.waitFor({ state: "detached" });
  audit.elapsedMs = Math.round(performance.now() - started);
  audit.totalActions = audit.clicks + audit.keys;
  const saved = (await get("/sales")).items[0];
  const invoice = await get(`/sales/${saved.id}`);
  assert.deepEqual(
    invoice.lines.map((line) => line.quantity),
    [1, 2, 20],
  );
  assert.equal(invoice.totalAmount, 2576);
  audit.posted = {
    quantities: invoice.lines.map((line) => line.quantity),
    total: invoice.totalAmount,
  };
  report.sales.push(audit);

  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${web}/users`);
    await heading(page, "User directory").waitFor();
    const edit = button(page, `Edit ${staffName}`);
    await edit.waitFor();
    const bounds = await edit.boundingBox();
    const geometry = {
      width,
      documentOverflow: await viewportOverflow(page),
      actionsFullyVisible: bounds.x >= 0 && bounds.x + bounds.width <= width,
    };
    report.viewports.push(geometry);
    if (width === 390 || width === 768) await capture(`users-${width}`);
    if (!baseline) {
      assert.equal(geometry.documentOverflow, 0);
      assert.equal(geometry.actionsFullyVisible, true);
      for (const label of [
        `Reset password for ${staffName}`,
        `Deactivate ${staffName}`,
      ]) {
        const other = await button(page, label).boundingBox();
        assert.ok(other.x >= 0 && other.x + other.width <= width, label);
      }
    }
  }
  if (!baseline) {
    report.keyboard = [];
    report.expiry = {};
    const browserSession = await page.context().newCDPSession(page);
    await browserSession.send("Accessibility.enable");
    for (const viewport of report.viewports) {
      await page.setViewportSize({ width: viewport.width, height: 844 });
      await page.goto(`${web}/users`);
      const edit = button(page, `Edit ${staffName}`);
      await edit.focus();
      await page.keyboard.press("Tab");
      assert.equal(
        await focused(button(page, `Reset password for ${staffName}`)),
        true,
      );
      await page.keyboard.press("Tab");
      assert.equal(
        await focused(button(page, `Deactivate ${staffName}`)),
        true,
      );
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await focused(edit), true);
      await page.keyboard.press("Enter");
      await page.getByRole("dialog", { name: "Edit account" }).waitFor();
      await page.keyboard.press("Escape");
      await page
        .getByRole("dialog", { name: "Edit account" })
        .waitFor({ state: "detached" });
      assert.equal(await focused(edit), true);
      viewport.usersFocusReturned = true;

      await page.goto(`${web}/sales`);
      const open = button(page, "New Sale");
      await open.focus();
      await page.keyboard.press("Enter");
      const panel = page.getByRole("dialog", { name: "New Sale" });
      const picker = panel.getByRole("combobox", {
        name: "Search medicines for sale",
      });
      assert.equal(await focused(picker), true);
      const list = panel.getByRole("listbox", {
        name: "Medicine search results",
      });
      await list.getByRole("option").nth(2).waitFor();
      assert.equal(await picker.getAttribute("aria-activedescendant"), null);
      await page.keyboard.press("ArrowDown");
      assert.equal(
        await picker.getAttribute("aria-activedescendant"),
        await list.getByRole("option").first().getAttribute("id"),
      );
      assert.equal(
        await list.getByRole("option").first().getAttribute("aria-selected"),
        "true",
      );
      const pickerWidth = (await picker.boundingBox()).width;
      const panelWidth = await panel
        .locator(".dialog-panel")
        .evaluate((node) => node.clientWidth);
      viewport.pickerWidth = Math.round(pickerWidth);
      assert.ok(pickerWidth > panelWidth * 0.43);
      assert.equal(
        await panel
          .locator(".dialog-panel")
          .evaluate((node) => node.scrollWidth - node.clientWidth),
        0,
      );
      await page.keyboard.press("Escape");
      assert.equal(await picker.getAttribute("aria-expanded"), "false");
      assert.equal(await focused(picker), true);
      await page.keyboard.press("ArrowUp");
      const end = list.getByRole("option").last();
      assert.equal(
        await picker.getAttribute("aria-activedescendant"),
        await end.getAttribute("id"),
      );
      assert.ok((await end.textContent()).includes(names[2]));
      await page.keyboard.press("Tab");
      assert.equal(await picker.getAttribute("aria-expanded"), "false");
      assert.equal(await focused(picker), false);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "detached" });
      assert.equal(await focused(open), true);
      viewport.pickerFocusReturned = true;
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await page
        .locator(".global-search-border rect")
        .evaluate((node) => getComputedStyle(node).animationName),
      "none",
    );
    report.reducedMotion = true;
    const global = page.getByRole("combobox", {
      name: "Search medicines and invoices",
    });
    await global.fill("P3-");
    const globalOptions = page
      .getByRole("listbox", { name: "Search results" })
      .getByRole("option");
    await globalOptions.nth(2).waitFor();
    await global.press("ArrowDown");
    assert.equal(
      await global.getAttribute("aria-activedescendant"),
      await globalOptions.first().getAttribute("id"),
    );
    const graph = (await browserSession.send("Accessibility.getFullAXTree"))
      .nodes;
    assert.ok(
      graph.some(
        (node) =>
          node.role?.value === "combobox" &&
          node.name?.value === "Search medicines and invoices" &&
          node.properties?.some(
            (property) =>
              property.name === "expanded" && property.value?.value === true,
          ),
      ),
    );
    assert.ok(
      graph.some(
        (node) =>
          node.role?.value === "option" &&
          node.properties?.some(
            (property) =>
              property.name === "selected" && property.value?.value === true,
          ),
      ),
    );
    report.accessibilityTree = { comboboxExpanded: true, optionSelected: true };
    await global.press("Escape");
    assert.equal(await focused(global), true);
    assert.equal(await global.getAttribute("aria-expanded"), "false");
    await global.fill("fixture with no matches 4312");
    await page
      .getByRole("status")
      .filter({ hasText: "No results for" })
      .waitFor();
    assert.equal(await global.getAttribute("aria-activedescendant"), null);
    await global.fill("P3-B");
    await globalOptions.filter({ hasText: names[1] }).waitFor();
    await global.press("ArrowDown");
    await global.press("Enter");
    await heading(page, names[1]).waitFor();

    // A full three-line keyboard run uses only key events after opening the
    // sale trigger. Tab moves through the native sale unit and quantity controls.
    await page.goto(`${web}/sales`);
    const trigger = button(page, "New Sale");
    await trigger.focus();
    let keyboardActions = 0;
    async function press(keys) {
      await page.keyboard.press(keys);
      keyboardActions++;
    }
    async function tabTo(locator) {
      for (let index = 0; index < 36; index++) {
        if (await focused(locator)) return;
        await press("Tab");
      }
      assert.fail(`Tab did not reach ${locator}`);
    }
    await press("Enter");
    const keyboardDialog = page.getByRole("dialog", { name: "New Sale" });
    const salePicker = keyboardDialog.getByRole("combobox", {
      name: "Search medicines for sale",
    });
    for (let index = 0; index < skus.length; index++) {
      assert.equal(await focused(salePicker), true);
      await page.keyboard.type(skus[index]);
      keyboardActions += skus[index].length;
      const option = keyboardDialog.getByRole("option", {
        name: new RegExp(names[index]),
      });
      await option.waitFor();
      await press("ArrowDown");
      assert.equal(
        await salePicker.getAttribute("aria-activedescendant"),
        await option.getAttribute("id"),
      );
      await press("Enter");
    }
    for (const [index, quantity] of [
      [1, "2"],
      [2, "999"],
      [2, "20"],
    ]) {
      const input = keyboardDialog.getByRole("spinbutton", {
        name: `Quantity for ${names[index]}`,
        exact: true,
      });
      await tabTo(input);
      await press("Control+a");
      await page.keyboard.type(quantity);
      keyboardActions += quantity.length;
      await press("Enter");
      const expected = quantity === "999" ? "60" : quantity;
      assert.equal(await input.inputValue(), expected);
      if (quantity === "999")
        await keyboardDialog
          .getByRole("status")
          .filter({ hasText: "Available stock is 60" })
          .waitFor();
    }
    const complete = button(keyboardDialog, "Complete Sale");
    await keyboardDialog.getByText(/^20 ×/).waitFor();
    await tabTo(complete);
    await press("Enter");
    const confirmation = page.getByRole("dialog", { name: "Confirm sale" });
    const back = button(confirmation, "Back to sale");
    await back.waitFor();
    assert.equal(await focused(back), true);
    await tabTo(button(confirmation, "Save Sale"));
    await press("Enter");
    await keyboardDialog.waitFor({ state: "detached" });
    const keyboardSaved = (await get("/sales")).items[0];
    const keyboardInvoice = await get(`/sales/${keyboardSaved.id}`);
    assert.deepEqual(
      keyboardInvoice.lines.map((line) => line.quantity),
      [1, 2, 20],
    );
    report.keyboard.push({
      width: 390,
      keyboardActions,
      postedQuantities: [1, 2, 20],
      capTest: 60,
    });

    // Check the catalogue and procurement inputs exercise the same manual
    // listbox interaction while preserving their distinct selection behavior.
    await page.goto(`${web}/stock`);
    await button(page, "Add Medicine").click();
    const catalogue = page.getByRole("combobox", { name: "Medicine Name" });
    await catalogue.fill(names[0]);
    const match = page
      .getByRole("listbox", { name: "Matching medicines" })
      .getByRole("option", { name: /Counter saline/ });
    await match.waitFor();
    await catalogue.press("ArrowDown");
    assert.equal(
      await catalogue.getAttribute("aria-activedescendant"),
      await match.getAttribute("id"),
    );
    await catalogue.press("Enter");
    await page.getByRole("dialog", { name: "Edit catalogue entry" }).waitFor();
    await page.goto(`${web}/orders`);
    await button(page, "New purchase order").click();
    const procurement = page.getByRole("combobox", {
      name: "Search medicines for purchase order",
    });
    await procurement.fill("P3-A");
    const purchaseOption = page.getByRole("option", {
      name: `Add ${names[0]}`,
    });
    await purchaseOption.waitFor();
    await procurement.press("ArrowDown");
    assert.equal(
      await procurement.getAttribute("aria-activedescendant"),
      await purchaseOption.getAttribute("id"),
    );
    await procurement.press("Enter");
    await page
      .getByRole("spinbutton", {
        name: `Purchase cost per pack for ${names[0]}`,
      })
      .waitFor();

    const expiryUrl = `${web}/expiry?status=week&q=COUNTER`;
    await page.goto(expiryUrl);
    await button(page, "Next").click();
    await page.waitForURL((url) => url.searchParams.get("page") === "2");
    const batchLink = page.getByRole("link", {
      name: `${names[0]}, batch COUNTER-SECOND-LOT`,
    });
    await batchLink.click();
    await page.waitForURL(
      (url) => url.searchParams.get("batch") === String(seeded.extra.id),
    );
    const exactBatch = page.locator(`#batch-${seeded.extra.id}`);
    await exactBatch.getByText("Selected batch", { exact: true }).waitFor();
    await page.waitForFunction(
      (id) => document.activeElement?.id === id,
      `batch-${seeded.extra.id}`,
    );
    await heading(page, "Stock movements for COUNTER-SECOND-LOT").waitFor();
    await capture("expiry-exact-390");
    await page.goBack();
    assert.equal(new URL(page.url()).searchParams.get("page"), "2");
    await batchLink.click();
    await page.getByRole("link", { name: "Return to expiry alerts" }).click();
    const returned = new URL(page.url()).searchParams;
    assert.deepEqual(
      [returned.get("status"), returned.get("q"), returned.get("page")],
      ["week", "COUNTER", "2"],
    );
    await button(page, "Clear filters").click();
    assert.equal(new URL(page.url()).search, "");
    report.expiry = {
      batch: "COUNTER-SECOND-LOT",
      returnedPage: 2,
      filter: "week",
      query: "COUNTER",
    };
    const stockOnly = await browser.newPage();
    await stockOnly.addInitScript(
      (token) => localStorage.setItem("pharmaSenseAccessToken", token),
      seeded.staffToken,
    );
    await stockOnly.goto(`${web}/expiry?status=expired`);
    await stockOnly
      .getByRole("link", { name: `${names[0]}, batch COUNTER-EXPIRED` })
      .click();
    await stockOnly.getByText("Selected batch", { exact: true }).waitFor();
    assert.equal(
      await stockOnly.getByRole("button", { name: /Adjust stock/ }).count(),
      0,
    );
    report.expiry.inventoryOnly = true;
    await stockOnly.close();

    const financialFixture = JSON.parse(
      command(
        [
          "-c",
          `
import json, sqlite3, sys
from contextlib import closing
from datetime import date, timedelta
from uuid import uuid4
sys.path.insert(0, "backend")
from app import app
client = app.test_client()
token, medicine = json.loads(sys.argv[1])
def api(path, body, method="POST"):
    result = client.open("/api" + path, method=method, json=body,
                         headers={"Authorization":f"Bearer {token}","Idempotency-Key":uuid4().hex})
    assert result.status_code in (200, 201), result.get_json()
    return result.get_json()["data"]
def credit(n):
    sale = {"items":[{"medicineId":medicine,"quantity":n}], "paymentMethod":"Credit",
            "customerName":"Fixture credit", "customerPhone":"5550101"}
    return api("/sales", {**sale,"quoteId":api("/sales/preview",sale)["quoteId"]})
settled = credit(1)
api(f"/sales/{settled['id']}/settlement",{"method":"UPI"})
partial = credit(2)
with closing(sqlite3.connect(app.config["DATABASE"])) as conn, conn:
    conn.execute("UPDATE sales SET payment_status='partial',amount_paid=50 WHERE id=?", (partial["id"],))
supplier = api("/suppliers",{"name":"Phase Three Fixture Supplier"})
def order(count, quote):
    return api("/orders",{"supplierId":supplier["id"],"expectedDeliveryDate":date.today().isoformat(),
                         "items":[{"medicineId":medicine,"quantity":count,"unitCost":quote}]})
opened = order(3,70)
cancelled = order(1,990)
api(f"/orders/{cancelled['id']}/status",{"status":"cancelled"},"PATCH")
received = order(2,60)
api(f"/orders/{received['id']}/receive",{"items":[{"purchaseOrderItemId":received["lines"][0]["id"],
    "quantityReceived":2,"batchNumber":"FINANCE-RECEIPT","expiryDate":(date.today()+timedelta(days=30)).isoformat(),
    "purchasePrice":88}]})
api(f"/orders/{received['id']}/payable",{"basis":"receipts","amount":176,"sourceReference":"Fictional verification",
    "previousApprovalId":None})
print(json.dumps({"open":opened["id"],"received":received["id"],"partial":partial["id"]}))
`,
          JSON.stringify([seeded.token, seeded.results[1].id]),
        ],
        env,
      ),
    );
    const fiscal = await get("/dashboard/summary");
    const salesReport = await get("/reports/sales");
    const creditReport = await get("/reports/credit");
    const ordersReport = await get("/reports/orders");
    assert.equal(fiscal.salesTotal, 5488);
    assert.equal(fiscal.salesTotal, salesReport.summary.totalAmount);
    assert.equal(
      creditReport.items.find((line) => line.id === financialFixture.partial)
        ?.amountDue,
      174,
    );
    assert.equal((await get("/reports/credit?to=2000-01-01")).total, 0);
    assert.equal(
      (await get("/reports/sales?paymentMethod=UPI")).summary.totalAmount,
      112,
    );
    assert.equal(ordersReport.summary.outstandingValue, 210);
    assert.equal(ordersReport.summary.approvedAmountDue, 176);
    await page.goto(`${web}/dashboard`);
    await page
      .getByRole("link", { name: /Gross invoiced sales.*₹5,488.00/ })
      .waitFor();
    await page.goto(`${web}/sales`);
    await page
      .locator(".metric-card")
      .filter({ hasText: "Unsettled invoice balance" })
      .getByText("₹174.00")
      .waitFor();
    await page.goto(`${web}/orders`);
    await page
      .locator(".metric-card")
      .filter({ hasText: "Open order quote balance" })
      .getByText("₹210.00")
      .waitFor();
    await page
      .locator(".metric-card")
      .filter({ hasText: "Approved supplier balances" })
      .getByText("₹176.00")
      .waitFor();
    report.financial = {
      gross: 5488,
      creditOutstanding: 174,
      openQuoted: 210,
      approvedSupplierDue: 176,
    };

    const touch = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await touch.addInitScript(
      (token) => localStorage.setItem("pharmaSenseAccessToken", token),
      seeded.token,
    );
    await touch.goto(`${web}/sales`);
    await button(touch, "New Sale").tap();
    const mobilePicker = touch.getByRole("combobox", {
      name: "Search medicines for sale",
    });
    await mobilePicker.fill("P3-C");
    await touch.getByRole("option", { name: new RegExp(names[2]) }).tap();
    await touch
      .getByRole("spinbutton", { name: `Quantity for ${names[2]}` })
      .waitFor();
    await touch
      .getByRole("combobox", { name: "Payment method", exact: true })
      .selectOption("Credit");
    await button(touch, "Complete Sale").tap();
    await touch
      .getByRole("alert")
      .filter({ hasText: "Customer name and phone are required for Credit" })
      .waitFor();
    await button(touch, "Cancel").tap();
    await touch.getByRole("alertdialog").waitFor();
    await button(touch, "Discard").tap();
    await touch
      .getByRole("dialog", { name: "New Sale" })
      .waitFor({ state: "detached" });
    assert.equal((await get("/sales")).total, 4);
    report.touch = {
      width: 390,
      addedByTap: true,
      creditBlockedWithoutContact: true,
      discardConfirmed: true,
    };
    await touch.close();

    const zoom = await chromium.launchPersistentContext(
      join(fixture, "zoom-profile"),
      {
        executablePath: process.env.PHARMASENSE_CHROMIUM_EXECUTABLE,
        viewport: null,
        args: ["--window-size=1440,1000"],
      },
    );
    try {
      const zoomPage = zoom.pages()[0];
      await zoomPage.goto("chrome://settings/appearance");
      await zoomPage.evaluate(() => chrome.settingsPrivate.setDefaultZoom(2));
      assert.equal(
        await zoomPage.evaluate(
          () =>
            new Promise((done) => chrome.settingsPrivate.getDefaultZoom(done)),
        ),
        2,
      );
      await zoomPage.addInitScript((token) => {
        if (location.protocol === "http:")
          localStorage.setItem("pharmaSenseAccessToken", token);
      }, seeded.token);
      await zoomPage.goto(`${web}/users`);
      await button(zoomPage, `Edit ${staffName}`).waitFor();
      const scale = await zoomPage.evaluate(() => ({
        cssWidth: innerWidth,
        devicePixelRatio,
        windowWidth: outerWidth,
      }));
      assert.equal(scale.devicePixelRatio, 2);
      assert.equal(scale.cssWidth, 720);
      assert.equal(await viewportOverflow(zoomPage), 0);
      if (out)
        await zoomPage.screenshot({
          path: join(out, "after-users-200-percent.png"),
        });
      await zoomPage.goto(`${web}/sales`);
      await button(zoomPage, "New Sale").click();
      const picker = zoomPage.getByRole("combobox", {
        name: "Search medicines for sale",
      });
      await picker.fill("P3-C");
      await zoomPage
        .getByRole("option", { name: new RegExp(names[2]) })
        .waitFor();
      await picker.press("ArrowDown");
      await picker.press("Enter");
      const quantity = zoomPage.getByRole("spinbutton", {
        name: `Quantity for ${names[2]}`,
      });
      await quantity.fill("20");
      await quantity.press("Tab");
      assert.equal(await quantity.inputValue(), "20");
      assert.equal(await viewportOverflow(zoomPage), 0);
      report.zoom = { browserPercent: 200, ...scale };
    } finally {
      await zoom.close();
    }
  }
  assert.deepEqual(errors, []);
  if (out)
    await writeFile(
      join(out, `${report.version}.json`),
      JSON.stringify(report, null, 2) + "\n",
    );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(logs.slice(-30).join("\n"));
  throw error;
} finally {
  await browser?.close();
  await Promise.all(
    children.map(async (child) => {
      if (child.exitCode != null || child.signalCode != null) return;
      const ended = once(child, "exit");
      child.kill();
      await ended;
    }),
  );
  await rm(fixture, { recursive: true, force: true });
}
