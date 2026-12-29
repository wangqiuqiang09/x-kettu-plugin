type Row = Record<string, any>;
const sheets = [
  "综合",
  "AI 日报",
  "Hacker News",
  "科技",
  "Linux.do",
  "财经",
  "国内头条",
  "X 精选",
  "自选股",
];
const hn = "https://hacker-news.firebaseio.com/v0/";
const hot = "https://hot.xhja.cn/board/";
const sources: Record<string, [number, number, string]> = {
  AITNT: [1, 30, "https://m.aitntnews.com/ainews/zh-CN/date/"],
  Top: [2, 2, hn + "topstories.json"],
  Best: [2, 2, hn + "beststories.json"],
  New: [2, 2, hn + "newstories.json"],
  IT之家: [3, 10, "https://www.ithome.com/rss/"],
  "36氪": [3, 30, hot + "36kr"],
  频道更新: [4, 10, "https://t.me/s/linux_do_channel"],
  东方财富: [5, 15, "https://finance.eastmoney.com/a/cywjh.html"],
  新浪财经: [5, 15, "https://finance.sina.com.cn/roll/"],
  微博: [6, 30, hot + "weibo"],
  百度: [6, 30, hot + "baidu"],
  知乎: [6, 30, hot + "zhihu"],
  AIHOT: [7, 15, "https://aihot.news/api/v1/items"],
};
const stamp = (n: number) =>
  new Date(n + 28800000).toISOString().slice(0, 19).replace("T", " ");
const today = () => stamp(Date.now()).slice(0, 10);
function clean(url: string) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return "";
    for (const k of [...u.searchParams.keys()])
      if (/^utm_/i.test(k)) u.searchParams.delete(k);
    return u.href;
  } catch {
    return "";
  }
}
function plain(s: string) {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(
      /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
      (_, k) =>
        (
          ({
            amp: "&",
            lt: "<",
            gt: ">",
            quot: '"',
            apos: "'",
            nbsp: " ",
          }) as Row
        )[k] ?? String.fromCodePoint(Number(k.slice(1).replace("x", "0x"))),
    )
    .replace(/\s+/g, " ")
    .trim();
}
function parseFeed(key: string, body: string, date: string) {
  const rows: Row[] = [];
  const add = (title: string, link: string, extra: Row) => {
    const url = clean(link),
      id = String(extra.id || url);
    if (url && title?.trim() && !rows.some((r) => r.id === id))
      rows.push({
        source: key,
        platform: key,
        title: title.trim(),
        url,
        id,
        ...extra,
      });
  };
  if (key === "AIHOT") {
    for (const i of JSON.parse(body).items) {
      const u = i.links?.original;
      if (
        /^https:\/\/(?:[\w-]+\.)*(?:x|twitter)\.com\/.+\/status\/\d+/i.test(u)
      )
        add(i.title, u, {
          source: i.source.name,
          published_at: i.publishedAt ? stamp(Date.parse(i.publishedAt)) : null,
          summary: i.summary,
          originalTitle: i.originalTitle,
        });
    }
  } else if (sources[key][2].startsWith(hot)) {
    const snapshot_at = body.match(/更新于\s*([\d-]+ [\d:]+)/)?.[1];
    for (const part of body.split('<li class="b-item">').slice(1)) {
      const url = part.match(/href="([^"]+)"/)?.[1];
      const rank = part.match(/class="b-rank[^"]*">(\d+)/)?.[1];
      const title = part.match(/class="b-title">([^<]+)/)?.[1];
      const score = part.match(/class="b-hot">([\d.]+)(万|亿)?/);
      if (url && title && rank)
        add(plain(title), plain(url), {
          rank: +rank,
          platform: "今日热榜",
          snapshot_at,
          heat: score
            ? Math.round(
                +score[1] *
                  (score[2] === "万" ? 10000 : score[2] === "亿" ? 1e8 : 1),
              )
            : null,
        });
    }
  } else if (key === "IT之家") {
    const doc = new DOMParser().parseFromString(body, "application/xml");
    for (const item of doc.querySelectorAll("item")) {
      const read = (k: string) => item.querySelector(k)?.textContent || "";
      add(read("title"), read("link"), {
        published_at: stamp(Date.parse(read("pubDate"))),
        feedText: feedText(read("description")),
      });
    }
  } else if (key === "频道更新") {
    for (const part of body.split("data-post=").slice(1).reverse()) {
      const a = part.match(
        /href="(https:\/\/linux\.do\/t\/topic\/(\d+)[^"]*)"[^>]*>(.*?)<\/a>/s,
      );
      const time = part.match(/<time[^>]*datetime="([^"]+)"/);
      if (a)
        add(plain(a[3]), a[1], {
          id: a[2],
          source: "Linux.do",
          platform: "频道更新",
          excerpt: feedText(part.match(/<pre\b[^>]*>(.*?)<\/pre>/s)?.[1] || ""),
          message_at: time ? stamp(Date.parse(time[1])) : null,
        });
    }
  } else if (sources[key][0] === 5) {
    for (const [, href, title] of body.matchAll(
      /<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs,
    )) {
      const url = href.startsWith("https://cj.sina.cn/article/norm_detail?url=")
        ? decodeURIComponent(href.split("url=")[1])
        : href;
      const d = url.match(
        /^https:\/\/finance\.(?:eastmoney\.com\/a\/|sina\.com\.cn\/.*?\/)(20\d\d)-?(\d\d)-?(\d\d).*?\.s?html/,
      );
      if (d) add(plain(title), url, { published_at: d.slice(1).join("-") });
    }
  } else {
    const daily = key === "AITNT";
    if (daily && !body.includes("/zh-CN/date/" + date + '"'))
      throw Error("日报日期不匹配");
    for (const [, json] of body.matchAll(
      /<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs,
    )) {
      const list = JSON.parse(json);
      if (list["@type"] !== "ItemList") continue;
      for (const i of list.itemListElement) {
        if (!daily) {
          add(i.name, i.url, { rank: i.position, platform: "今日热榜" });
          continue;
        }
        const a = i.item,
          id = new URL(a.url).searchParams.get("newId");
        if (id && a.datePublished.startsWith(date.slice(5)))
          add(a.headline, a.url, {
            id,
            published_at: date,
            summary: a.description,
          });
      }
    }
  }
  if (!rows.length) throw Error("暂无数据或页面结构变更");
  return rows;
}
type HnSlot = { id: number; rank: number };
type HnFailure = HnSlot & { reason: string };
type HnReport = { ids: number[]; removed: HnSlot[]; failed: HnFailure[] };
type FeedResult = { rows: Row[]; report?: HnReport };

async function readHn(url: string, get: (url: string) => Promise<string>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return JSON.parse(await get(url));
    } catch (error) {
      if (attempt >= 2 || /限流|HTTP 4\d\d/.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
  }
}

async function hnStory(
  key: string,
  slot: HnSlot,
  get: (url: string) => Promise<string>,
) {
  const { id, rank } = slot;
  const item = await readHn(hn + "item/" + id + ".json", get);
  if (item?.id !== id) throw Error("详情为空或 ID 不匹配");
  if (item.deleted === true || item.dead === true) return null;
  if (
    typeof item.title !== "string" ||
    !item.title.trim() ||
    !Number.isFinite(item.time)
  )
    throw Error("缺少标题或时间");
  const discussion = "https://news.ycombinator.com/item?id=" + id;
  return {
    id: String(id),
    title: item.title,
    url: clean(item.url) || discussion,
    discussion,
    post: item.text ? feedText(item.text) : undefined,
    source: "HN",
    platform: key,
    rank,
    heat: item.score,
    published_at: stamp(item.time * 1000),
  };
}

async function collect(
  key: string,
  date: string,
  get: (url: string) => Promise<string>,
): Promise<FeedResult> {
  const [sheet, , url] = sources[key];
  if (sheet !== 2)
    return {
      rows: parseFeed(key, await get(url + (sheet === 1 ? date : "")), date),
    };
  const list = await readHn(url, get);
  if (!Array.isArray(list) || !list.length) throw Error("未取得榜单 ID");
  const ids: number[] = list.slice(0, 30);
  if (
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  )
    throw Error("榜单 ID 无效或重复");
  const rows: Row[] = [];
  const report: HnReport = { ids, removed: [], failed: [] };
  for (let start = 0; start < ids.length; start += 4) {
    const slots = ids
      .slice(start, start + 4)
      .map((id, i) => ({ id, rank: start + i + 1 }));
    const results = await Promise.allSettled(
      slots.map((slot) => hnStory(key, slot, get)),
    );
    results.forEach((result, i) => {
      if (result.status === "rejected")
        report.failed.push({ ...slots[i], reason: String(result.reason) });
      else if (result.value === null) report.removed.push(slots[i]);
      else rows.push(result.value);
    });
  }
  return { rows, report };
}

function completeHn(snapshot: Row) {
  const { rows, report } = snapshot;
  if (!Array.isArray(rows)) return false;
  if (!report)
    return (
      rows.length === 30 &&
      new Set(rows.map((r) => r.id)).size === 30 &&
      rows.every((r, i) => r.rank === i + 1)
    );
  const entries = [...rows, ...report.removed];
  return (
    !report.failed.length &&
    entries.length === report.ids.length &&
    new Set(entries.map((r) => r.rank)).size === entries.length &&
    entries.every((r) => report.ids[r.rank - 1] === Number(r.id))
  );
}
const newsFields = {
  title: "标题",
  source: "来源",
  published_at: "发布时间",
  heat: "热度",
  rank: "源排名",
  status: "状态",
};
const stocksFields = {
  code: "代码",
  name: "名称",
  price: "最新价",
  percent: "涨跌幅 %",
  quoted_at: "报价时间",
  quote_source: "行情来源",
  currency: "币种",
  change: "涨跌额",
  prev: "前收",
  amount: "成交额",
  high: "最高价",
  low: "最低价",
  volume: "成交量",
  market: "市场",
  group: "分组",
  imported_at: "导入时间",
};
function stock(market: string, input: string, name: string, group: string) {
  const code = input.trim().toUpperCase(),
    currency = ({ A: "CNY", HK: "HKD", US: "USD" } as Row)[market];
  if (
    !currency ||
    !(
      market === "A"
        ? /^\d{6}$/
        : market === "HK"
          ? /^\d{5}$/
          : /^[A-Z][A-Z.-]{0,11}$/
    ).test(code)
  )
    throw Error("代码格式示例 600000、00700、AAPL");
  return {
    id: market + ":" + code,
    market,
    code,
    currency,
    name,
    group: group || "默认",
  };
}
function importCSV(text: string, stocks: Row[]) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const cells = line.match(/("(?:[^"]|"")*"|[^",]*)(?=,|$)/g);
      if (!cells || line.replace(/"(?:[^"]|"")*"/g, "").includes('"'))
        throw Error("CSV 引号错误");
      return line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) =>
        x
          .trim()
          .replace(/^"(.*)"$/, "$1")
          .replaceAll('""', '"'),
      );
    });
  const fields = lines.shift()!.map(
    (f) =>
      Object.entries({
        ...stocksFields,
        price: "价格",
        quoted_at: "报价日期",
        prev: "前收",
      }).find(([, v]) => v === f)?.[0] ||
      ({ 最新价: "price", 报价时间: "quoted_at" } as Row)[f] ||
      f,
  );
  if (!lines.length) throw Error("缺少数据行");
  const next = stocks.slice();
  for (const line of lines) {
    if (line.length !== fields.length) throw Error("CSV 列数错误");
    const r = Object.fromEntries(fields.map((k, i) => [k, line[i]]));
    const q = stock(
      ({ A股: "A", 港股: "HK", 美股: "US" } as Row)[r.market] || r.market,
      r.code || "",
      r.name,
      r.group,
    );
    const t = r.quoted_at?.replace("T", " ");
    if (
      r.currency !== q.currency ||
      !r.price ||
      !t ||
      !/^\d{4}-\d\d-\d\d( ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?)?$/.test(t) ||
      !Number.isFinite(Date.parse(t)) ||
      new Date(t.slice(0, 10)).toISOString().slice(0, 10) !== t.slice(0, 10)
    )
      throw Error("检查市场、币种、价格、报价日期 YYYY-MM-DD 或完整时间");
    const values: Row = {};
    for (const k of [
      "price",
      "prev",
      "amount",
      "volume",
      "high",
      "low",
      "change",
      "percent",
    ]) {
      if (!r[k]) continue;
      if (
        !/^-?\d+(\.\d+)?$/.test(r[k]) ||
        !Number.isFinite(+r[k]) ||
        (+r[k] < 0 && !["change", "percent"].includes(k))
      )
        throw Error("数值无效 " + k);
      values[k] = +r[k];
    }
    if (values.prev != null) {
      values.change = +(values.price - values.prev).toFixed(6);
      values.percent = values.prev
        ? +((100 * values.change) / values.prev).toFixed(2)
        : null;
    }
    const index = next.findIndex((s) => s.id === q.id),
      old = next[index];
    if (old?.quoted_at >= t) continue;
    next[index < 0 ? next.length : index] = {
      ...q,
      name: q.name || old?.name,
      group: r.group || old?.group || q.group,
      ...values,
      quoted_at: t,
      quote_source: "CSV",
      imported_at: stamp(Date.now()),
    };
  }
  return next;
}
function query(sql: string, table: string, allowed: string[]) {
  const m = sql
    .trim()
    .match(
      /^select\s+(\*|\w+(?:\s*,\s*\w+)*)\s+from\s+(\w+)(?:\s+where\s+(\w+)\s*=\s*(?:'([^']*)'|(-?\d+(?:\.\d+)?)))?(?:\s+order\s+by\s+(\w+)(?:\s+(asc|desc))?)?(?:\s+limit\s+(\d+))?\s*;?$/i,
    );
  if (!m || m[2] !== table) throw Error("仅支持当前表的单表 SELECT");
  const cols = m[1] === "*" ? [] : m[1].split(/\s*,\s*/);
  for (const k of [...cols, m[3], m[6]])
    if (k && !allowed.includes(k)) throw Error("未知字段 " + k);
  return {
    cols,
    where: m[3],
    equals: m[4] ?? m[5],
    order: m[6],
    dir: m[7]?.toLowerCase() === "desc" ? -1 : 1,
    limit: m[8] ? Number(m[8]) : Infinity,
  };
}
