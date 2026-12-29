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
    if (op !== "get" || !key.startsWith("https://")) throw Error("无效请求");
    const { handle, status, headers } = await kettu.call("network.open", key, {
      headers: { "Accept-Encoding": "gzip" },
      timeoutMs: 15000,
    });
    const parts = [];
    try {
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
    await send({ status, retry: headers["retry-after"], parts });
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
