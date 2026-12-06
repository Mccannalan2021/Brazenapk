// Smoke-test the exported site with Playwright Chromium.
const assert = require("node:assert/strict");
const { createReadStream } = require("node:fs");
const { stat } = require("node:fs/promises");
const { createServer } = require("node:http");
const { extname, resolve, sep } = require("node:path");
const { once } = require("node:events");
const { chromium } = require("playwright-core");

const types = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".woff2": "font/woff2",
};

async function main() {
  assert(process.argv[2], "Pass the directory produced by expo export");
  const root = resolve(process.argv[2]);
  await stat(resolve(root, "index.html"));

  const server = createServer(async (request, response) => {
    let file = resolve(root, "." + decodeURIComponent(new URL(request.url, "http://localhost").pathname));
    if (file !== root && !file.startsWith(root + sep)) {
      response.writeHead(403).end();
      return;
    }
    if (!extname(file)) file = resolve(root, "index.html");
    try {
      const asset = await stat(file);
      if (!asset.isFile()) throw Error("Not a file");
      response.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
      createReadStream(file).on("error", () => response.destroy()).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");

  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.BRAZEN_CHROMIUM_PATH });
    const url = "http://127.0.0.1:" + server.address().port;
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const page = await browser.newPage({ viewport });
      const errors = [];
      const fonts = new Set();
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (response) => {
        const { pathname } = new URL(response.url());
        if (pathname.endsWith(".woff2") && response.ok()) fonts.add(pathname);
        if (response.status() >= 400 && /\.(js|css|woff2)$/.test(pathname)) {
          errors.push(response.status() + " " + pathname);
        }
      });
      await page.goto(url);
      await page.getByText("Welcome to Scott.AI.", { exact: true }).waitFor();
      await page.getByText("I’m the husband", { exact: true }).click();
      await page.locator("input").first().waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.deepEqual(errors, []);
      assert(fonts.size > 0 && fonts.size < 6, "Expected a subset of WOFF2 faces on sign-in");
      console.log(`Web export rendered sign-in at ${viewport.width}×${viewport.height} with ${fonts.size} font files.`);
      await page.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
