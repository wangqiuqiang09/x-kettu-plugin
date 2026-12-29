kettu.on("action.run", () => ({ open: { view: "desk" } }));
kettu.on("ui.message", async ({ frame, message }) => {
  const { id, op, key, value } = /** @type {any} */ (message);
  const send = (/** @type {unknown} */ result) =>
    kettu.call("ui.postMessage", { id, result }, { frame });
  try {
    if (op === "load") return await send(await kettu.call("storage.get", key));
    if (op === "save")
      return await send(await kettu.call("storage.set", key, value));
    if (op === "open" && /^https?:\/\/[^\s@/]+\//i.test(key))
      return await send(await kettu.call("system.open", key));
    const article = op === "article";
    if (
      typeof key !== "string" ||
      !/^https?:\/\/[^\s@/?#]+(?:[/?#]|$)/i.test(key)
    )
      throw Error("无效网址");
    if (
      !article &&
      (op !== "get" ||
        !(
          /^https:\/\/(?:hacker-news\.firebaseio\.com|www\.ithome\.com|m\.aitntnews\.com|hot\.xhja\.cn|t\.me|finance\.eastmoney\.com|finance\.sina\.com\.cn|aihot\.news)\//.test(
            key,
          ) ||
          /^https:\/\/www\.cninfo\.com\.cn\/new\/data\/(szse|hke)_stock\.json$/.test(
            key,
          ) ||
          /^https:\/\/qt\.gtimg\.cn\/q=(?:(?:(?:sh|sz|bj)\d{6}|hk\d{5}|us[A-Z][A-Z.-]{0,11})(?:,|$)){1,30}$/.test(
            key,
          ) ||
          /^https:\/\/raw\.githubusercontent\.com\/irachex\/open-stock-data\/main\/symbols\/(AMEX|NYSE|NASDAQ)\.csv$/.test(
            key,
          )
        ))
    )
      throw Error("无效资讯来源");
    const { handle, status, headers } = await kettu.call("network.open", key, {
      headers: { "Accept-Encoding": "gzip" },
      timeoutMs: 15000,
      redirect: article ? "follow" : "manual",
    });
    const parts = [];
    try {
      if (
        article &&
        status === 200 &&
        headers["content-type"] &&
        !/^(text\/(html|plain)|application\/xhtml\+xml)\b/i.test(
          headers["content-type"],
        )
      )
        throw Error("此格式请在浏览器中查看");
      let size = 0;
      while (status === 200) {
        const { data, done } = await kettu.call("network.read", handle, {
          encoding: "base64",
        });
        size += data.length;
        if (size > 950000) throw Error("响应超过限制");
        parts.push(data);
        if (done) break;
      }
    } finally {
      await kettu.call("network.close", handle).catch(() => null);
    }
    await send({
      status,
      retry: headers["retry-after"],
      type: headers["content-type"],
      parts,
    });
  } catch (e) {
    await kettu.call("ui.postMessage", { id, error: String(e) }, { frame });
  }
});
kettu.on("view.data", async () => {
  const snap = /** @type {any} */ (await kettu.call("storage.get", "Top"));
  const rows =
    snap &&
    Date.now() - snap.time < 86400000 &&
    (snap.report
      ? !snap.report.failed.length &&
        snap.rows.length + snap.report.removed.length === snap.report.ids.length
      : snap.rows.length === 30)
      ? snap.rows.map((/** @type {{id:string,title:string}} */ r) => ({
          id: r.id,
          title: r.title,
        }))
      : [];
  return { rows, empty: { title: "请在自定义页面中刷新数据" } };
});
