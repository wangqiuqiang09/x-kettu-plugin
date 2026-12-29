const keys = Object.keys(sources),
  views = ["数据库", "Excel", "终端"];
const root = document.querySelector("main")!;
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const esc = (s: unknown) =>
  String(s ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const option = (list: string[], current: string) =>
  list
    .map(
      (x) =>
        "<option " +
        (current === x ? "selected" : "") +
        ">" +
        esc(x) +
        "</option>",
    )
    .join("");
const btn = (id: string, label: string) =>
  '<button id="' + id + '">' + esc(label) + "</button>";
const click = (id: string, f: () => void) => {
  if ($(id)) $(id).onclick = f;
};
const change = (id: string, f: (s: string) => void) => {
  if ($(id)) $(id).onchange = () => f($(id).value);
};
const sample =
  "SELECT id, source, title, published_at FROM feed_records WHERE source = 'HN' ORDER BY published_at DESC LIMIT 100";
let state: Row = {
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
let cache: Row = {},
  incoming: Row = {},
  errors: Row = {},
  due: Row = {},
  pause: Row = {};
let detail = false,
  hidden = false,
  notice = "",
  historyDay = "",
  paused = false,
  removed: Row | undefined;
const loading = new Set<string>();
const day = () => historyDay || today();
const keyOf = (k: string) => (k === "AITNT" ? k + day() : k);
const filter = (): Row =>
  (state.filters[state.tab] ??= {
    search: "",
    source: "全部来源",
    status: "全部状态",
    col: 0,
  });
const watch = () => state.tab === 8;
const active = () =>
  keys.filter((k) => !state.tab || sources[k][0] === state.tab);
function fail(e: unknown) {
  notice = String(e);
  render();
}
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(
    () =>
      call("save", "state", state).catch((e) => {
        notice = String(e);
        if (!hidden) $("notice").textContent = notice;
      }),
    100,
  );
}
async function fetchText(url: string, article: boolean) {
  const host = new URL(url).hostname;
  if (pause[host] > Date.now()) throw Error("限流至 " + stamp(pause[host]));
  const { status, retry, parts, type } = await call(
    article ? "article" : "get",
    url,
  );
  if (status === 429) {
    pause[host] =
      Date.now() +
      (Number(retry) * 1000 || Date.parse(retry) - Date.now() || 60000);
    throw Error("限流至 " + stamp(pause[host]));
  }
  if (article && (status === 401 || status === 403))
    throw Error("来源拒绝匿名访问（HTTP " + status + "），请用浏览器查看");
  if (status !== 200) throw Error("HTTP " + status);
  const bytes = Uint8Array.from(
    (parts as string[]).map((p) => atob(p)).join(""),
    (c) => c.charCodeAt(0),
  );
  let data = bytes;
  if (bytes[0] === 31 && bytes[1] === 139) {
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 5_000_000) {
        await reader.cancel();
        throw Error("页面过大，请用浏览器查看");
      }
      chunks.push(value);
    }
    data = new Uint8Array(await new Blob(chunks).arrayBuffer());
  }
  const encoding = /charset\s*=\s*["']?(gb2312|gbk|gb18030|big5)/i.exec(
    type + " " + new TextDecoder().decode(data.subarray(0, 2048)),
  )?.[1];
  const text = new TextDecoder(encoding).decode(data);
  return article && /^text\/plain\b/i.test(type)
    ? "<article><pre>" + esc(text) + "</pre></article>"
    : text;
}
const interval = (k: string) => sources[k][1] * 60000;
function persistCache(k: string) {
  if (keys.includes(k) || k === "AITNT" + today())
    call("save", k.startsWith("AITNT") ? "AITNT" : k, cache[k]).catch(fail);
}
const partial: Record<string, { rows: Row[]; time: number }> = {};
const hnIssues: Record<
  string,
  { time: number; report?: HnReport; reason: string }
> = {};

function hnStatus(key: string) {
  const issue = hnIssues[key],
    saved = cache[key];
  const report: HnReport | undefined = issue?.report ?? saved?.report;
  const removed = report?.removed.length;
  const removedText = removed
    ? " · 已删除或隐藏 " +
      removed +
      " 条（" +
      report!.removed.map((r) => "#" + r.rank).join("、") +
      "）"
    : "";
  if (!issue) return removed ? "<div>" + key + removedText + "</div>" : "";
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
      issue.report!.ids.length +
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
  return (
    '<div class="failure" title="' +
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
    "</span></div>"
  );
}

let hnQueue = Promise.resolve();
async function refresh(k: string, force: boolean) {
  const id = keyOf(k),
    date = day();
  if (
    loading.has(id) ||
    (!force && (due[id] || cache[id]?.time + interval(k)) > Date.now())
  )
    return;
  loading.add(id);
  try {
    const run = () => collect(k, date, (url) => fetchText(url, false));
    const task = sources[k][0] === 2 ? hnQueue.then(run) : run();
    if (sources[k][0] === 2)
      hnQueue = task.then(
        () => {},
        () => {},
      );
    const { rows, report } = await task,
      time = Date.now(),
      old = cache[id];
    if (report?.failed.length) {
      const reason = report.failed[0].reason;
      hnIssues[id] = { time, report, reason };
      errors[id] = reason;
      if (!old && rows.length) partial[id] = { time, rows };
      return;
    }
    delete hnIssues[id];
    delete partial[id];
    const fresh = old
      ? rows.filter((r) => !old.rows.some((o: Row) => o.id === r.id)).length
      : 0;
    const snapshot = { rows, time, date, fresh, report };
    if (fresh) incoming[id] = snapshot;
    else {
      cache[id] = snapshot;
      delete incoming[id];
      persistCache(id);
    }
    delete errors[id];
  } catch (e) {
    errors[id] = String(e);
    if (sources[k][0] === 2)
      hnIssues[id] = { time: Date.now(), reason: String(e) };
  } finally {
    loading.delete(id);
    due[id] = Date.now() + interval(k);
    render();
  }
}
function tick(force: boolean) {
  if (hidden || document.hidden) return;
  if (watch()) void refreshQuotes(force);
  for (const k of Object.keys(cache))
    if (Date.now() - cache[k].time >= 86400000) {
      delete cache[k];
      delete due[k];
    }
  for (const store of [partial, incoming])
    for (const k of Object.keys(store))
      if (Date.now() - store[k].time >= 86400000) delete store[k];
  for (const k of active())
    if (!historyDay || k !== "AITNT" || force || !due[keyOf(k)])
      void refresh(k, force);
  render();
}
function records() {
  const map = new Map<string, Row>();
  for (const k of active()) {
    const snap = cache[keyOf(k)] ?? partial[keyOf(k)];
    if (!snap) continue;
    for (const r of snap.rows) {
      const uid = r.source + ":" + r.id;
      const key = state.tab === 2 ? k + uid : state.tab ? uid : r.url;
      const origin =
        r.source + " · " + r.platform + (r.rank ? " #" + r.rank : "");
      if (map.has(key)) {
        map.get(key)!.origins.push(origin);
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
    list.sort((a, b) =>
      (b.published_at || "").localeCompare(a.published_at || ""),
    );
  return list;
}
function rememberScroll() {
  const grid = $("grid");
  if (grid) state.scroll[grid.dataset.key!] = [grid.scrollLeft, grid.scrollTop];
}
function star(uid: string) {
  state.stars = state.stars.includes(uid)
    ? state.stars.filter((x: string) => x !== uid)
    : [...state.stars, uid];
  save();
  render();
}
function openLink(url: string) {
  if (clean(url)) call("open", clean(url)).catch(fail);
}
function jump(tab: number) {
  stopQuotes();
  state.tab = tab;
  detail = false;
  stockEditing = false;
  stockChoice = -1;
  notice = "";
  paused = false;
  if (tab !== 1) historyDay = "";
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
  const focus = document.activeElement as HTMLInputElement,
    focusId = focus?.id,
    pos = focus?.selectionStart;
  const f = filter(),
    tab = state.tab,
    db = state.mode === 0,
    excel = state.mode === 1,
    term = state.mode === 2,
    stocks = watch();
  const table = stocks ? "watchlist" : "feed_records";
  const labels: Row = stocks
    ? stocksFields
    : {
        ...newsFields,
        ...(tab === 4 || tab === 0 ? { message_at: "频道时间" } : {}),
      };
  const fields = Object.keys(labels),
    allowed = [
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
  let rows: Row[] = stocks
    ? state.stocks.map((r: Row) => ({ ...r, uid: r.id }))
    : records();
  const search = f.search.toLowerCase();
  rows = rows.filter(
    (r) =>
      (!search ||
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
      (!sql?.where || String(r[sql.where]) === sql.equals),
  );
  const order = sql?.order || f.order,
    dir = sql?.order ? sql.dir : f.dir;
  if (order) {
    const group = ["price", "amount", "high", "low", "change"].includes(order)
      ? "currency"
      : ["heat", "rank"].includes(order)
        ? "board"
        : "";
    rows.sort(
      (a, b) =>
        (group ? String(a[group]).localeCompare(b[group]) : 0) ||
        (a[order] == null
          ? Number(b[order] != null)
          : b[order] == null
            ? -1
            : dir *
              (typeof a[order] === "number"
                ? a[order] - b[order]
                : String(a[order]).localeCompare(b[order]))),
    );
  } else if (stocks) rows.sort((a, b) => a.group.localeCompare(b.group));
  if (sql) rows = rows.slice(0, sql.limit);
  let index = rows.findIndex((r) => r.uid === f.uid);
  if (index < 0 && rows.length && !f.uid) {
    index = 0;
    f.uid = rows[0].uid;
  }
  const selected = rows[index],
    col = Math.min(f.col, cols.length - 1);
  const status = active().map(keyOf);
  const fresh = status.reduce((n, id) => n + (incoming[id]?.fresh || 0), 0);
  const times = status.map((id) => cache[id]?.time).filter(Boolean);
  const tabs = sheets
    .map(
      (s, i) =>
        '<button data-tab="' +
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
        "</button>",
    )
    .join("");
  const info = selected && detail;
  const value = (r: Row, k: string) =>
    k === "source" && r.source === "HN"
      ? "HN · " + r.platform
      : k === "published_at" && term
        ? r.published_at || r.message_at
        : r[k];
  function fieldText(r: Row, k: string) {
    const v = value(r, k);
    if (k === "volume" && v != null && r.quote_source === "腾讯行情")
      return v + (r.market === "A" ? " 手" : " 股");
    return String(v ?? "—");
  }
  function cell(r: Row, k: string) {
    const s = fieldText(r, k),
      i = s.toLowerCase().indexOf(search);
    return term && search && i >= 0
      ? esc(s.slice(0, i)) +
          "<mark>" +
          esc(s.slice(i, i + search.length)) +
          "</mark>" +
          esc(s.slice(i + search.length))
      : esc(s);
  }
  const letter = (n: number) => String.fromCharCode(65 + n);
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
    option(
      stocks ? ["全部市场", "A", "HK", "US"] : ["全部来源", ...active()],
      f.source,
    ) +
    '</select><select id="status">' +
    option(
      stocks
        ? ["全部状态", "上涨", "下跌"]
        : ["全部状态", "未读", "已读", "收藏"],
      f.status,
    ) +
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
          .map(
            (k) =>
              '<input id="' +
              k +
              '" placeholder="' +
              (k === "name" ? "名称或拼音首字母" : labels[k]) +
              '" value="' +
              esc(f[k] || "") +
              '">',
          )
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
      .map(
        (k, i) =>
          '<th data-sort="' +
          k +
          '">' +
          (excel ? letter(i) + "　" : "") +
          esc(labels[k] || k) +
          (order === k ? (dir === 1 ? " ↑" : " ↓") : " ▾") +
          "</th>",
      )
      .join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r, n) =>
          '<tr data-row="' +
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
            .map(
              (k, i) =>
                '<td class="' +
                (n === index && i === col ? "current " : "") +
                k +
                '">' +
                cell(r, k) +
                "</td>",
            )
            .join("") +
          "</tr>",
      )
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
              .map(
                (k) =>
                  "<p>" +
                  labels[k] +
                  "　" +
                  esc(fieldText(selected, k)) +
                  "</p>",
              )
              .join("")
          : '<div class="reading-tools">' +
            btn("close", "收起 ×") +
            btn("expandArticle", readingWide ? "还原" : "放大") +
            btn("open", isTopic(selected) ? "查看话题 ↗" : "浏览器打开 ↗") +
            btn(
              "star",
              state.stars.includes(selected.identity) ? "取消收藏" : "☆ 收藏",
            ) +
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
            const id = keyOf(k),
              t = cache[id]?.time;
            return (
              '<button data-link="' +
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
              "</button>"
            );
          })
          .join("")) +
    "</footer>";
  const grid = $("grid"),
    [x, y] = state.scroll[grid.dataset.key!] || [0, 0];
  grid.scrollTo(x, term && state.auto && !paused ? 0 : y);
  if (previousUrl && previousUrl === $("reader")?.dataset.url && previousTop)
    root.querySelector("aside")!.scrollTop = previousTop;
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
    if (pos != null && el.type === "text") el.setSelectionRange(pos, pos);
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
  function select(n: number, c: number, expand: boolean) {
    const r = rows[n];
    if (!r) return;
    f.uid = r.uid;
    f.col = Math.max(0, Math.min(c, cols.length - 1));
    detail = expand;
    if (expand && !stocks && !state.read.includes(r.identity))
      state.read = [...state.read.slice(-4999), r.identity];
    update();
    if (expand && !stocks) void readArticle(r);
    $("grid").focus({ preventScroll: true });
    if (!expand)
      document
        .querySelector(".current")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  root
    .querySelectorAll<HTMLElement>("[data-tab]")
    .forEach((el) => (el.onclick = () => jump(Number(el.dataset.tab))));
  root.querySelectorAll<HTMLElement>("[data-link]").forEach(
    (el) =>
      (el.onclick = () => {
        const k = el.dataset.link!;
        openLink(
          sources[k][0] === 2
            ? "https://news.ycombinator.com/"
            : sources[k][2] + (k === "AITNT" ? day() : ""),
        );
      }),
  );
  root.querySelectorAll<HTMLElement>("[data-sort]").forEach(
    (el) =>
      (el.onclick = () => {
        f.dir = order === el.dataset.sort ? -dir : 1;
        f.order = el.dataset.sort;
        delete f.sql;
        update();
      }),
  );
  root.querySelectorAll<HTMLTableRowElement>("[data-row]").forEach((el, n) => {
    el.onclick = (e) => {
      if (
        !stocks &&
        detail &&
        lastClick.uid === rows[n].uid &&
        Date.now() - lastClick.time < 450
      ) {
        lastClick.time = 0;
        openLink(rows[n].url);
        return;
      }
      lastClick = { uid: rows[n].uid, time: Date.now() };
      const c = (e.target as Element).closest("td")!.cellIndex - 1;
      select(n, c, true);
    };
    el.ondragstart = (e) => e.dataTransfer?.setData("text/plain", rows[n].uid);
    el.ondragover = (e) => e.preventDefault();
    el.ondrop = (e) => {
      e.preventDefault();
      if (!stocks || order) return;
      const list: Row[] = state.stocks,
        i = list.findIndex(
          (r) => r.id === e.dataTransfer?.getData("text/plain"),
        ),
        j = list.findIndex((r) => r.id === rows[n].uid);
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
    if ((e as InputEvent).isComposing) return;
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
  if (db) $("sql").oninput = () => (f.draft = $("sql").value);
  click("run", () => {
    try {
      query($("sql").value, table, allowed);
      f.sql = f.draft = $("sql").value;
      notice = "";
      update();
    } catch (e) {
      fail(e);
    }
  });
  root.querySelectorAll<HTMLButtonElement>("[data-retry]").forEach(
    (el) =>
      (el.onclick = () => {
        void refresh(el.dataset.retry!, true);
        render();
      }),
  );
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
    root.querySelector("form")!.onsubmit = (e) => e.preventDefault();
    for (const k of ["market", "code", "name", "group"])
      $(k).oninput = (e) => {
        f[k] = $(k).value;
        if (k === "group" || (e as InputEvent).isComposing) return;
        notice = $("notice").textContent = "";
        stockChoice = -1;
        stockEditing = true;
        showStockMatches();
      };
    showStockMatches();
    function addStock(choice: SymbolInfo | undefined) {
      try {
        stockEditing = true;
        const q = resolveStock(choice);
        const existing = state.stocks.find((r: Row) => r.id === q.id);
        if (!existing) state.stocks.push(q);
        else if (!existing.name && q.name) existing.name = q.name;
        f.uid = q.id;
        f.code = f.name = f.search = "";
        f.source = "全部市场";
        f.status = "全部状态";
        f.col = 0;
        if (f.sql && f.draft === f.sql) delete f.draft;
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
      } catch (e) {
        fail(e instanceof Error ? e.message : e);
      }
    }
    function chosenStock() {
      const entry = $("stockMatches").querySelector<HTMLElement>("button.on");
      return entry
        ? names.get(entry.dataset.market + ":" + entry.dataset.code)
        : undefined;
    }
    click("add", () => addStock(chosenStock()));
    $("stockMatches").onclick = (e) => {
      const target = (e.target as HTMLElement).closest("button");
      if (!target) return;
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
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") {
          e.preventDefault();
          addStock(chosenStock());
        } else if (e.key === "Escape") {
          stockEditing = false;
          stockChoice = -1;
          showStockMatches();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          const n =
            $("stockMatches").querySelectorAll("button[data-code]").length;
          if (!n) return;
          e.preventDefault();
          if (stockChoice < 0 && e.key === "ArrowUp") stockChoice = 0;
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
        const i = state.stocks.findIndex((r: Row) => r.id === selected.id);
        removed = { i, row: state.stocks.splice(i, 1)[0] };
        delete f.uid;
        notice = "已移除 · " + selected.code;
        updateWatchlist();
      }
    });
    click("undo", () => {
      if (removed && !state.stocks.some((r: Row) => r.id === removed!.row.id)) {
        state.stocks.splice(removed.i, 0, removed.row);
        f.uid = removed.row.id;
        notice = "已恢复 · " + removed.row.code;
        removed = undefined;
        updateWatchlist();
      }
    });
    click("grouping", () => {
      const r = state.stocks.find((r: Row) => r.id === selected?.id);
      if (r) {
        r.group = $("group").value || "默认";
        update();
      }
    });
    $("csv").onchange = async () => {
      try {
        const file = $("csv").files?.[0];
        if (!file) return;
        const next = importCSV(await file.text(), state.stocks);
        if (new Blob([JSON.stringify(next)]).size > 700000)
          throw Error("文件超过本地存储限制");
        state.stocks = next;
        state.imported = stamp(Date.now());
        notice = "已导入，保留较新报价";
        updateWatchlist();
      } catch (e) {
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
    if (hidden) return;
    if (e.key === "Escape") {
      detail = false;
      render();
      return;
    }
    if ((e.target as Element)?.matches?.("input,select,textarea,button")) {
      if (e.key === "Enter" && e.target === $("sql")) $("run").click();
      return;
    }
    if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      select(
        Math.max(
          0,
          index + Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp"),
        ),
        col + Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
        false,
      );
    }
    if (!selected) return;
    if (e.key === "Enter") {
      if (e.ctrlKey && !stocks) openLink(selected.url);
      else select(index, col, true);
    }
    if (!stocks && e.key.toLowerCase() === "f" && !e.ctrlKey)
      star(selected.identity);
  };
}
function toggle() {
  hidden = !hidden;
  stopQuotes();
  render();
  if (!hidden) void refreshQuotes(true);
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
  } else tick(false);
});
async function init() {
  Object.assign(state, await call("load", "state"));
  await Promise.all(
    keys.map(async (k) => {
      const data = await call("load", k);
      if (
        data &&
        (sources[k][0] !== 2 || completeHn(data)) &&
        Date.now() - data.time < 86400000 &&
        (k !== "AITNT" || data.date === today())
      )
        cache[keyOf(k)] = data;
    }),
  );
  render();
  tick(false);
  setInterval(() => tick(false), 30000);
}
init().catch((e) => {
  root.textContent = String(e);
});
