import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright";
import ts from "typescript";

test("股票名录、名称和代码添加、三市场在线报价与 CSV 合并", async (t) => {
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
  const quotes = new Map();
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
    const bytes = Buffer.from(await response.arrayBuffer());
    if (key.startsWith("https://qt.gtimg.cn/q=")) {
      for (const line of new TextDecoder("gbk").decode(bytes).split("\n")) {
        const fields = line.split("~");
        if (fields.length > 37) quotes.set(fields[2], fields);
      }
    }
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      parts: [bytes.toString("base64")],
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
  assert.equal(await page.isChecked("#onlineQuotes"), false);
  await page.selectOption("#mode", "数据库");
  const settle = () =>
    page.waitForFunction(() => !quoteBusy, null, { timeout: 22000 });
  await page.check("#onlineQuotes");
  await settle();
  assert.equal(urls.length, 6);
  assert.match(urls.at(-1), /^https:\/\/qt\.gtimg\.cn\/q=[a-zA-Z0-9.,-]+$/);
  const online = await page.evaluate(() => state.stocks);
  for (const [id, rawCode] of [
    ["A:600519", "600519"],
    ["HK:00700", "00700"],
    ["US:AAPL", "AAPL.OQ"],
  ]) {
    const row = online.find((s) => s.id === id);
    const raw = quotes.get(rawCode);
    assert.ok(raw, id);
    assert.equal(row.price, +raw[3]);
    assert.equal(row.prev, +raw[4]);
    assert.equal(
      row.percent,
      +(((+raw[3] - raw[4]) * 100) / raw[4]).toFixed(2),
    );
    assert.equal(row.quoted_at.replace(/\D/g, ""), raw[30].replace(/\D/g, ""));
    assert.equal(
      row.amount,
      +(id.startsWith("A:") ? raw[35].split("/")[2] : raw[37]),
    );
    assert.equal(row.quote_source, "腾讯行情");
    assert.equal(row.group, "测试分组");
  }
  const upload = async (text) => {
    await page.setInputFiles("#csv", {
      name: "quotes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("市场,代码,币种,价格,报价时间\n" + text),
    });
    await page.waitForFunction(
      () => !document.querySelector("#csv").files.length,
    );
    await settle();
  };
  await upload("A,600519,CNY,1,2000-01-01\nUS,ZZZZZZZZZ,USD,10,2000-01-01");
  assert.equal(
    await page.evaluate(
      () => state.stocks.find((s) => s.code === "600519").quote_source,
    ),
    "腾讯行情",
  );
  assert.match(await page.innerText("#quoteStatus"), /ZZZZZZZZZ/);
  assert.equal(
    await page.evaluate(
      () => state.stocks.find((s) => s.code === "ZZZZZZZZZ").price,
    ),
    10,
  );
  await upload("HK,00700,HKD,120,2099-01-01");
  assert.equal(
    await page.evaluate(
      () => state.stocks.find((s) => s.code === "00700").price,
    ),
    120,
  );
  assert.match(await page.innerText("#quoteStatus"), /保留 .* 条较新报价/);
  const beforeRefresh = urls.length;
  await page.click("#quoteRefresh");
  await settle();
  assert.equal(urls.length, beforeRefresh + 1);
  await page.waitForTimeout(300);
  await page.reload();
  await open();
  await settle();
  assert.ok(await page.isChecked("#onlineQuotes"));
  assert.equal(urls.length, beforeRefresh + 2);
  await page.keyboard.press("Control+Shift+B");
  await page.waitForSelector("#progress");
  await page.evaluate(() => tick(true));
  await settle();
  assert.equal(urls.length, beforeRefresh + 2);
  await page.keyboard.press("Control+Shift+B");
  await settle();
  assert.equal(urls.length, beforeRefresh + 3);
  await page.uncheck("#onlineQuotes");
  const count = urls.length;
  await page.waitForTimeout(300);
  await page.reload();
  await open();
  assert.equal(await page.isChecked("#onlineQuotes"), false);
  assert.equal(urls.length, count);
  assert.ok(
    await page.evaluate(
      () => state.stocks.find((s) => s.code === "AAPL").price > 0,
    ),
  );
  assert.deepEqual(errors, []);
});
