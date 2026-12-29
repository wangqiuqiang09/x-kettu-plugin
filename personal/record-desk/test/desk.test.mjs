import { hnClient } from "./hn-client.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { chromium } from "playwright";

test("真实来源、工作表和本地行情", async (t) => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge",
  });
  const dir = await mkdtemp(join(tmpdir(), "desk-"));
  t.after(async () => {
    await browser.close();
    await rm(dir, { recursive: true });
  });
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  const articles = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const request = hnClient(t);
  const boards = new Map(),
    stories = new Map();
  let interrupted = true,
    currentBoard,
    blocked = 0;
  await page.exposeFunction("call", async (op, key, value) => {
    if (op === "get" || op === "article") {
      if (op === "article") articles.push(key);
      if (key.startsWith("https://hacker-news.firebaseio.com/")) {
        const story = key.match(/item\/(\d+)\.json$/);
        const offline =
          interrupted &&
          currentBoard === "Top" &&
          !!story &&
          Number(story[1]) === boards.get("Top")?.[2];
        if (offline) blocked++;
        const result = await request(key, offline);
        if (result.status === 200) {
          const data = JSON.parse(
            Buffer.from(result.parts[0], "base64").toString(),
          );
          if (story) stories.get(currentBoard).set(Number(story[1]), data);
          else {
            const board = ["Top", "Best", "New"].find((k) =>
              key.endsWith(k.toLowerCase() + "stories.json"),
            );
            currentBoard = board;
            stories.set(board, new Map());
            boards.set(board, data.slice(0, 30));
          }
        }
        return result;
      }
      const response = await fetch(key, {
        headers: { "Accept-Encoding": "gzip" },
        credentials: "omit",
        signal: AbortSignal.timeout(15000),
      });
      return {
        status: response.status,
        type: response.headers.get("content-type"),
        parts: [Buffer.from(await response.arrayBuffer()).toString("base64")],
      };
    }
    const path = join(dir, encodeURIComponent(key));
    if (op === "save") return writeFile(path, JSON.stringify(value));
    if (op === "load")
      return readFile(path, "utf8")
        .then(JSON.parse)
        .catch(() => null);
    throw Error(op);
  });
  const read = (path) => readFile(path, "utf8");
  const source = ts.transpile(
    (await read("src/data.ts")) +
      "\n" +
      (await read("src/reader.ts")) +
      "\n" +
      (await read("src/symbols.ts")) +
      "\n" +
      (await read("src/quotes.ts")) +
      "\n" +
      (await read("src/app.ts")),
    { target: ts.ScriptTarget.ES2022 },
  );
  async function start() {
    await page.setContent("<!doctype html><main></main>");
    await page.addStyleTag({ content: await read("sh.kettu/ui/style.css") });
    await page.addScriptTag({ content: source });
    await page.waitForSelector("#mode");
  }
  await start();
  await page.waitForFunction(() => !loading.size, null, { timeout: 210000 });
  const cold = await page.innerText("#hn-status");
  console.log("首次加载", cold);
  assert.match(cold, /缺 1 \/ 30 条（#3） · 仅显示部分结果，未缓存/);
  assert.deepEqual(
    await page.evaluate(() => partial.Top.rows.slice(0, 3).map((r) => r.rank)),
    [1, 2, 4],
  );
  assert.ok(await page.evaluate(() => !cache.Top && !incoming.Top));
  await assert.rejects(readFile(join(dir, "Top")), { code: "ENOENT" });
  interrupted = false;
  blocked = 0;
  await page.click('[data-retry="Top"]');
  await page.waitForFunction(() => !loading.size, null, { timeout: 150000 });
  assert.ok(await page.evaluate(() => !partial.Top && !!cache.Top));
  const counts = await page.evaluate(() => [
    Object.fromEntries(keys.map((k) => [k, cache[keyOf(k)]?.rows.length])),
    errors,
  ]);
  console.log(counts);
  assert.equal(await page.inputValue("#mode"), "数据库");
  await page.click("#run");
  assert.ok((await page.locator("tbody tr").count()) > 0);
  await page.fill("#sql", "DELETE FROM feed_records");
  await page.click("#run");
  assert.match(await page.innerText("#notice"), /SELECT/);
  await page.fill("#sql", "SELECT password FROM feed_records");
  await page.click("#run");
  assert.match(await page.innerText("#notice"), /未知字段/);
  await page.click("#clear");
  await page.click('[data-tab="2"]');
  for (const k of ["Top", "Best", "New"]) {
    await page.selectOption("#source", k);
    const ids = boards.get(k);
    const snapshot = await page.evaluate((key) => cache[key], k);
    assert.deepEqual(snapshot.report.ids, ids);
    assert.deepEqual(snapshot.report.failed, []);
    const live = ids
      .slice(0, 10)
      .map((id, i) => {
        const item = stories.get(k).get(id);
        assert.equal(item.id, id);
        if (item.deleted || item.dead) return null;
        const link = new URL(
          item.url || "https://news.ycombinator.com/item?id=" + id,
        );
        for (const name of [...link.searchParams.keys()])
          if (/^utm_/i.test(name)) link.searchParams.delete(name);
        return {
          rank: i + 1,
          id: String(id),
          title: item.title,
          url: link.href,
        };
      })
      .filter(Boolean);
    assert.deepEqual(
      snapshot.rows
        .filter((row) => row.rank <= 10)
        .map(({ rank, id, title, url }) => ({ rank, id, title, url })),
      live,
    );
    assert.deepEqual(
      (await page.locator("td.title").allTextContents()).slice(0, live.length),
      live.map((row) => row.title),
    );
    assert.deepEqual(
      (await page.locator("td.rank").allTextContents()).slice(0, live.length),
      live.map((row) => String(row.rank)),
    );
    console.log(k, "前十已核对", ids.slice(0, 10));
  }
  await page.selectOption("#source", "Top");
  const before = await page.evaluate(() => ({
    cache: cache.Top,
    pending: incoming.Top ?? null,
  }));
  const stored = await readFile(join(dir, "Top"), "utf8");
  interrupted = true;
  await page.evaluate(() => refresh("Top", true));
  assert.ok(blocked > 0);
  assert.deepEqual(
    await page.evaluate(() => ({
      cache: cache.Top,
      pending: incoming.Top ?? null,
    })),
    before,
  );
  assert.equal(await readFile(join(dir, "Top"), "utf8"), stored);
  const message = await page.innerText("#hn-status");
  console.log(message);
  assert.match(message, /\d\d:\d\d:\d\d 失败 · 缺 .*#3.*完整缓存/);
  assert.ok(
    await page.evaluate(() =>
      hnIssues.Top.report.failed.some(
        (slot) => slot.rank === 3 && slot.id === hnIssues.Top.report.ids[2],
      ),
    ),
  );
  interrupted = false;
  await page.click('[data-retry="Top"]');
  await page.waitForFunction(() => !loading.has("Top"), null, {
    timeout: 150000,
  });
  const restored = await page.evaluate(() => incoming.Top ?? cache.Top);
  assert.ok(restored.time > before.cache.time);
  assert.deepEqual(restored.report.failed, []);
  assert.deepEqual(restored.report.ids, boards.get("Top"));
  assert.equal(await page.locator('[data-retry="Top"]').count(), 0);
  console.log("重试恢复", restored.rows.length);
  assert.deepEqual(articles, []);
  await page.click('[data-tab="3"]');
  await page.selectOption("#source", "IT之家");
  await page.selectOption("#status", "未读");
  const longItem = await page.evaluate(() =>
    cache["IT之家"].rows.find((row) => row.feedText.length > 350),
  );
  await page.getByText(longItem.title, { exact: true }).first().click();
  assert.equal(
    await page.textContent("#reader .reader-text"),
    longItem.feedText,
  );
  assert.equal(
    await page.locator("#reader :is(img,iframe,script,a)").count(),
    0,
  );
  await page.click("#expandArticle");
  assert.ok((await page.locator("aside").boundingBox()).width > 320);
  await page.click("#expandArticle");
  await page.click("#close");
  assert.equal(
    await page.getByText(longItem.title, { exact: true }).count(),
    0,
  );
  await page.click('[data-tab="6"]');
  await page.selectOption("#source", "微博");
  await page.click("tbody tr:first-child .title");
  assert.match(await page.innerText("#reader"), /话题搜索/);
  assert.deepEqual(articles, []);
  await page.click('[data-tab="5"]');
  await page.selectOption("#source", "东方财富");
  const selectedUrl = await page.evaluate(() => cache["东方财富"].rows[0].url);
  await page.click("tbody tr:first-child .title");
  await page.waitForSelector("#reader .reader-text, #retryArticle", {
    timeout: 20000,
  });
  assert.deepEqual(articles, [selectedUrl]);
  assert.match(await page.innerText("#reader"), /^正文/);
  const body = await page.textContent("#reader .reader-text");
  assert.ok(body.length > 50);
  console.log(
    "IT之家 RSS、东方财富正文",
    longItem.feedText.length,
    body.length,
  );
  await page.click("#close");
  await page.click("tbody tr:first-child .title");
  assert.equal(await page.textContent("#reader .reader-text"), body);
  assert.deepEqual(articles, [selectedUrl]);
  await page.click("#close");
  await page.click('[data-tab="1"]');
  await page.click("#prev");
  await page.waitForSelector("td.title", { timeout: 20000 });
  await page.click("#today");
  await page.click('[data-tab="0"]');
  await page.selectOption("#mode", "Excel");
  await page.click("tbody tr:first-child .title");
  assert.equal((await page.locator("aside").boundingBox()).width, 320);
  await page.keyboard.press("f");
  await page.setViewportSize({ width: 900, height: 700 });
  assert.equal((await page.locator("aside").boundingBox()).height, 144);
  await page.keyboard.press("Escape");
  await page.selectOption("#mode", "终端");
  await page.fill("#search", "HN");
  await page.waitForSelector("mark");
  await page.click('[data-tab="8"]');
  await page.selectOption("#mode", "Excel");
  const csv =
    "市场,代码,币种,价格,报价时间,前收\nA,600000,CNY,10,2026-12-29,0\nHK,00700,HKD,220,2026-12-29,200\nUS,AAPL,USD,230,2026-12-29,250";
  const upload = async (s) => {
    await page.setInputFiles("#csv", {
      name: "stocks.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(s),
    });
    await page.waitForFunction(
      () => !document.querySelector("#csv").files.length,
    );
  };
  await upload(csv);
  assert.deepEqual(await page.locator("td.code").allTextContents(), [
    "600000",
    "00700",
    "AAPL",
  ]);
  assert.deepEqual(await page.locator("td.percent").allTextContents(), [
    "—",
    "10",
    "-8",
  ]);
  await upload(csv.replaceAll("12-29", "12-28").replace("220", "120"));
  await upload("市场,代码\nHK,700");
  assert.equal(await page.locator("td.price").nth(1).innerText(), "220");
  for (const mode of ["数据库", "终端", "Excel"]) {
    await page.selectOption("#mode", mode);
    await page.keyboard.press("Control+Shift+b");
    await page.waitForSelector("#progress");
    assert.doesNotMatch(await page.innerText("body"), /AAPL|SELECT|刷新/);
    await page.keyboard.press("Control+Shift+b");
  }
  await page.waitForTimeout(350);
  await page.reload();
  await start();
  assert.equal(await page.inputValue("#mode"), "Excel");
  assert.equal(await page.locator("td.code").count(), 3);
  assert.deepEqual(errors, []);
  assert.deepEqual(counts[1], {});
  for (const n of Object.values(counts[0])) assert.ok(n > 0);
});
