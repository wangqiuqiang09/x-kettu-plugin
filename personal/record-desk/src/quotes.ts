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
function exchangeTime(market: string, now: number) {
  return market === "US" ? USclock.format(now) : stamp(now);
}
function tradingHours(market: string, now: number) {
  const local = exchangeTime(market, now);
  const weekday = new Date(local.slice(0, 10)).getUTCDay();
  if (!weekday || weekday === 6) return false;
  const minutes =
    Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));
  if (market === "US") return minutes >= 570 && minutes <= 965;
  const hk = market === "HK";
  return (
    (minutes >= 555 && minutes <= (hk ? 720 : 690)) ||
    (minutes >= 780 && minutes <= (hk ? 975 : 930))
  );
}
function quoteSymbol(row: Row) {
  const code = row.code;
  if (row.market === "HK" && /^\d{5}$/.test(code)) return "hk" + code;
  if (row.market === "US" && /^[A-Z][A-Z.-]{0,11}$/.test(code))
    return "us" + code;
  if (row.market !== "A" || !/^\d{6}$/.test(code)) return "";
  if (/^(4|8|92)/.test(code)) return "bj" + code;
  if (/^[56]/.test(code)) return "sh" + code;
  return /^[0123]/.test(code) ? "sz" + code : "";
}
function quoteTime(raw: string) {
  const parts = /^(\d{4})[-/]?(\d\d)[-/]?(\d\d) ?(\d\d):?(\d\d):?(\d\d)$/.exec(
    raw,
  );
  if (!parts) return "";
  const [, y, m, d, h, i, s] = parts;
  const time = y + "-" + m + "-" + d + "T" + h + ":" + i + ":" + s;
  const stampValue = Date.parse(time + "Z");
  return Number.isFinite(stampValue) &&
    new Date(stampValue).toISOString().startsWith(time)
    ? time.replace("T", " ")
    : "";
}
function quoteNumber(input: string | undefined) {
  if (!input || !/^-?\d+(\.\d+)?$/.test(input)) return undefined;
  const value = Number(input);
  return Number.isFinite(value) ? value : undefined;
}
function parseQuote(row: Row, fields: string[]): Row | undefined {
  const us = row.market === "US",
    mainland = row.market === "A";
  if (fields.length < 38 || fields[40] === "D" || fields[40] === "S") return;
  const code = fields[2];
  if (
    code !== row.code &&
    !(
      us &&
      code.startsWith(row.code + ".") &&
      /^[A-Z]{1,3}$/.test(code.slice(row.code.length + 1))
    )
  )
    return;
  const currency = fields[us ? 35 : mainland ? 82 : 75];
  if (currency && currency !== row.currency) return;
  const quoted_at = quoteTime(fields[30]),
    price = quoteNumber(fields[3]),
    prev = quoteNumber(fields[4]);
  if (
    !quoted_at ||
    quoted_at.slice(0, 10) >
      exchangeTime(row.market, Date.now()).slice(0, 10) ||
    !price ||
    price < 0 ||
    !prev ||
    prev < 0
  )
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
let quoteEpoch = 0,
  quoteBusy = false,
  lastAttempt = 0;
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
  if (!state.onlineQuotes) return "在线行情关闭 · " + csv;
  const now = Date.now();
  const markets = new Set<string>(state.stocks.map((r: Row) => r.market));
  const old = state.stocks.filter(
    (r: Row) =>
      r.quoted_at &&
      r.quoted_at.slice(0, 10) < exchangeTime(r.market, now).slice(0, 10),
  ).length;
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
async function refreshQuotes(force: boolean) {
  if (!canFetchQuotes() || !state.stocks.length || quoteBusy) return;
  const now = Date.now();
  if (
    !force &&
    lastAttempt &&
    now - lastAttempt < 600000 &&
    !state.stocks.some((r: Row) => tradingHours(r.market, now))
  )
    return;
  lastAttempt = now;
  const epoch = ++quoteEpoch;
  quoteBusy = true;
  if ($("quoteRefresh")) $("quoteRefresh").disabled = true;
  if ($("quoteStatus")) $("quoteStatus").textContent = quoteStatus();
  const stocks: Row[] = state.stocks.slice();
  const results = new Map<string, Row>();
  const errors: string[] = [];
  const expected = new Map(stocks.map((r) => [quoteSymbol(r), r]));
  const symbols = [...expected.keys()].filter(Boolean);
  try {
    for (let offset = 0; offset < symbols.length; offset += 30) {
      if (epoch !== quoteEpoch || !canFetchQuotes()) return;
      const batch = symbols.slice(offset, offset + 30);
      try {
        const body = await fetchText(quoteEndpoint + batch.join(","), false);
        for (const [, symbol, data] of body.matchAll(
          /v_([a-zA-Z0-9.-]+)="([^"]*)"/g,
        )) {
          const row = expected.get(symbol);
          if (!row || !batch.includes(symbol)) continue;
          const quote = parseQuote(row, data.split("~"));
          if (quote) results.set(row.id, quote);
        }
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
        if (pause["qt.gtimg.cn"] > Date.now()) break;
      }
    }
    if (epoch !== quoteEpoch || !canFetchQuotes()) return;
    const missing: string[] = [];
    let older = 0;
    const next = state.stocks.map((row: Row) => {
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
    if (results.size) state.lastQuoteAt = Date.now();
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
    if (results.size) save();
  } finally {
    if (epoch === quoteEpoch) {
      quoteBusy = false;
      if (canFetchQuotes()) render();
    }
  }
}
