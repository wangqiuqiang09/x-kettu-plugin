type Reading = { label: string; text: string };

function textFragment(source: string) {
  // 模板内容不挂到页面上，避免外站的图片、脚本和 iframe 发起请求。
  const template = document.createElement("template");
  template.innerHTML = source;
  const tree = template.content;
  tree
    .querySelectorAll(
      "script, style, noscript, iframe, object, embed, svg, form, button, [hidden], [aria-hidden=true]",
    )
    .forEach((el) => el.remove());
  return tree;
}

function paragraphs(root: Element | DocumentFragment) {
  root
    .querySelectorAll(
      "br, p, div, li, blockquote, pre, h1, h2, h3, h4, h5, h6, section, tr",
    )
    .forEach((el) => el.after("\n"));
  return (root.textContent || "")
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

function feedText(html: string) {
  return paragraphs(textFragment(html));
}

function extractArticle(html: string) {
  const tree = textFragment(html);
  tree
    .querySelectorAll(
      "nav, footer, aside, .comments, #comments, .related, .advertisement, .share, .sidebar, [role=navigation]",
    )
    .forEach((el) => el.remove());
  const hint = (tree.textContent || "").trim().slice(0, 400);
  if (
    /正在进行安全检测|请完成安全验证|just a moment\.\.\.|verify you are human|enable javascript and cookies to continue/i.test(
      hint,
    )
  )
    throw Error("来源需要浏览器验证");
  const known = tree.querySelector(
    "#ContentBody, #artibody, .new-content, #paragraph, .article-content__content, [itemprop=articleBody], .available-content, .cooked, .fatitem .toptext, .RichContent-inner",
  );
  const scores = new Map<Element, number>();
  if (!known) {
    for (const block of tree.querySelectorAll("p, pre, blockquote, li")) {
      const length = block.textContent?.trim().length || 0;
      if (length < 24 || block.closest("header,a")) continue;
      const linked = [...block.querySelectorAll("a")].reduce(
        (n, link) => n + (link.textContent?.length || 0),
        0,
      );
      const weight = Math.min(length - linked, 800);
      if (weight < 20) continue;
      const parent = block.parentElement;
      if (!parent) continue;
      scores.set(parent, (scores.get(parent) || 0) + weight);
      const article = parent.closest(
        "article, .post-content, .entry-content, .article-body, .markdown-body",
      );
      if (article && parent !== article)
        scores.set(article, (scores.get(article) || 0) + weight);
    }
  }
  const best = [...scores].sort((a, b) => b[1] - a[1])[0]?.[0];
  const target =
    known || best || tree.querySelector("article, main, [role=main]");
  const text = target
    ? paragraphs(target)
    : tree.querySelectorAll("p").length > 1
      ? paragraphs(tree)
      : "";
  if (text.length < (known ? 10 : 80))
    throw Error("页面未提供可提取的公开正文");
  return text;
}

function embedded(row: Row): Reading | undefined {
  if (row.feedText) return { label: "RSS 正文", text: row.feedText };
  if (row.post && row.url === row.discussion)
    return { label: "HN 原帖", text: row.post };
}

function isTopic(row: Row) {
  return row.board === "微博" || row.board === "百度";
}

const readings = new Map<string, Reading>();
let readingUrl = "";
let readingError = "";
let readingWide = false;
let requestNumber = 0;

function readingMarkup(row: Row) {
  const article = embedded(row) || readings.get(row.url);
  const section = (label: string, text: string) =>
    '<div class="reader-label">' +
    esc(label) +
    '</div><div class="reader-text">' +
    esc(text) +
    "</div>";
  if (article) return section(article.label, article.text);
  if (isTopic(row)) return "该热榜提供话题搜索链接，可在浏览器中查看相关报道。";
  const status =
    row.url !== readingUrl
      ? ""
      : readingError
        ? '<div class="reader-error">' +
          esc(readingError) +
          " " +
          btn("retryArticle", "重试正文") +
          "</div>"
        : "正在读取原文…";
  return (
    (row.excerpt ? section("频道摘录", row.excerpt) : "") +
    (row.post ? section("HN 发帖内容", row.post) : "") +
    (row.originalTitle ? section("来源原文摘录", row.originalTitle) : "") +
    (row.summary ? section("来源摘要", row.summary) : "") +
    status
  );
}

async function readArticle(row: Row) {
  if (embedded(row) || isTopic(row) || readings.has(row.url)) return;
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
    if (!url) throw Error("原文链接无效");
    const text = await fetchText(url, true);
    if (number !== requestNumber) return;
    const body = extractArticle(text);
    if (readings.size >= 20) readings.delete(readings.keys().next().value!);
    readings.set(url, {
      label: row.board === "AITNT" ? "AITNT 正文" : "正文",
      text: body,
    });
  } catch (error) {
    if (number !== requestNumber) return;
    readingError = String(error)
      .replace(/^Error:\s*/, "")
      .slice(0, 140);
  }
  show();
}
