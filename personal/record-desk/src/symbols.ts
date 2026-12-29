type SymbolInfo = {
  market: string;
  code: string;
  name: string;
  terms: string[];
};
type DirectoryEntry = [string, string, string];
const directories = [
  { market: "A", url: "https://www.cninfo.com.cn/new/data/szse_stock.json" },
  { market: "HK", url: "https://www.cninfo.com.cn/new/data/hke_stock.json" },
  ...["NASDAQ", "NYSE", "AMEX"].map((exchange) => ({
    market: "US",
    url:
      "https://raw.githubusercontent.com/irachex/open-stock-data/main/symbols/" +
      exchange +
      ".csv",
  })),
];
const names = new Map<string, SymbolInfo>();
const localNames: DirectoryEntry[] = [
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
function symbolKey(value: string) {
  return value.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
}
function indexSymbol(market: string, [code, name, alias]: DirectoryEntry) {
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
function readDirectory(market: string, text: string) {
  const rows: DirectoryEntry[] = [];
  if (market === "US") {
    for (const line of text.split(/\r?\n/)) {
      const item =
        /^([A-Z][A-Z./-]{0,11}),US,(.+),(?:NASDAQ|NYSE|AMEX),stock$/.exec(line);
      if (!item) continue;
      const name = item[2]
        .replace(/^"|"$/g, "")
        .replace(/""/g, '"')
        .replace(/ (Common Stock|Ordinary Shares)$/i, "");
      rows.push([item[1].replace("/", "."), name, ""]);
    }
  } else {
    const category = market === "A" ? "A股" : "港股";
    for (const item of JSON.parse(text).stockList) {
      if (
        item.category !== category ||
        !item.zwjc ||
        !(market === "A" ? /^\d{6}$/ : /^\d{5}$/).test(item.code)
      )
        continue;
      rows.push([item.code, item.zwjc, item.pinyin || ""]);
    }
  }
  if (!rows.length) throw Error("股票名录为空");
  return rows;
}
const pendingDirectories = new Set<string>();
const failedDirectories = new Set<string>();
let directoryTime = 0;
async function loadDirectory(market: string, url: string) {
  const key = "symbols-" + url.split("/").pop();
  pendingDirectories.add(key);
  try {
    const cached = await call("load", key);
    if (cached?.rows?.length) {
      for (const row of cached.rows) indexSymbol(market, row);
      if (Date.now() - cached.time < 86400000) return;
    }
    const rows = readDirectory(market, await fetchText(url, false));
    for (const row of rows) indexSymbol(market, row);
    await call("save", key, { time: Date.now(), rows });
  } catch {
    failedDirectories.add(key);
  } finally {
    pendingDirectories.delete(key);
    if (!pendingDirectories.size && fillStockNames()) {
      save();
      if (watch() && !hidden) render();
    }
    showStockMatches();
  }
}
function fillStockNames() {
  let changed = false;
  for (const row of state.stocks) {
    const match = names.get(row.id);
    if (row.name || !match) continue;
    row.name = match.name;
    changed = true;
  }
  return changed;
}
function loadDirectories() {
  if (pendingDirectories.size || Date.now() - directoryTime < 86400000) return;
  directoryTime = Date.now();
  failedDirectories.clear();
  for (const { market, url } of directories) void loadDirectory(market, url);
}
function parseTicker(input: string, market: string) {
  const key = symbolKey(input);
  const code = key
    .replace(/^(SH|SZ|BJ|HK)[.:]?(?=\d)|^US[.:]/, "")
    .replace(/\.(SH|SZ|BJ|HK|US)$/, "")
    .replace("/", ".");
  if (/^\d{6}$/.test(code)) return { market: "A", code };
  if (/^\d{1,5}$/.test(code) && market !== "A")
    return { market: "HK", code: code.padStart(5, "0") };
  if (/^[A-Z][A-Z.-]{0,11}$/.test(code)) return { market: "US", code };
}
function findSymbols(input: string, market: string) {
  const key = symbolKey(input);
  const ticker = parseTicker(key, market);
  const matches: { item: SymbolInfo; score: number }[] = [];
  for (const item of names.values()) {
    if (market && item.market !== market) continue;
    const score =
      ticker?.code === item.code && ticker.market === item.market
        ? 0
        : item.terms.includes(key)
          ? 1
          : item.terms.some((t) => t.startsWith(key))
            ? 2
            : item.terms.some((t) => t.includes(key))
              ? 3
              : 4;
    if (score < 4) matches.push({ item, score });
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
  if (!list) return;
  list.replaceChildren();
  const input = stockQuery();
  if (!input || !stockEditing) return;
  const found = findSymbols(input, $("market").value);
  for (const [index, { item }] of found.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.market = item.market;
    button.dataset.code = item.code;
    button.textContent = item.market + "  " + item.code + "  " + item.name;
    button.title = button.textContent;
    if (index === stockChoice) button.className = "on";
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
function resolveStock(choice: SymbolInfo | undefined) {
  const input = stockQuery();
  if (!input) throw Error("请输入股票名称或代码");
  const group = $("group").value.trim();
  if (choice) return stock(choice.market, choice.code, choice.name, group);
  const market = $("market").value;
  const code = $("code").value.trim(),
    name = $("name").value.trim();
  const matches = findSymbols(input, market);
  const first = matches[0];
  const ticker = parseTicker(input, market);
  if (code && name && ticker)
    return stock(market || ticker.market, ticker.code, name, group);
  if (
    first &&
    (first.score === 0 ||
      (first.score === 1 && matches[1]?.score !== 1) ||
      (matches.length === 1 &&
        symbolKey(input).length >= 2 &&
        !pendingDirectories.size))
  ) {
    const { item } = first;
    return stock(item.market, item.code, item.name, group);
  }
  if (matches.length) throw Error("请从候选列表中选择要添加的股票");
  if (ticker && (code || ticker.market !== "US" || market === "US")) {
    if (market && market !== ticker.market)
      throw Error("代码与所选市场不符，请改用自动识别");
    return stock(ticker.market, ticker.code, "", group);
  }
  throw Error(
    pendingDirectories.size
      ? "正在读取股票名录，请稍后再试"
      : "未找到匹配的股票，请检查名称或填写代码",
  );
}
