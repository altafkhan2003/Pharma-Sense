import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";

const root = resolve(process.argv[2] ?? ".");
const database = resolve(process.argv[3]);
const temp = await mkdtemp(join(tmpdir(), "pharmasense-phase4-cold-"));
const services = [];
const logs = [];
let browser;
async function port() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  return port;
}
function start(executable, args, env) {
  const child = spawn(executable, args, {
    cwd: root,
    env: { ...process.env, ...env },
  });
  services.push(child);
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (data) => logs.push(data.toString()));
}
async function ready(url) {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await delay(200);
  }
  throw new Error(`Not ready at ${url}`);
}
try {
  const apiPort = await port(),
    webPort = await port();
  const web = `http://127.0.0.1:${webPort}`,
    api = `http://127.0.0.1:${apiPort}`;
  const script = "node_modules/vite/bin/vite.js";
  const buildStart = performance.now();
  const build = spawnSync(
    process.execPath,
    [script, "build", "--outDir", temp],
    {
      cwd: root,
      env: { ...process.env, VITE_API_BASE_URL: api },
      encoding: "utf8",
    },
  );
  assert.equal(build.status, 0, build.stderr || build.stdout);
  const buildMs = Math.round(performance.now() - buildStart);
  start(
    process.env.PHARMASENSE_PYTHON || resolve("backend/.venv/bin/python"),
    ["backend/app.py"],
    {
      PHARMASENSE_DATABASE: database,
      PHARMASENSE_PORT: String(apiPort),
      PHARMASENSE_CORS_ORIGINS: web,
      PHARMASENSE_SECRET_KEY: "phase-four-production-browser-fixture-key",
      PHARMASENSE_STORE_ID: "",
      PHARMASENSE_AUTO_INITIALIZE_DATABASE: "false",
    },
  );
  start(
    process.execPath,
    [
      script,
      "preview",
      "--host",
      "127.0.0.1",
      "--port",
      String(webPort),
      "--outDir",
      temp,
    ],
    {},
  );
  await Promise.all([ready(web), ready(`${api}/api/health`)]);
  browser = await chromium.launch({
    executablePath: process.env.PHARMASENSE_CHROMIUM_EXECUTABLE,
  });
  const login = await fetch(`${api}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "benchmark@example.test",
      password: "fictional-phase-four-owner",
    }),
  });
  assert.equal(login.status, 200);
  const {
    data: { accessToken },
  } = await login.json();
  const routes = {};
  for (const [name, path, heading, token] of [
    ["sign_in", "/login", "Sign in", null],
    ["dashboard", "/dashboard", /^Welcome back,/, accessToken],
  ]) {
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.addInitScript(
        ({ token, web }) => {
          if (token && location.origin === web)
            localStorage.setItem("pharmaSenseAccessToken", token);
          new PerformanceObserver((list) => {
            window.__lcp = list.getEntries().at(-1)?.startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
        },
        { token, web },
      );
      await page.goto(`${web}${path}`);
      await page.getByRole("heading", { name: heading }).waitFor();
      const readyMs = await page.evaluate(() => performance.now());
      await page.waitForFunction(() => window.__lcp > 0);
      await delay(180);
      samples.push(
        await page.evaluate((ready) => {
          const resources = performance
            .getEntriesByType("resource")
            .filter((resource) => resource.responseEnd <= ready);
          return {
            ready_ms: Math.round(ready),
            fcp_ms: Math.round(
              performance.getEntriesByName("first-contentful-paint")[0]
                ?.startTime,
            ),
            lcp_ms: Math.round(window.__lcp),
            requests: resources.length,
            js_bytes: resources
              .filter((resource) =>
                new URL(resource.name).pathname.endsWith(".js"),
              )
              .reduce((total, resource) => total + resource.transferSize, 0),
          };
        }, readyMs),
      );
      await context.close();
    }
    const median = Object.fromEntries(
      Object.keys(samples[0]).map((key) => [
        key,
        samples.map((s) => s[key]).sort((a, b) => a - b)[2],
      ]),
    );
    routes[name] = { median, samples };
  }

  let recovery;
  if (process.argv.includes("--verify-chunks")) {
    const context = await browser.newContext();
    await context.addInitScript(
      ({ token, web }) => {
        if (location.origin === web)
          localStorage.setItem("pharmaSenseAccessToken", token);
      },
      { token: accessToken, web },
    );
    const page = await context.newPage();
    const chunk = /\/assets\/Reports-[^/]+\.js$/;
    await page.route(chunk, (route) => route.abort("failed"));
    await page.goto(`${web}/reports`);
    await page
      .getByRole("alert")
      .getByText("PharmaSense could not load this page.")
      .waitFor();
    await page.unroute(chunk);
    await page.getByRole("button", { name: "Reload page" }).click();
    await page.getByRole("heading", { name: "Reports", exact: true }).waitFor();
    recovery =
      "Verified failed Reports chunk, reload and restored authenticated route.";
    await context.close();
  }
  const assets = [];
  for (const name of await readdir(join(temp, "assets"))) {
    if (!/\.(js|css)$/.test(name)) continue;
    const content = await readFile(join(temp, "assets", name));
    assets.push({
      name,
      bytes: content.length,
      gzip_bytes: gzipSync(content).length,
    });
  }
  console.log(
    JSON.stringify(
      {
        chrome: browser.version(),
        node: process.version,
        buildMs,
        assets,
        routes,
        recovery,
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(logs.slice(-20).join(""));
  throw error;
} finally {
  await browser?.close();
  await Promise.all(
    services.map(async (child) => {
      if (child.exitCode != null || child.signalCode != null) return;
      const ended = once(child, "exit");
      child.kill();
      await ended;
    }),
  );
  await rm(temp, { recursive: true, force: true });
}
