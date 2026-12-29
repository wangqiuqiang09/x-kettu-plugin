"use strict";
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
const sources = {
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
const stamp = (n) => new Date(n + 28800000).toISOString().slice(0, 19).replace("T", " ");
const today = () => stamp(Date.now()).slice(0, 10);
function clean(url) {
    try {
        const u = new URL(url);
        if (!/^https?:$/.test(u.protocol) || u.username || u.password)
            return "";
        for (const k of [...u.searchParams.keys()])
            if (/^utm_/i.test(k))
                u.searchParams.delete(k);
        return u.href;
    }
    catch {
        return "";
    }
}
function plain(s) {
    return s
        .replace(/<[^>]*>/g, " ")
        .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, k) => ({
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
    })[k] ?? String.fromCodePoint(Number(k.slice(1).replace("x", "0x"))))
        .replace(/\s+/g, " ")
        .trim();
}
function parseFeed(key, body, date) {
    const rows = [];
    const add = (title, link, extra) => {
        const url = clean(link), id = String(extra.id || url);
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
            if (/^https:\/\/(?:[\w-]+\.)*(?:x|twitter)\.com\/.+\/status\/\d+/i.test(u))
                add(i.title, u, {
                    source: i.source.name,
                    published_at: i.publishedAt ? stamp(Date.parse(i.publishedAt)) : null,
                    summary: i.summary,
                    originalTitle: i.originalTitle,
                });
        }
    }
    else if (sources[key][2].startsWith(hot)) {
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
                        ? Math.round(+score[1] *
                            (score[2] === "万" ? 10000 : score[2] === "亿" ? 1e8 : 1))
                        : null,
                });
        }
    }
    else if (key === "IT之家") {
        const doc = new DOMParser().parseFromString(body, "application/xml");
        for (const item of doc.querySelectorAll("item")) {
            const read = (k) => item.querySelector(k)?.textContent || "";
            add(read("title"), read("link"), {
                published_at: stamp(Date.parse(read("pubDate"))),
                feedText: feedText(read("description")),
            });
        }
    }
    else if (key === "频道更新") {
        for (const part of body.split("data-post=").slice(1).reverse()) {
            const a = part.match(/href="(https:\/\/linux\.do\/t\/topic\/(\d+)[^"]*)"[^>]*>(.*?)<\/a>/s);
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
    }
    else if (sources[key][0] === 5) {
        for (const [, href, title] of body.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)) {
            const url = href.startsWith("https://cj.sina.cn/article/norm_detail?url=")
                ? decodeURIComponent(href.split("url=")[1])
                : href;
            const d = url.match(/^https:\/\/finance\.(?:eastmoney\.com\/a\/|sina\.com\.cn\/.*?\/)(20\d\d)-?(\d\d)-?(\d\d).*?\.s?html/);
            if (d)
                add(plain(title), url, { published_at: d.slice(1).join("-") });
        }
    }
    else {
        const daily = key === "AITNT";
        if (daily && !body.includes("/zh-CN/date/" + date + '"'))
            throw Error("日报日期不匹配");
        for (const [, json] of body.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs)) {
            const list = JSON.parse(json);
            if (list["@type"] !== "ItemList")
                continue;
            for (const i of list.itemListElement) {
                if (!daily) {
                    add(i.name, i.url, { rank: i.position, platform: "今日热榜" });
                    continue;
                }
                const a = i.item, id = new URL(a.url).searchParams.get("newId");
                if (id && a.datePublished.startsWith(date.slice(5)))
                    add(a.headline, a.url, {
                        id,
                        published_at: date,
                        summary: a.description,
                    });
            }
        }
    }
    if (!rows.length)
        throw Error("暂无数据或页面结构变更");
    return rows;
}
async function readHn(url, get) {
    for (let attempt = 0;; attempt++) {
        try {
            return JSON.parse(await get(url));
        }
        catch (error) {
            if (attempt >= 2 || /限流|HTTP 4\d\d/.test(String(error)))
                throw error;
            await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        }
    }
}
async function hnStory(key, slot, get) {
    const { id, rank } = slot;
    const item = await readHn(hn + "item/" + id + ".json", get);
    if (item?.id !== id)
        throw Error("详情为空或 ID 不匹配");
    if (item.deleted === true || item.dead === true)
        return null;
    if (typeof item.title !== "string" ||
        !item.title.trim() ||
        !Number.isFinite(item.time))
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
async function collect(key, date, get) {
    const [sheet, , url] = sources[key];
    if (sheet !== 2)
        return {
            rows: parseFeed(key, await get(url + (sheet === 1 ? date : "")), date),
        };
    const list = await readHn(url, get);
    if (!Array.isArray(list) || !list.length)
        throw Error("未取得榜单 ID");
    const ids = list.slice(0, 30);
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0) ||
        new Set(ids).size !== ids.length)
        throw Error("榜单 ID 无效或重复");
    const rows = [];
    const report = { ids, removed: [], failed: [] };
    for (let start = 0; start < ids.length; start += 4) {
        const slots = ids
            .slice(start, start + 4)
            .map((id, i) => ({ id, rank: start + i + 1 }));
        const results = await Promise.allSettled(slots.map((slot) => hnStory(key, slot, get)));
        results.forEach((result, i) => {
            if (result.status === "rejected")
                report.failed.push({ ...slots[i], reason: String(result.reason) });
            else if (result.value === null)
                report.removed.push(slots[i]);
            else
                rows.push(result.value);
        });
    }
    return { rows, report };
}
function completeHn(snapshot) {
    const { rows, report } = snapshot;
    if (!Array.isArray(rows))
        return false;
    if (!report)
        return (rows.length === 30 &&
            new Set(rows.map((r) => r.id)).size === 30 &&
            rows.every((r, i) => r.rank === i + 1));
    const entries = [...rows, ...report.removed];
    return (!report.failed.length &&
        entries.length === report.ids.length &&
        new Set(entries.map((r) => r.rank)).size === entries.length &&
        entries.every((r) => report.ids[r.rank - 1] === Number(r.id)));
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
function stock(market, input, name, group) {
    const code = input.trim().toUpperCase(), currency = { A: "CNY", HK: "HKD", US: "USD" }[market];
    if (!currency ||
        !(market === "A"
            ? /^\d{6}$/
            : market === "HK"
                ? /^\d{5}$/
                : /^[A-Z][A-Z.-]{0,11}$/).test(code))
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
function importCSV(text, stocks) {
    const lines = text
        .trim()
        .split(/\r?\n/)
        .map((line) => {
        const cells = line.match(/("(?:[^"]|"")*"|[^",]*)(?=,|$)/g);
        if (!cells || line.replace(/"(?:[^"]|"")*"/g, "").includes('"'))
            throw Error("CSV 引号错误");
        return line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => x
            .trim()
            .replace(/^"(.*)"$/, "$1")
            .replaceAll('""', '"'));
    });
    const fields = lines.shift().map((f) => Object.entries({
        ...stocksFields,
        price: "价格",
        quoted_at: "报价日期",
        prev: "前收",
    }).find(([, v]) => v === f)?.[0] ||
        { 最新价: "price", 报价时间: "quoted_at" }[f] ||
        f);
    if (!lines.length)
        throw Error("缺少数据行");
    const next = stocks.slice();
    for (const line of lines) {
        if (line.length !== fields.length)
            throw Error("CSV 列数错误");
        const r = Object.fromEntries(fields.map((k, i) => [k, line[i]]));
        const q = stock({ A股: "A", 港股: "HK", 美股: "US" }[r.market] || r.market, r.code || "", r.name, r.group);
        const t = r.quoted_at?.replace("T", " ");
        if (r.currency !== q.currency ||
            !r.price ||
            !t ||
            !/^\d{4}-\d\d-\d\d( ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?)?$/.test(t) ||
            !Number.isFinite(Date.parse(t)) ||
            new Date(t.slice(0, 10)).toISOString().slice(0, 10) !== t.slice(0, 10))
            throw Error("检查市场、币种、价格、报价日期 YYYY-MM-DD 或完整时间");
        const values = {};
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
            if (!r[k])
                continue;
            if (!/^-?\d+(\.\d+)?$/.test(r[k]) ||
                !Number.isFinite(+r[k]) ||
                (+r[k] < 0 && !["change", "percent"].includes(k)))
                throw Error("数值无效 " + k);
            values[k] = +r[k];
        }
        if (values.prev != null) {
            values.change = +(values.price - values.prev).toFixed(6);
            values.percent = values.prev
                ? +((100 * values.change) / values.prev).toFixed(2)
                : null;
        }
        const index = next.findIndex((s) => s.id === q.id), old = next[index];
        if (old?.quoted_at >= t)
            continue;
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
function query(sql, table, allowed) {
    const m = sql
        .trim()
        .match(/^select\s+(\*|\w+(?:\s*,\s*\w+)*)\s+from\s+(\w+)(?:\s+where\s+(\w+)\s*=\s*(?:'([^']*)'|(-?\d+(?:\.\d+)?)))?(?:\s+order\s+by\s+(\w+)(?:\s+(asc|desc))?)?(?:\s+limit\s+(\d+))?\s*;?$/i);
    if (!m || m[2] !== table)
        throw Error("仅支持当前表的单表 SELECT");
    const cols = m[1] === "*" ? [] : m[1].split(/\s*,\s*/);
    for (const k of [...cols, m[3], m[6]])
        if (k && !allowed.includes(k))
            throw Error("未知字段 " + k);
    return {
        cols,
        where: m[3],
        equals: m[4] ?? m[5],
        order: m[6],
        dir: m[7]?.toLowerCase() === "desc" ? -1 : 1,
        limit: m[8] ? Number(m[8]) : Infinity,
    };
}
function textFragment(source) {
    // 模板内容不挂到页面上，避免外站的图片、脚本和 iframe 发起请求。
    const template = document.createElement("template");
    template.innerHTML = source;
    const tree = template.content;
    tree
        .querySelectorAll("script, style, noscript, iframe, object, embed, svg, form, button, [hidden], [aria-hidden=true]")
        .forEach((el) => el.remove());
    return tree;
}
function paragraphs(root) {
    root
        .querySelectorAll("br, p, div, li, blockquote, pre, h1, h2, h3, h4, h5, h6, section, tr")
        .forEach((el) => el.after("\n"));
    return (root.textContent || "")
        .split(/\r?\n/)
        .map((s) => s.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n\n");
}
function feedText(html) {
    return paragraphs(textFragment(html));
}
function extractArticle(html) {
    const tree = textFragment(html);
    tree
        .querySelectorAll("nav, footer, aside, .comments, #comments, .related, .advertisement, .share, .sidebar, [role=navigation]")
        .forEach((el) => el.remove());
    const hint = (tree.textContent || "").trim().slice(0, 400);
    if (/正在进行安全检测|请完成安全验证|just a moment\.\.\.|verify you are human|enable javascript and cookies to continue/i.test(hint))
        throw Error("来源需要浏览器验证");
    const known = tree.querySelector("#ContentBody, #artibody, .new-content, #paragraph, .article-content__content, [itemprop=articleBody], .available-content, .cooked, .fatitem .toptext, .RichContent-inner");
    const scores = new Map();
    if (!known) {
        for (const block of tree.querySelectorAll("p, pre, blockquote, li")) {
            const length = block.textContent?.trim().length || 0;
            if (length < 24 || block.closest("header,a"))
                continue;
            const linked = [...block.querySelectorAll("a")].reduce((n, link) => n + (link.textContent?.length || 0), 0);
            const weight = Math.min(length - linked, 800);
            if (weight < 20)
                continue;
            const parent = block.parentElement;
            if (!parent)
                continue;
            scores.set(parent, (scores.get(parent) || 0) + weight);
            const article = parent.closest("article, .post-content, .entry-content, .article-body, .markdown-body");
            if (article && parent !== article)
                scores.set(article, (scores.get(article) || 0) + weight);
        }
    }
    const best = [...scores].sort((a, b) => b[1] - a[1])[0]?.[0];
    const target = known || best || tree.querySelector("article, main, [role=main]");
    const text = target
        ? paragraphs(target)
        : tree.querySelectorAll("p").length > 1
            ? paragraphs(tree)
            : "";
    if (text.length < (known ? 10 : 80))
        throw Error("页面未提供可提取的公开正文");
    return text;
}
function embedded(row) {
    if (row.feedText)
        return { label: "RSS 正文", text: row.feedText };
    if (row.post && row.url === row.discussion)
        return { label: "HN 原帖", text: row.post };
}
function isTopic(row) {
    return row.board === "微博" || row.board === "百度";
}
const readings = new Map();
let readingUrl = "";
let readingError = "";
let readingWide = false;
let requestNumber = 0;
function readingMarkup(row) {
    const article = embedded(row) || readings.get(row.url);
    const section = (label, text) => '<div class="reader-label">' +
        esc(label) +
        '</div><div class="reader-text">' +
        esc(text) +
        "</div>";
    if (article)
        return section(article.label, article.text);
    if (isTopic(row))
        return "该热榜提供话题搜索链接，可在浏览器中查看相关报道。";
    const status = row.url !== readingUrl
        ? ""
        : readingError
            ? '<div class="reader-error">' +
                esc(readingError) +
                " " +
                btn("retryArticle", "重试正文") +
                "</div>"
            : "正在读取原文…";
    return ((row.excerpt ? section("频道摘录", row.excerpt) : "") +
        (row.post ? section("HN 发帖内容", row.post) : "") +
        (row.originalTitle ? section("来源原文摘录", row.originalTitle) : "") +
        (row.summary ? section("来源摘要", row.summary) : "") +
        status);
}
async function readArticle(row) {
    if (embedded(row) || isTopic(row) || readings.has(row.url))
        return;
    const number = ++requestNumber;
    readingUrl = row.url;
    readingError = "";
    function show() {
        const panel = $("reader");
        if (!panel || panel.dataset.url !== row.url || number !== requestNumber)
            return;
        panel.innerHTML = readingMarkup(row);
        click("retryArticle", () => void readArticle(row));
    }
    show();
    try {
        const url = clean(row.url);
        if (!url)
            throw Error("原文链接无效");
        const text = await fetchText(url, true);
        if (number !== requestNumber)
            return;
        const body = extractArticle(text);
        if (readings.size >= 20)
            readings.delete(readings.keys().next().value);
        readings.set(url, {
            label: row.board === "AITNT" ? "AITNT 正文" : "正文",
            text: body,
        });
    }
    catch (error) {
        if (number !== requestNumber)
            return;
        readingError = String(error)
            .replace(/^Error:\s*/, "")
            .slice(0, 140);
    }
    show();
}
const directories = [
    { market: "A", url: "https://www.cninfo.com.cn/new/data/szse_stock.json" },
    { market: "HK", url: "https://www.cninfo.com.cn/new/data/hke_stock.json" },
    ...["NASDAQ", "NYSE", "AMEX"].map((exchange) => ({
        market: "US",
        url: "https://raw.githubusercontent.com/irachex/open-stock-data/main/symbols/" +
            exchange +
            ".csv",
    })),
];
const names = new Map();
const localNames = [
    ["A:600519", "贵州茅台", "茅台"],
    ["A:600000", "浦发银行", ""],
    ["A:000001", "平安银行", ""],
    ["A:300750", "宁德时代", ""],
    ["A:002594", "比亚迪", ""],
    ["A:601318", "中国平安", ""],
    ["HK:00700", "腾讯控股", "腾讯"],
    ["HK:09988", "阿里巴巴-W", "阿里巴巴"],
    ["HK:01810", "小米集团-W", "小米"],
    ["HK:03690", "美团-W", "美团"],
    ["HK:01211", "比亚迪股份", ""],
    ["US:AAPL", "Apple", "苹果"],
    ["US:MSFT", "Microsoft", "微软"],
    ["US:NVDA", "NVIDIA", "英伟达"],
    ["US:TSLA", "Tesla", "特斯拉"],
    ["US:AMZN", "Amazon", "亚马逊"],
    ["US:META", "Meta", "脸书"],
    ["US:GOOGL", "Alphabet", "谷歌"],
    ["US:AMD", "Advanced Micro Devices", "超威半导体"],
    ["US:BABA", "Alibaba", "阿里巴巴"],
    ["US:PDD", "PDD Holdings", "拼多多"],
];
function symbolKey(value) {
    return value.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
}
function indexSymbol(market, [code, name, alias]) {
    const id = market + ":" + code;
    const terms = [
        code,
        symbolKey(name),
        symbolKey(alias),
        ...(names.get(id)?.terms || []),
    ];
    names.set(id, {
        market,
        code,
        name,
        terms: [...new Set(terms.filter(Boolean))],
    });
}
for (const [id, name, alias] of localNames) {
    const [market, code] = id.split(":");
    indexSymbol(market, [code, name, alias]);
}
function readDirectory(market, text) {
    const rows = [];
    if (market === "US") {
        for (const line of text.split(/\r?\n/)) {
            const item = /^([A-Z][A-Z./-]{0,11}),US,(.+),(?:NASDAQ|NYSE|AMEX),stock$/.exec(line);
            if (!item)
                continue;
            const name = item[2]
                .replace(/^"|"$/g, "")
                .replace(/""/g, '"')
                .replace(/ (Common Stock|Ordinary Shares)$/i, "");
            rows.push([item[1].replace("/", "."), name, ""]);
        }
    }
    else {
        const category = market === "A" ? "A股" : "港股";
        for (const item of JSON.parse(text).stockList) {
            if (item.category !== category ||
                !item.zwjc ||
                !(market === "A" ? /^\d{6}$/ : /^\d{5}$/).test(item.code))
                continue;
            rows.push([item.code, item.zwjc, item.pinyin || ""]);
        }
    }
    if (!rows.length)
        throw Error("股票名录为空");
    return rows;
}
const pendingDirectories = new Set();
const failedDirectories = new Set();
let directoryTime = 0;
async function loadDirectory(market, url) {
    const key = "symbols-" + url.split("/").pop();
    pendingDirectories.add(key);
    try {
        const cached = await call("load", key);
        if (cached?.rows?.length) {
            for (const row of cached.rows)
                indexSymbol(market, row);
            if (Date.now() - cached.time < 86400000)
                return;
        }
        const rows = readDirectory(market, await fetchText(url, false));
        for (const row of rows)
            indexSymbol(market, row);
        await call("save", key, { time: Date.now(), rows });
    }
    catch {
        failedDirectories.add(key);
    }
    finally {
        pendingDirectories.delete(key);
        if (!pendingDirectories.size && fillStockNames()) {
            save();
            if (watch() && !hidden)
                render();
        }
        showStockMatches();
    }
}
function fillStockNames() {
    let changed = false;
    for (const row of state.stocks) {
        const match = names.get(row.id);
        if (row.name || !match)
            continue;
        row.name = match.name;
        changed = true;
    }
    return changed;
}
function loadDirectories() {
    if (pendingDirectories.size || Date.now() - directoryTime < 86400000)
        return;
    directoryTime = Date.now();
    failedDirectories.clear();
    for (const { market, url } of directories)
        void loadDirectory(market, url);
}
function parseTicker(input, market) {
    const key = symbolKey(input);
    const code = key
        .replace(/^(SH|SZ|BJ|HK)[.:]?(?=\d)|^US[.:]/, "")
        .replace(/\.(SH|SZ|BJ|HK|US)$/, "")
        .replace("/", ".");
    if (/^\d{6}$/.test(code))
        return { market: "A", code };
    if (/^\d{1,5}$/.test(code) && market !== "A")
        return { market: "HK", code: code.padStart(5, "0") };
    if (/^[A-Z][A-Z.-]{0,11}$/.test(code))
        return { market: "US", code };
}
function findSymbols(input, market) {
    const key = symbolKey(input);
    const ticker = parseTicker(key, market);
    const matches = [];
    for (const item of names.values()) {
        if (market && item.market !== market)
            continue;
        const score = ticker?.code === item.code && ticker.market === item.market
            ? 0
            : item.terms.includes(key)
                ? 1
                : item.terms.some((t) => t.startsWith(key))
                    ? 2
                    : item.terms.some((t) => t.includes(key))
                        ? 3
                        : 4;
        if (score < 4)
            matches.push({ item, score });
    }
    return matches
        .sort((a, b) => a.score - b.score || a.item.code.localeCompare(b.item.code))
        .slice(0, 8);
}
let stockChoice = -1;
let stockEditing = false;
function stockQuery() {
    return ($("code").value || $("name").value || $("search").value).trim();
}
function showStockMatches() {
    const list = $("stockMatches");
    if (!list)
        return;
    list.replaceChildren();
    const input = stockQuery();
    if (!input || !stockEditing)
        return;
    const found = findSymbols(input, $("market").value);
    for (const [index, { item }] of found.entries()) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.market = item.market;
        button.dataset.code = item.code;
        button.textContent = item.market + "  " + item.code + "  " + item.name;
        button.title = button.textContent;
        if (index === stockChoice)
            button.className = "on";
        list.append(button);
    }
    if (!found.length) {
        list.textContent = pendingDirectories.size
            ? "读取股票名录中…"
            : "未匹配到股票，可填写完整代码与名称手动添加。";
    }
    if (failedDirectories.size && !pendingDirectories.size) {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.id = "retrySymbols";
        retry.textContent = "部分名录未更新 · 重试";
        list.append(retry);
    }
}
function resolveStock(choice) {
    const input = stockQuery();
    if (!input)
        throw Error("请输入股票名称或代码");
    const group = $("group").value.trim();
    if (choice)
        return stock(choice.market, choice.code, choice.name, group);
    const market = $("market").value;
    const code = $("code").value.trim(), name = $("name").value.trim();
    const matches = findSymbols(input, market);
    const first = matches[0];
    const ticker = parseTicker(input, market);
    if (code && name && ticker)
        return stock(market || ticker.market, ticker.code, name, group);
    if (first &&
        (first.score === 0 ||
            (first.score === 1 && matches[1]?.score !== 1) ||
            (matches.length === 1 &&
                symbolKey(input).length >= 2 &&
                !pendingDirectories.size))) {
        const { item } = first;
        return stock(item.market, item.code, item.name, group);
    }
    if (matches.length)
        throw Error("请从候选列表中选择要添加的股票");
    if (ticker && (code || ticker.market !== "US" || market === "US")) {
        if (market && market !== ticker.market)
            throw Error("代码与所选市场不符，请改用自动识别");
        return stock(ticker.market, ticker.code, "", group);
    }
    throw Error(pendingDirectories.size
        ? "正在读取股票名录，请稍后再试"
        : "未找到匹配的股票，请检查名称或填写代码");
}
const quoteEndpoint = "https://qt.gtimg.cn/q=";
const USclock = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});
function exchangeTime(market, now) {
    return market === "US" ? USclock.format(now) : stamp(now);
}
function tradingHours(market, now) {
    const local = exchangeTime(market, now);
    const weekday = new Date(local.slice(0, 10)).getUTCDay();
    if (!weekday || weekday === 6)
        return false;
    const minutes = Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
    if (market === "US")
        return minutes >= 570 && minutes <= 965;
    const hk = market === "HK";
    return ((minutes >= 555 && minutes <= (hk ? 720 : 690)) ||
        (minutes >= 780 && minutes <= (hk ? 975 : 930)));
}
function quoteSymbol(row) {
    const code = row.code;
    if (row.market === "HK" && /^\d{5}$/.test(code))
        return "hk" + code;
    if (row.market === "US" && /^[A-Z][A-Z.-]{0,11}$/.test(code))
        return "us" + code;
    if (row.market !== "A" || !/^\d{6}$/.test(code))
        return "";
    if (/^(4|8|92)/.test(code))
        return "bj" + code;
    if (/^[56]/.test(code))
        return "sh" + code;
    return /^[0123]/.test(code) ? "sz" + code : "";
}
function quoteTime(raw) {
    const parts = /^(\d{4})[-/]?(\d\d)[-/]?(\d\d) ?(\d\d):?(\d\d):?(\d\d)$/.exec(raw);
    if (!parts)
        return "";
    const [, y, m, d, h, i, s] = parts;
    const time = y + "-" + m + "-" + d + "T" + h + ":" + i + ":" + s;
    const stampValue = Date.parse(time + "Z");
    return Number.isFinite(stampValue) &&
        new Date(stampValue).toISOString().startsWith(time)
        ? time.replace("T", " ")
        : "";
}
function quoteNumber(input) {
    if (!input || !/^-?\d+(\.\d+)?$/.test(input))
        return undefined;
    const value = Number(input);
    return Number.isFinite(value) ? value : undefined;
}
function parseQuote(row, fields) {
    const us = row.market === "US", mainland = row.market === "A";
    if (fields.length < 38 || fields[40] === "D" || fields[40] === "S")
        return;
    const code = fields[2];
    if (code !== row.code &&
        !(us &&
            code.startsWith(row.code + ".") &&
            /^[A-Z]{1,3}$/.test(code.slice(row.code.length + 1))))
        return;
    const currency = fields[us ? 35 : mainland ? 82 : 75];
    if (currency && currency !== row.currency)
        return;
    const quoted_at = quoteTime(fields[30]), price = quoteNumber(fields[3]), prev = quoteNumber(fields[4]);
    if (!quoted_at ||
        quoted_at.slice(0, 10) >
            exchangeTime(row.market, Date.now()).slice(0, 10) ||
        !price ||
        price < 0 ||
        !prev ||
        prev < 0)
        return;
    const change = +(price - prev).toFixed(6);
    return {
        price,
        prev,
        change,
        percent: +((change * 100) / prev).toFixed(2),
        high: quoteNumber(fields[33]),
        low: quoteNumber(fields[34]),
        volume: quoteNumber(fields[36]),
        amount: quoteNumber(mainland ? fields[35].split("/")[2] : fields[37]),
        quoted_at,
        quote_source: "腾讯行情",
        imported_at: undefined,
    };
}
let quoteEpoch = 0, quoteBusy = false, lastAttempt = 0;
let quoteMessage = "";
function stopQuotes() {
    ++quoteEpoch;
    quoteBusy = false;
    lastAttempt = 0;
    quoteMessage = "";
}
function canFetchQuotes() {
    return state.onlineQuotes && watch() && !hidden && !document.hidden;
}
function quoteStatus() {
    const csv = "CSV 导入 " + (state.imported || "—");
    if (!state.onlineQuotes)
        return "在线行情关闭 · " + csv;
    const now = Date.now();
    const markets = new Set(state.stocks.map((r) => r.market));
    const old = state.stocks.filter((r) => r.quoted_at &&
        r.quoted_at.slice(0, 10) < exchangeTime(r.market, now).slice(0, 10)).length;
    const interval = [...markets].some((m) => tradingHours(m, now))
        ? "交易时段每 30 秒"
        : "非交易时段每 10 分钟";
    const message = quoteBusy ? "获取中…" : quoteMessage;
    return [
        "腾讯行情",
        message,
        state.lastQuoteAt ? "上次获取 " + stamp(state.lastQuoteAt) : "",
        old ? old + " 条非今日报价" : "",
        interval,
        "报价按市场当地时间，可能延迟",
        csv,
    ]
        .filter(Boolean)
        .join(" · ");
}
async function refreshQuotes(force) {
    if (!canFetchQuotes() || !state.stocks.length || quoteBusy)
        return;
    const now = Date.now();
    if (!force &&
        lastAttempt &&
        now - lastAttempt < 600000 &&
        !state.stocks.some((r) => tradingHours(r.market, now)))
        return;
    lastAttempt = now;
    const epoch = ++quoteEpoch;
    quoteBusy = true;
    if ($("quoteRefresh"))
        $("quoteRefresh").disabled = true;
    if ($("quoteStatus"))
        $("quoteStatus").textContent = quoteStatus();
    const stocks = state.stocks.slice();
    const results = new Map();
    const errors = [];
    const expected = new Map(stocks.map((r) => [quoteSymbol(r), r]));
    const symbols = [...expected.keys()].filter(Boolean);
    try {
        for (let offset = 0; offset < symbols.length; offset += 30) {
            if (epoch !== quoteEpoch || !canFetchQuotes())
                return;
            const batch = symbols.slice(offset, offset + 30);
            try {
                const body = await fetchText(quoteEndpoint + batch.join(","), false);
                for (const [, symbol, data] of body.matchAll(/v_([a-zA-Z0-9.-]+)="([^"]*)"/g)) {
                    const row = expected.get(symbol);
                    if (!row || !batch.includes(symbol))
                        continue;
                    const quote = parseQuote(row, data.split("~"));
                    if (quote)
                        results.set(row.id, quote);
                }
            }
            catch (e) {
                errors.push(e instanceof Error ? e.message : String(e));
                if (pause["qt.gtimg.cn"] > Date.now())
                    break;
            }
        }
        if (epoch !== quoteEpoch || !canFetchQuotes())
            return;
        const missing = [];
        let older = 0;
        const next = state.stocks.map((row) => {
            const quote = results.get(row.id);
            if (!quote) {
                missing.push(row.code);
                return row;
            }
            if (row.quoted_at && row.quoted_at > quote.quoted_at) {
                older++;
                return row;
            }
            if (row.quoted_at === quote.quoted_at && row.quote_source === "CSV")
                return row;
            return { ...row, ...quote };
        });
        if (new Blob([JSON.stringify(next)]).size > 700000) {
            quoteMessage = "报价超出本地容量，保留原数据";
            return;
        }
        state.stocks = next;
        if (results.size)
            state.lastQuoteAt = Date.now();
        quoteMessage = [
            missing.length
                ? missing.length +
                    " 条未更新（" +
                    missing.slice(0, 4).join("、") +
                    "），保留原数据"
                : "",
            older ? "保留 " + older + " 条较新报价" : "",
            errors[0]?.slice(0, 100),
        ]
            .filter(Boolean)
            .join(" · ");
        if (results.size)
            save();
    }
    finally {
        if (epoch === quoteEpoch) {
            quoteBusy = false;
            if (canFetchQuotes())
                render();
        }
    }
}
const pending = new Map();
let seq = 0;
kettu.onMessage((m) => {
    pending.get(m.id)?.(m);
    pending.delete(m.id);
});
function call(op, key, value) {
    return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => {
            pending.delete(id);
            reject(Error("请求超时"));
        }, 45000);
        pending.set(id, (m) => {
            clearTimeout(timer);
            m.error ? reject(Error(m.error)) : resolve(m.result);
        });
        kettu.postMessage({ id, op, key, value });
    });
}
const keys = Object.keys(sources), views = ["数据库", "Excel", "终端"];
const root = document.querySelector("main");
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const option = (list, current) => list
    .map((x) => "<option " +
    (current === x ? "selected" : "") +
    ">" +
    esc(x) +
    "</option>")
    .join("");
const btn = (id, label) => '<button id="' + id + '">' + esc(label) + "</button>";
const click = (id, f) => {
    if ($(id))
        $(id).onclick = f;
};
const change = (id, f) => {
    if ($(id))
        $(id).onchange = () => f($(id).value);
};
const sample = "SELECT id, source, title, published_at FROM feed_records WHERE source = 'HN' ORDER BY published_at DESC LIMIT 100";
let state = {
    mode: 0,
    tab: 0,
    filters: {},
    stocks: [],
    read: [],
    stars: [],
    progress: "需求整理\t进行中\t60%\n数据校验\t待处理\t0%",
    scroll: {},
    auto: true,
    onlineQuotes: false,
};
let cache = {}, incoming = {}, errors = {}, due = {}, pause = {};
let detail = false, hidden = false, notice = "", historyDay = "", paused = false, removed;
const loading = new Set();
const day = () => historyDay || today();
const keyOf = (k) => (k === "AITNT" ? k + day() : k);
const filter = () => (state.filters[state.tab] ??= {
    search: "",
    source: "全部来源",
    status: "全部状态",
    col: 0,
});
const watch = () => state.tab === 8;
const active = () => keys.filter((k) => !state.tab || sources[k][0] === state.tab);
function fail(e) {
    notice = String(e);
    render();
}
let saveTimer = 0;
function save() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => call("save", "state", state).catch((e) => {
        notice = String(e);
        if (!hidden)
            $("notice").textContent = notice;
    }), 100);
}
async function fetchText(url, article) {
    const host = new URL(url).hostname;
    if (pause[host] > Date.now())
        throw Error("限流至 " + stamp(pause[host]));
    const { status, retry, parts, type } = await call(article ? "article" : "get", url);
    if (status === 429) {
        pause[host] =
            Date.now() +
                (Number(retry) * 1000 || Date.parse(retry) - Date.now() || 60000);
        throw Error("限流至 " + stamp(pause[host]));
    }
    if (article && (status === 401 || status === 403))
        throw Error("来源拒绝匿名访问（HTTP " + status + "），请用浏览器查看");
    if (status !== 200)
        throw Error("HTTP " + status);
    const bytes = Uint8Array.from(parts.map((p) => atob(p)).join(""), (c) => c.charCodeAt(0));
    let data = bytes;
    if (bytes[0] === 31 && bytes[1] === 139) {
        const reader = new Blob([bytes])
            .stream()
            .pipeThrough(new DecompressionStream("gzip"))
            .getReader();
        const chunks = [];
        let length = 0;
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            length += value.byteLength;
            if (length > 5_000_000) {
                await reader.cancel();
                throw Error("页面过大，请用浏览器查看");
            }
            chunks.push(value);
        }
        data = new Uint8Array(await new Blob(chunks).arrayBuffer());
    }
    const encoding = /charset\s*=\s*["']?(gb2312|gbk|gb18030|big5)/i.exec(type + " " + new TextDecoder().decode(data.subarray(0, 2048)))?.[1];
    const text = new TextDecoder(encoding).decode(data);
    return article && /^text\/plain\b/i.test(type)
        ? "<article><pre>" + esc(text) + "</pre></article>"
        : text;
}
const interval = (k) => sources[k][1] * 60000;
function persistCache(k) {
    if (keys.includes(k) || k === "AITNT" + today())
        call("save", k.startsWith("AITNT") ? "AITNT" : k, cache[k]).catch(fail);
}
const partial = {};
const hnIssues = {};
function hnStatus(key) {
    const issue = hnIssues[key], saved = cache[key];
    const report = issue?.report ?? saved?.report;
    const removed = report?.removed.length;
    const removedText = removed
        ? " · 已删除或隐藏 " +
            removed +
            " 条（" +
            report.removed.map((r) => "#" + r.rank).join("、") +
            "）"
        : "";
    if (!issue)
        return removed ? "<div>" + key + removedText + "</div>" : "";
    const failed = issue.report?.failed;
    const reason = failed?.length
        ? failed
            .map((r) => "#" + r.rank + " ID " + r.id + " " + r.reason)
            .join("\n")
        : issue.reason;
    const missing = failed?.length
        ? "缺 " +
            failed.length +
            " / " +
            issue.report.ids.length +
            " 条（" +
            failed
                .slice(0, 5)
                .map((r) => "#" + r.rank)
                .join("、") +
            (failed.length > 5 ? "…" : "") +
            "）"
        : "榜单请求失败";
    const shown = saved
        ? "显示完整缓存 " + stamp(saved.time)
        : partial[key]
            ? "仅显示部分结果，未缓存"
            : "暂无完整缓存";
    return ('<div class="failure" title="' +
        esc(reason) +
        '"><button data-retry="' +
        key +
        '" ' +
        (loading.has(key) ? "disabled" : "") +
        ">" +
        (loading.has(key) ? "重试中…" : "重试 " + key) +
        "</button> " +
        key +
        " · " +
        stamp(issue.time) +
        " 失败 · " +
        missing +
        removedText +
        " · " +
        shown +
        " <span>" +
        esc(issue.reason.slice(0, 100)) +
        "</span></div>");
}
let hnQueue = Promise.resolve();
async function refresh(k, force) {
    const id = keyOf(k), date = day();
    if (loading.has(id) ||
        (!force && (due[id] || cache[id]?.time + interval(k)) > Date.now()))
        return;
    loading.add(id);
    try {
        const run = () => collect(k, date, (url) => fetchText(url, false));
        const task = sources[k][0] === 2 ? hnQueue.then(run) : run();
        if (sources[k][0] === 2)
            hnQueue = task.then(() => { }, () => { });
        const { rows, report } = await task, time = Date.now(), old = cache[id];
        if (report?.failed.length) {
            const reason = report.failed[0].reason;
            hnIssues[id] = { time, report, reason };
            errors[id] = reason;
            if (!old && rows.length)
                partial[id] = { time, rows };
            return;
        }
        delete hnIssues[id];
        delete partial[id];
        const fresh = old
            ? rows.filter((r) => !old.rows.some((o) => o.id === r.id)).length
            : 0;
        const snapshot = { rows, time, date, fresh, report };
        if (fresh)
            incoming[id] = snapshot;
        else {
            cache[id] = snapshot;
            delete incoming[id];
            persistCache(id);
        }
        delete errors[id];
    }
    catch (e) {
        errors[id] = String(e);
        if (sources[k][0] === 2)
            hnIssues[id] = { time: Date.now(), reason: String(e) };
    }
    finally {
        loading.delete(id);
        due[id] = Date.now() + interval(k);
        render();
    }
}
function tick(force) {
    if (hidden || document.hidden)
        return;
    if (watch())
        void refreshQuotes(force);
    for (const k of Object.keys(cache))
        if (Date.now() - cache[k].time >= 86400000) {
            delete cache[k];
            delete due[k];
        }
    for (const store of [partial, incoming])
        for (const k of Object.keys(store))
            if (Date.now() - store[k].time >= 86400000)
                delete store[k];
    for (const k of active())
        if (!historyDay || k !== "AITNT" || force || !due[keyOf(k)])
            void refresh(k, force);
    render();
}
function records() {
    const map = new Map();
    for (const k of active()) {
        const snap = cache[keyOf(k)] ?? partial[keyOf(k)];
        if (!snap)
            continue;
        for (const r of snap.rows) {
            const uid = r.source + ":" + r.id;
            const key = state.tab === 2 ? k + uid : state.tab ? uid : r.url;
            const origin = r.source + " · " + r.platform + (r.rank ? " #" + r.rank : "");
            if (map.has(key)) {
                map.get(key).origins.push(origin);
                continue;
            }
            map.set(key, {
                ...r,
                uid: state.tab === 2 ? key : uid,
                identity: uid,
                origins: [origin],
                board: k,
                snapshot: stamp(snap.time),
                status: state.stars.includes(uid)
                    ? "★ 收藏"
                    : state.read.includes(uid)
                        ? "已读"
                        : "未读",
            });
        }
    }
    const list = [...map.values()];
    if ([0, 5, 7].includes(state.tab))
        list.sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
    return list;
}
function rememberScroll() {
    const grid = $("grid");
    if (grid)
        state.scroll[grid.dataset.key] = [grid.scrollLeft, grid.scrollTop];
}
function star(uid) {
    state.stars = state.stars.includes(uid)
        ? state.stars.filter((x) => x !== uid)
        : [...state.stars, uid];
    save();
    render();
}
function openLink(url) {
    if (clean(url))
        call("open", clean(url)).catch(fail);
}
function jump(tab) {
    stopQuotes();
    state.tab = tab;
    detail = false;
    stockEditing = false;
    stockChoice = -1;
    notice = "";
    paused = false;
    if (tab !== 1)
        historyDay = "";
    save();
    tick(false);
}
let lastClick = { uid: "", time: 0 };
function render() {
    rememberScroll();
    const previousUrl = $("reader")?.dataset.url;
    const previousTop = root.querySelector("aside")?.scrollTop;
    if (hidden) {
        if (!$("progress")) {
            root.className = "business";
            root.innerHTML =
                '<header>项目进度表</header><div class="line">工作项　　　　　　　　状态　　　　　　完成比例</div><textarea id="progress" spellcheck="false"></textarea>';
            $("progress").value = state.progress;
            $("progress").oninput = () => {
                state.progress = $("progress").value;
                save();
            };
        }
        return;
    }
    const focus = document.activeElement, focusId = focus?.id, pos = focus?.selectionStart;
    const f = filter(), tab = state.tab, db = state.mode === 0, excel = state.mode === 1, term = state.mode === 2, stocks = watch();
    const table = stocks ? "watchlist" : "feed_records";
    const labels = stocks
        ? stocksFields
        : {
            ...newsFields,
            ...(tab === 4 || tab === 0 ? { message_at: "频道时间" } : {}),
        };
    const fields = Object.keys(labels), allowed = [
        ...fields,
        "id",
        ...(stocks ? [] : ["platform", "url", "message_at"]),
    ];
    const sql = db && f.sql ? query(f.sql, table, allowed) : null;
    let cols = sql?.cols.length ? sql.cols : fields;
    if (term)
        cols = stocks
            ? ["code", "name", "price", "percent", "quoted_at"]
            : ["published_at", "source", "title"];
    let rows = stocks
        ? state.stocks.map((r) => ({ ...r, uid: r.id }))
        : records();
    const search = f.search.toLowerCase();
    rows = rows.filter((r) => (!search ||
        [r.title, r.name, r.code, r.group, r.source, r.platform]
            .join(" ")
            .toLowerCase()
            .includes(search)) &&
        (f.source.startsWith("全部") ||
            f.source === (stocks ? r.market : r.board)) &&
        (stocks
            ? f.status === "全部状态" ||
                (f.status === "上涨" ? r.change > 0 : r.change < 0)
            : f.status === "全部状态" ||
                (f.status === "收藏"
                    ? state.stars.includes(r.identity)
                    : state.read.includes(r.identity) === (f.status === "已读") ||
                        (f.status === "未读" && detail && f.uid === r.uid))) &&
        (!sql?.where || String(r[sql.where]) === sql.equals));
    const order = sql?.order || f.order, dir = sql?.order ? sql.dir : f.dir;
    if (order) {
        const group = ["price", "amount", "high", "low", "change"].includes(order)
            ? "currency"
            : ["heat", "rank"].includes(order)
                ? "board"
                : "";
        rows.sort((a, b) => (group ? String(a[group]).localeCompare(b[group]) : 0) ||
            (a[order] == null
                ? Number(b[order] != null)
                : b[order] == null
                    ? -1
                    : dir *
                        (typeof a[order] === "number"
                            ? a[order] - b[order]
                            : String(a[order]).localeCompare(b[order]))));
    }
    else if (stocks)
        rows.sort((a, b) => a.group.localeCompare(b.group));
    if (sql)
        rows = rows.slice(0, sql.limit);
    let index = rows.findIndex((r) => r.uid === f.uid);
    if (index < 0 && rows.length && !f.uid) {
        index = 0;
        f.uid = rows[0].uid;
    }
    const selected = rows[index], col = Math.min(f.col, cols.length - 1);
    const status = active().map(keyOf);
    const fresh = status.reduce((n, id) => n + (incoming[id]?.fresh || 0), 0);
    const times = status.map((id) => cache[id]?.time).filter(Boolean);
    const tabs = sheets
        .map((s, i) => '<button data-tab="' +
        i +
        '" class="' +
        (i === tab ? "on" : "") +
        '">' +
        (db
            ? [
                "feed_records",
                "ai_daily",
                "hn_stories",
                "tech_news",
                "linux_channel",
                "finance",
                "headlines",
                "x_selected",
                "watchlist",
            ][i] + " · "
            : "") +
        s +
        "</button>")
        .join("");
    const info = selected && detail;
    const value = (r, k) => k === "source" && r.source === "HN"
        ? "HN · " + r.platform
        : k === "published_at" && term
            ? r.published_at || r.message_at
            : r[k];
    function fieldText(r, k) {
        const v = value(r, k);
        if (k === "volume" && v != null && r.quote_source === "腾讯行情")
            return v + (r.market === "A" ? " 手" : " 股");
        return String(v ?? "—");
    }
    function cell(r, k) {
        const s = fieldText(r, k), i = s.toLowerCase().indexOf(search);
        return term && search && i >= 0
            ? esc(s.slice(0, i)) +
                "<mark>" +
                esc(s.slice(i, i + search.length)) +
                "</mark>" +
                esc(s.slice(i + search.length))
            : esc(s);
    }
    const letter = (n) => String.fromCharCode(65 + n);
    root.className =
        ["database", "sheet", "terminal"][state.mode] +
            (stocks && !term && !sql?.cols.length ? " stocks" : "");
    root.innerHTML =
        '<header><select id="mode">' +
            option(views, views[state.mode]) +
            "</select>" +
            (db ? "<strong>local / " + table + "</strong>" : "") +
            '<input id="search" placeholder="' +
            (stocks ? "名称或代码 · 回车添加" : "搜索") +
            '" value="' +
            esc(f.search) +
            '"><select id="source">' +
            option(stocks ? ["全部市场", "A", "HK", "US"] : ["全部来源", ...active()], f.source) +
            '</select><select id="status">' +
            option(stocks
                ? ["全部状态", "上涨", "下跌"]
                : ["全部状态", "未读", "已读", "收藏"], f.status) +
            "</select>" +
            btn("reset", stocks ? "手动顺序" : "默认排序") +
            (stocks
                ? '<label title="开启后将自选股的市场和代码发给腾讯行情"><input id="onlineQuotes" type="checkbox" ' +
                    (state.onlineQuotes ? "checked" : "") +
                    '>腾讯行情</label><button id="quoteRefresh" ' +
                    (state.onlineQuotes && state.stocks.length && !quoteBusy
                        ? ""
                        : "disabled") +
                    ">刷新行情</button>"
                : btn("refresh", "刷新")) +
            (term
                ? btn("auto", state.auto ? "自动滚动 ✓" : "自动滚动") +
                    btn("latest", paused ? "已暂停 · 回到最新" : "回到最新")
                : "") +
            '<label><input id="blur" type="checkbox" ' +
            (state.blur ? "checked" : "") +
            ">失焦收起</label>" +
            btn("hide", "进度表 ⌃⇧B") +
            "</header>" +
            "<section>" +
            (db ? "<nav><b>▾ 本地数据表</b>" + tabs + "</nav>" : "") +
            "<article>" +
            (db
                ? '<div class="line"><input id="sql" value="' +
                    esc(f.draft ?? (stocks ? "SELECT * FROM watchlist" : sample)) +
                    '" title="' +
                    allowed.join(", ") +
                    '">' +
                    btn("run", "运行 ▶") +
                    btn("clear", "清除") +
                    "</div>"
                : "") +
            (excel
                ? '<div class="line"><b>' +
                    (selected ? letter(col) + (index + 1) : "—") +
                    '</b>　ƒx　<input readonly value="' +
                    esc(selected?.title || selected?.name || selected?.code || "") +
                    '"></div>'
                : "") +
            (tab === 1
                ? '<div class="line">' +
                    btn("prev", "‹") +
                    day() +
                    btn("next", "›") +
                    btn("today", "今天") +
                    "</div>"
                : "") +
            (tab === 4
                ? '<div class="line">频道更新 · 仅预览窗口 ' +
                    btn("linux", "原站热门") +
                    "</div>"
                : tab === 5
                    ? btn("cls", "财联社快讯 ↗")
                    : tab === 7
                        ? '<div class="line">AIHOT 收录的 X 动态</div>'
                        : "") +
            (stocks
                ? '<form autocomplete="off"><select id="market" aria-label="添加市场"><option value="">自动识别</option>' +
                    option(["A", "HK", "US"], f.market) +
                    "</select>" +
                    ["code", "name", "group"]
                        .map((k) => '<input id="' +
                        k +
                        '" placeholder="' +
                        (k === "name" ? "名称或拼音首字母" : labels[k]) +
                        '" value="' +
                        esc(f[k] || "") +
                        '">')
                        .join("") +
                    btn("add", "添加") +
                    btn("remove", "移除") +
                    btn("undo", "撤销") +
                    btn("grouping", "移入分组") +
                    '<label>导入 CSV<input id="csv" type="file" accept=".csv"></label></form><div id="stockMatches" aria-label="股票候选"></div>'
                : "") +
            '<div id="hn-status">' +
            active()
                .filter((k) => sources[k][0] === 2)
                .map(hnStatus)
                .join("") +
            "</div>" +
            '<div id="notice" role="status" class="' +
            (stocks && /^已(添加|在自选|恢复|移除)/.test(notice)
                ? "stock-result"
                : "") +
            '">' +
            esc(notice) +
            '</div><div class="results"><div id="grid" tabindex="0" data-key="' +
            state.mode +
            "-" +
            tab +
            '"><table><thead><tr><th>#</th>' +
            cols
                .map((k, i) => '<th data-sort="' +
                k +
                '">' +
                (excel ? letter(i) + "　" : "") +
                esc(labels[k] || k) +
                (order === k ? (dir === 1 ? " ↑" : " ↓") : " ▾") +
                "</th>")
                .join("") +
            "</tr></thead><tbody>" +
            rows
                .map((r, n) => '<tr data-row="' +
                n +
                '" draggable="' +
                !!(stocks && !order) +
                '" class="' +
                (n === index ? "selected " : "") +
                (r.status === "已读" ? "read" : "") +
                '"><td>' +
                (n + 1) +
                "</td>" +
                cols
                    .map((k, i) => '<td class="' +
                    (n === index && i === col ? "current " : "") +
                    k +
                    '">' +
                    cell(r, k) +
                    "</td>")
                    .join("") +
                "</tr>")
                .join("") +
            "</tbody></table>" +
            (!rows.length
                ? "<p>" +
                    (status.some((k) => loading.has(k))
                        ? "正在读取…"
                        : stocks
                            ? "输入名称或代码，按回车添加或选择候选股票。勾选「腾讯行情」获取报价，也可导入 CSV。表头示例　市场,代码,名称,币种,价格,前收,报价时间,成交额,成交量"
                            : "暂无匹配记录") +
                    "</p>"
                : "") +
            "</div>" +
            (info
                ? (stocks
                    ? "<aside>"
                    : '<aside class="reading' + (readingWide ? " wide" : "") + '">') +
                    (stocks
                        ? btn("close", "收起 ×") +
                            fields
                                .map((k) => "<p>" +
                                labels[k] +
                                "　" +
                                esc(fieldText(selected, k)) +
                                "</p>")
                                .join("")
                        : '<div class="reading-tools">' +
                            btn("close", "收起 ×") +
                            btn("expandArticle", readingWide ? "还原" : "放大") +
                            btn("open", isTopic(selected) ? "查看话题 ↗" : "浏览器打开 ↗") +
                            btn("star", state.stars.includes(selected.identity) ? "取消收藏" : "☆ 收藏") +
                            (selected.discussion && selected.url !== selected.discussion
                                ? btn("discuss", "讨论 ↗")
                                : "") +
                            "</div>" +
                            "<h4>" +
                            esc(selected.title) +
                            "</h4>" +
                            esc(selected.origins.join(" / ")) +
                            '<div id="reader" aria-live="polite" data-url="' +
                            esc(selected.url) +
                            '">' +
                            readingMarkup(selected) +
                            '</div><p class="source-url">' +
                            esc(selected.url) +
                            "</p>采集 " +
                            esc(selected.snapshot) +
                            (selected.snapshot_at
                                ? " · 榜单更新 " + esc(selected.snapshot_at)
                                : "")) +
                    "</aside>"
                : "") +
            "</div></article></section>" +
            (!db ? "<footer>" + tabs + "</footer>" : "") +
            "<footer>" +
            rows.length +
            " 行　" +
            (stocks
                ? '<span id="quoteStatus" role="status">' + esc(quoteStatus()) + "</span>"
                : "最近成功 " +
                    (times.length ? stamp(Math.max(...times)) : "—") +
                    " " +
                    btn("merge", "新增 " + fresh) +
                    (status.some((k) => loading.has(k)) ? " 读取中…" : "") +
                    active()
                        .map((k) => {
                        const id = keyOf(k), t = cache[id]?.time;
                        return ('<button data-link="' +
                            k +
                            '" title="' +
                            esc((t ? stamp(t) : "") + " " + (errors[id] || "")) +
                            '">' +
                            k +
                            (t && Date.now() - t > interval(k) ? " 已过期" : "") +
                            (hnIssues[id]
                                ? " 失败 ↗"
                                : errors[id]
                                    ? " " + esc(errors[id]) + " ↗"
                                    : "") +
                            "</button>");
                    })
                        .join("")) +
            "</footer>";
    const grid = $("grid"), [x, y] = state.scroll[grid.dataset.key] || [0, 0];
    grid.scrollTo(x, term && state.auto && !paused ? 0 : y);
    if (previousUrl && previousUrl === $("reader")?.dataset.url && previousTop)
        root.querySelector("aside").scrollTop = previousTop;
    grid.onscroll = () => {
        if (term && grid.scrollTop > 1 && !paused) {
            paused = true;
            $("latest").textContent = "已暂停 · 回到最新";
        }
        rememberScroll();
        save();
    };
    if (focusId && $(focusId)) {
        const el = $(focusId);
        el.focus({ preventScroll: true });
        if (pos != null && el.type === "text")
            el.setSelectionRange(pos, pos);
    }
    function update() {
        save();
        render();
    }
    function reset() {
        delete f.sql;
        delete f.order;
        notice = "";
        update();
    }
    function select(n, c, expand) {
        const r = rows[n];
        if (!r)
            return;
        f.uid = r.uid;
        f.col = Math.max(0, Math.min(c, cols.length - 1));
        detail = expand;
        if (expand && !stocks && !state.read.includes(r.identity))
            state.read = [...state.read.slice(-4999), r.identity];
        update();
        if (expand && !stocks)
            void readArticle(r);
        $("grid").focus({ preventScroll: true });
        if (!expand)
            document
                .querySelector(".current")
                ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    root
        .querySelectorAll("[data-tab]")
        .forEach((el) => (el.onclick = () => jump(Number(el.dataset.tab))));
    root.querySelectorAll("[data-link]").forEach((el) => (el.onclick = () => {
        const k = el.dataset.link;
        openLink(sources[k][0] === 2
            ? "https://news.ycombinator.com/"
            : sources[k][2] + (k === "AITNT" ? day() : ""));
    }));
    root.querySelectorAll("[data-sort]").forEach((el) => (el.onclick = () => {
        f.dir = order === el.dataset.sort ? -dir : 1;
        f.order = el.dataset.sort;
        delete f.sql;
        update();
    }));
    root.querySelectorAll("[data-row]").forEach((el, n) => {
        el.onclick = (e) => {
            if (!stocks &&
                detail &&
                lastClick.uid === rows[n].uid &&
                Date.now() - lastClick.time < 450) {
                lastClick.time = 0;
                openLink(rows[n].url);
                return;
            }
            lastClick = { uid: rows[n].uid, time: Date.now() };
            const c = e.target.closest("td").cellIndex - 1;
            select(n, c, true);
        };
        el.ondragstart = (e) => e.dataTransfer?.setData("text/plain", rows[n].uid);
        el.ondragover = (e) => e.preventDefault();
        el.ondrop = (e) => {
            e.preventDefault();
            if (!stocks || order)
                return;
            const list = state.stocks, i = list.findIndex((r) => r.id === e.dataTransfer?.getData("text/plain")), j = list.findIndex((r) => r.id === rows[n].uid);
            if (i >= 0 && list[i].group === list[j].group) {
                list.splice(j, 0, ...list.splice(i, 1));
                update();
            }
        };
    });
    change("mode", (s) => {
        state.mode = views.indexOf(s);
        update();
    });
    change("blur", () => {
        state.blur = $("blur").checked;
        save();
    });
    for (const id of ["source", "status"])
        change(id, (s) => {
            f[id] = s;
            update();
        });
    $("search").oninput = (e) => {
        if (e.isComposing)
            return;
        f.search = $("search").value;
        if (stocks) {
            f.code = f.name = "";
            notice = "";
            stockEditing = true;
            stockChoice = -1;
        }
        update();
    };
    click("reset", reset);
    click("clear", reset);
    if (db)
        $("sql").oninput = () => (f.draft = $("sql").value);
    click("run", () => {
        try {
            query($("sql").value, table, allowed);
            f.sql = f.draft = $("sql").value;
            notice = "";
            update();
        }
        catch (e) {
            fail(e);
        }
    });
    root.querySelectorAll("[data-retry]").forEach((el) => (el.onclick = () => {
        void refresh(el.dataset.retry, true);
        render();
    }));
    click("refresh", () => tick(true));
    click("merge", () => {
        for (const id of status)
            if (incoming[id]) {
                cache[id] = incoming[id];
                delete incoming[id];
                persistCache(id);
            }
        render();
        document.querySelector(".current")?.scrollIntoView({ block: "nearest" });
    });
    click("hide", toggle);
    click("latest", () => {
        paused = false;
        grid.scrollTop = 0;
        render();
    });
    click("auto", () => {
        state.auto = !state.auto;
        paused = false;
        update();
    });
    click("linux", () => openLink("https://linux.do/top"));
    click("cls", () => openLink("https://www.cls.cn/telegraph"));
    for (const [i, id] of ["prev", "today", "next"].entries())
        click(id, () => {
            const d = stamp(Date.parse(day()) + (i - 1) * 86400000).slice(0, 10);
            historyDay = i === 1 || d >= today() ? "" : d;
            detail = false;
            tick(false);
        });
    click("star", () => star(selected.identity));
    click("close", () => {
        detail = false;
        render();
    });
    click("open", () => openLink(selected.url));
    click("retryArticle", () => void readArticle(selected));
    click("expandArticle", () => {
        readingWide = !readingWide;
        render();
    });
    click("discuss", () => openLink(selected.discussion));
    if (stocks) {
        loadDirectories();
        change("onlineQuotes", () => {
            state.onlineQuotes = $("onlineQuotes").checked;
            updateWatchlist();
        });
        click("quoteRefresh", () => void refreshQuotes(true));
        function updateWatchlist() {
            stopQuotes();
            update();
            void refreshQuotes(true);
        }
        root.querySelector("form").onsubmit = (e) => e.preventDefault();
        for (const k of ["market", "code", "name", "group"])
            $(k).oninput = (e) => {
                f[k] = $(k).value;
                if (k === "group" || e.isComposing)
                    return;
                notice = $("notice").textContent = "";
                stockChoice = -1;
                stockEditing = true;
                showStockMatches();
            };
        showStockMatches();
        function addStock(choice) {
            try {
                stockEditing = true;
                const q = resolveStock(choice);
                const existing = state.stocks.find((r) => r.id === q.id);
                if (!existing)
                    state.stocks.push(q);
                else if (!existing.name && q.name)
                    existing.name = q.name;
                f.uid = q.id;
                f.code = f.name = f.search = "";
                f.source = "全部市场";
                f.status = "全部状态";
                f.col = 0;
                if (f.sql && f.draft === f.sql)
                    delete f.draft;
                delete f.sql;
                detail = false;
                stockEditing = false;
                stockChoice = -1;
                notice =
                    (existing ? "已在自选股中 · " : "已添加 · ") +
                        q.market +
                        " " +
                        q.code +
                        " " +
                        (existing?.name || q.name);
                updateWatchlist();
                $("grid").scrollLeft = 0;
                document
                    .querySelector("tr.selected")
                    ?.scrollIntoView({ block: "nearest" });
            }
            catch (e) {
                fail(e instanceof Error ? e.message : e);
            }
        }
        function chosenStock() {
            const entry = $("stockMatches").querySelector("button.on");
            return entry
                ? names.get(entry.dataset.market + ":" + entry.dataset.code)
                : undefined;
        }
        click("add", () => addStock(chosenStock()));
        $("stockMatches").onclick = (e) => {
            const target = e.target.closest("button");
            if (!target)
                return;
            if (target.id === "retrySymbols") {
                directoryTime = 0;
                loadDirectories();
                showStockMatches();
                return;
            }
            addStock(names.get(target.dataset.market + ":" + target.dataset.code));
        };
        for (const id of ["code", "name", "search", "group"]) {
            $(id).onkeydown = (e) => {
                if (e.isComposing || e.keyCode === 229)
                    return;
                if (e.key === "Enter") {
                    e.preventDefault();
                    addStock(chosenStock());
                }
                else if (e.key === "Escape") {
                    stockEditing = false;
                    stockChoice = -1;
                    showStockMatches();
                }
                else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    const n = $("stockMatches").querySelectorAll("button[data-code]").length;
                    if (!n)
                        return;
                    e.preventDefault();
                    if (stockChoice < 0 && e.key === "ArrowUp")
                        stockChoice = 0;
                    stockChoice =
                        (stockChoice + (e.key === "ArrowDown" ? 1 : -1) + n) % n;
                    showStockMatches();
                    $("stockMatches")
                        .querySelector(".on")
                        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
                }
            };
        }
        click("remove", () => {
            if (selected) {
                const i = state.stocks.findIndex((r) => r.id === selected.id);
                removed = { i, row: state.stocks.splice(i, 1)[0] };
                delete f.uid;
                notice = "已移除 · " + selected.code;
                updateWatchlist();
            }
        });
        click("undo", () => {
            if (removed && !state.stocks.some((r) => r.id === removed.row.id)) {
                state.stocks.splice(removed.i, 0, removed.row);
                f.uid = removed.row.id;
                notice = "已恢复 · " + removed.row.code;
                removed = undefined;
                updateWatchlist();
            }
        });
        click("grouping", () => {
            const r = state.stocks.find((r) => r.id === selected?.id);
            if (r) {
                r.group = $("group").value || "默认";
                update();
            }
        });
        $("csv").onchange = async () => {
            try {
                const file = $("csv").files?.[0];
                if (!file)
                    return;
                const next = importCSV(await file.text(), state.stocks);
                if (new Blob([JSON.stringify(next)]).size > 700000)
                    throw Error("文件超过本地存储限制");
                state.stocks = next;
                state.imported = stamp(Date.now());
                notice = "已导入，保留较新报价";
                updateWatchlist();
            }
            catch (e) {
                fail(e);
            }
        };
    }
    document.onkeydown = (e) => {
        if (e.ctrlKey && e.shiftKey && e.code === "KeyB") {
            e.preventDefault();
            toggle();
            return;
        }
        if (hidden)
            return;
        if (e.key === "Escape") {
            detail = false;
            render();
            return;
        }
        if (e.target?.matches?.("input,select,textarea,button")) {
            if (e.key === "Enter" && e.target === $("sql"))
                $("run").click();
            return;
        }
        if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            select(Math.max(0, index + Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")), col + Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"), false);
        }
        if (!selected)
            return;
        if (e.key === "Enter") {
            if (e.ctrlKey && !stocks)
                openLink(selected.url);
            else
                select(index, col, true);
        }
        if (!stocks && e.key.toLowerCase() === "f" && !e.ctrlKey)
            star(selected.identity);
    };
}
function toggle() {
    hidden = !hidden;
    stopQuotes();
    render();
    if (!hidden)
        void refreshQuotes(true);
}
window.addEventListener("blur", () => {
    if (state.blur && detail) {
        detail = false;
        render();
    }
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
        stopQuotes();
        save();
    }
    else
        tick(false);
});
async function init() {
    Object.assign(state, await call("load", "state"));
    await Promise.all(keys.map(async (k) => {
        const data = await call("load", k);
        if (data &&
            (sources[k][0] !== 2 || completeHn(data)) &&
            Date.now() - data.time < 86400000 &&
            (k !== "AITNT" || data.date === today()))
            cache[keyOf(k)] = data;
    }));
    render();
    tick(false);
    setInterval(() => tick(false), 30000);
}
init().catch((e) => {
    root.textContent = String(e);
});
