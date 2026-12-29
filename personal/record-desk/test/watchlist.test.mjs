import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import ts from "typescript";

test("股票名录、名称和代码添加、筛选与重载", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "work-symbols-"));
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  t.after(async () => {
    await browser.close();
    await rm(dir, { recursive: true });
  });
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
  });
  page.setDefaultTimeout(6000);
  const errors = [],
    urls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await writeFile(join(dir, "state"), JSON.stringify({ tab: 8 }));
  await page.exposeFunction("call", async (op, key, value) => {
    const path = join(dir, encodeURIComponent(key));
    if (op === "load")
      return readFile(path, "utf8")
        .then(JSON.parse)
        .catch(() => null);
    if (op === "save") return writeFile(path, JSON.stringify(value));
    if (op !== "get") throw Error(op);
    urls.push(key);
    const response = await fetch(key, {
      credentials: "omit",
      headers: { "Accept-Encoding": "gzip" },
      signal: AbortSignal.timeout(15000),
    });
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      parts: [Buffer.from(await response.arrayBuffer()).toString("base64")],
    };
  });
  const { files } = JSON.parse(await readFile("tsconfig.json", "utf8"));
  const scripts = await Promise.all(
    files
      .filter((f) => f !== "src/transport.ts")
      .map((f) => readFile(f, "utf8")),
  );
  const source = ts.transpile(scripts.join("\n"), {
    target: ts.ScriptTarget.ES2022,
  });
  async function open() {
    await page.setContent("<!doctype html><main></main>");
    await page.addStyleTag({
      content: await readFile("sh.kettu/ui/style.css", "utf8"),
    });
    await page.addScriptTag({ content: source });
    await page.waitForSelector("#add");
    await page.waitForFunction(() => !pendingDirectories.size, null, {
      timeout: 22000,
    });
  }
  await open();
  assert.deepEqual(await page.evaluate(() => [...failedDirectories]), []);
  assert.equal(urls.length, 5);
  assert.ok(
    urls.every((url) =>
      /^https:\/\/www\.cninfo\.com\.cn\/new\/data\/(szse|hke)_stock\.json$|^https:\/\/raw\.githubusercontent\.com\/irachex\/open-stock-data\/main\/symbols\/(AMEX|NYSE|NASDAQ)\.csv$/.test(
        url,
      ),
    ),
  );
  const counts = await page.evaluate(() =>
    ["A", "HK", "US"].map(
      (m) => [...names.values()].filter((s) => s.market === m).length,
    ),
  );
  console.log("本地股票索引 A、HK、US", counts);
  assert.ok(counts.every((n) => n > 1000));
  await page.selectOption("#source", "US");
  await page.selectOption("#status", "上涨");
  await page.fill("#sql", "SELECT code FROM watchlist WHERE code = 'AAPL'");
  await page.click("#run");
  await page.fill("#search", "不匹配");
  await page.fill("#name", "贵州茅台");
  await page.fill("#group", "测试分组");
  await page.click("#add");
  const cell = (field) => page.locator("tr.selected td." + field).innerText();
  assert.equal(await cell("code"), "600519");
  assert.equal(await cell("name"), "贵州茅台");
  assert.equal(await cell("group"), "测试分组");
  assert.equal(await page.inputValue("#search"), "");
  assert.equal(await page.inputValue("#sql"), "SELECT * FROM watchlist");
  await page.fill("#name", "gzmt");
  await page.press("#name", "Enter");
  assert.equal(await cell("code"), "600519");
  assert.match(await page.innerText("#notice"), /已在自选/);
  await page.fill("#code", "600519.SH");
  await page.press("#code", "Enter");
  assert.equal(await page.locator("tbody tr").count(), 1);
  assert.match(await page.innerText("#notice"), /已在自选/);
  await page.fill("#code", "700");
  await page.press("#code", "Enter");
  assert.equal(await cell("code"), "00700");
  assert.equal(await cell("name"), "腾讯控股");
  await page.selectOption("#mode", "Excel");
  await page.fill("#search", "aapl");
  await page.press("#search", "Enter");
  assert.equal(await cell("code"), "AAPL");
  assert.match(await cell("name"), /Apple/i);
  await page.fill("#name", "招商银行");
  await page.click('#stockMatches button[data-code="600036"]');
  assert.equal(await cell("code"), "600036");
  await page.fill("#name", "银行");
  await page.press("#name", "Enter");
  assert.match(await page.innerText("#notice"), /候选/);
  assert.equal(await page.locator("tbody tr").count(), 4);
  await page.press("#name", "ArrowDown");
  const selected = await page.getAttribute(
    "#stockMatches button.on",
    "data-code",
  );
  await page.press("#name", "Enter");
  assert.equal(await cell("code"), selected);
  await page.click("#remove");
  await page.click("#undo");
  assert.equal(await cell("code"), selected);
  await page.setViewportSize({ width: 900, height: 700 });
  await page.selectOption("#mode", "终端");
  await page.fill("#name", "英伟达");
  await page.click("#add");
  assert.equal(await cell("code"), "NVDA");
  assert.match(await cell("name"), /NVIDIA/i);
  await page.fill("#name", "完全无匹配的公司名称");
  await page.press("#name", "Enter");
  assert.match(await page.innerText("#notice"), /未找到/);
  await page.fill("#code", "688001");
  await page.fill("#name", "华兴源创");
  await page.click("#add");
  assert.equal(await cell("code"), "688001");
  await page.waitForTimeout(350);
  await page.reload();
  await open();
  assert.equal(await page.locator("tbody tr").count(), 7);
  assert.equal(urls.length, 5);
  assert.deepEqual(errors, []);
});
