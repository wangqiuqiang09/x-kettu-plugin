'use strict'
const host = typeof kettu === 'undefined' ? null : kettu
let zh = !host || host.locale === 'zh-CN'
const tr = (cn, en) => (zh ? cn : en)
const $ = (s) => document.querySelector(s)
const node = (tag, text = '', cls = '') => {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text !== '' && text !== null && text !== undefined) el.textContent = String(text)
  return el
}
let generation = 0
let detail = null
let comments = []
let transitions = []
let preview = null
let selectedWay = ''
let approvalDraft = ''
let alsoComment = false
let commentDraft = ''
let busy = false
let parts = new Map()
const send = (type, args = {}) => host?.postMessage({ type, generation, ...args })

function formatTime(ms) {
  if (!ms || !Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function highlightCode(codeEl, text) {
  const tokens = /\/\/.*|\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|class|import|export|async|await|try|catch|true|false|null|undefined|\d+)\b/g
  let pos = 0
  for (const m of text.matchAll(tokens)) {
    const w = m[0]
    codeEl.append(text.slice(pos, m.index), node('span', w, w.startsWith('/') ? 'comment' : /^["'\d]/.test(w) ? 'literal' : 'kw'))
    pos = m.index + w.length
  }
  codeEl.append(text.slice(pos))
}
function renderInline(el, text) {
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|~~([^~]+)~~|\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g
  let pos = 0
  for (const m of text.matchAll(re)) {
    if (m.index > pos) el.append(text.slice(pos, m.index))
    if (m[1]) el.append(node('code', m[1]))
    else if (m[2]) el.append(node('strong', m[2]))
    else if (m[3]) el.append(node('del', m[3]))
    else if (m[4] && m[5]) {
      const a = node('a', m[4])
      a.href = m[5]
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      el.append(a)
    }
    pos = m.index + m[0].length
  }
  if (pos < text.length) el.append(text.slice(pos))
}
function renderProse(container, text) {
  container.replaceChildren()
  const raw = String(text || '').trim()
  if (!raw) {
    container.append(node('span', tr('没有描述。', 'No description.'), 'muted'))
    return
  }
  const lines = raw.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^```/.test(line.trim())) {
      const buf = []
      while (++i < lines.length && !/^```/.test(lines[i].trim())) buf.push(lines[i])
      const pre = node('pre')
      const code = node('code')
      highlightCode(code, buf.join('\n'))
      pre.append(code)
      container.append(pre)
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      const el = node('h' + h[1].length)
      renderInline(el, h[2])
      container.append(el)
      continue
    }
    if (/^>\s?/.test(line)) {
      const bq = node('blockquote')
      renderInline(bq, line.replace(/^>\s?/, ''))
      container.append(bq)
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      const ul = node('ul')
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        const li = node('li')
        renderInline(li, lines[i].replace(/^[-*]\s+/, ''))
        ul.append(li)
        i++
      }
      i--
      container.append(ul)
      continue
    }
    if (!line.trim()) continue
    const p = node('p')
    renderInline(p, line)
    container.append(p)
  }
}
function applyLabels() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('#assign-btn').textContent = tr('指派给我', 'Assign to me')
  $('#native').textContent = tr('原生详情', 'Native details')
  $('#reload').title = tr('刷新', 'Refresh')
  $('#desc-title').textContent = tr('工作项描述', 'Description')
  $('#workflow-title').textContent = tr('审批与状态流转', 'Approval & Workflow')
  $('#props-title').textContent = tr('属性信息', 'Properties')
  $('#related-title').textContent = tr('相关工作项', 'Related items')
  $('#attachments-title').textContent = tr('附件', 'Attachments')
  const mBtns = document.querySelectorAll('#mobile-nav button')
  mBtns[0].textContent = tr('概览与属性', 'Overview')
  mBtns[1].textContent = tr(`评论 (${comments.length})`, `Comments (${comments.length})`)
  mBtns[2].textContent = tr(`审批与流转 (${transitions.length})`, `Workflow (${transitions.length})`)
}
function renderHeader() {
  if (!detail) return
  const st = $('#state')
  st.textContent = detail.status || tr('未知', 'Unknown')
  st.className = 'pill ' + (detail.stage === 'done' ? 'success' : detail.approvalStatus ? 'warning' : detail.stage === 'doing' ? 'info' : 'outline')
  $('#key').textContent = detail.key || detail.id
  $('#title').textContent = detail.title || detail.key || detail.id
  const start = $('#start-btn')
  start.hidden = false
  start.textContent = detail.startLabel || tr('新建会话处理', 'Start a session')
  $('#assign-btn').hidden = !detail.canAssign
  const meta = $('#meta')
  meta.replaceChildren()
  if (detail.type) meta.append(node('span', detail.type, 'pill outline'))
  if (detail.priority) meta.append(node('span', detail.priority, 'pill ' + (/高|紧急|high|urgent|p0|p1/i.test(detail.priority) ? 'danger' : /中|medium|p2/i.test(detail.priority) ? 'warning' : 'outline')))
  if (detail.severity) meta.append(node('span', detail.severity, 'pill ' + (/致命|严重|critical|^[ab]/i.test(detail.severity) ? 'danger' : 'warning')))
  meta.append(node('span', tr('负责人: ', 'Assignee: ') + (detail.assignee || tr('未分配', 'Nobody')), 'muted'))
  if (detail.project) meta.append(node('span', detail.project, 'pill info'))
}
function renderSide() {
  const dl = $('#props')
  dl.replaceChildren()
  for (const [label, value] of detail?.facts || []) {
    dl.append(node('dt', label), node('dd', value))
  }
  const relCard = $('#related-card')
  const relBody = $('#related-body')
  relBody.replaceChildren()
  const ties = detail?.related || []
  relCard.hidden = !ties.length
  for (const t of ties) {
    const row = node('div', '', 'rel-item')
    const left = node('div', '', 'grow')
    left.append(node('div', t.name), node('small', t.role, 'muted'))
    const btn = node('button', tr('查看', 'Open'))
    btn.type = 'button'
    btn.onclick = () => send('open-issue', { id: t.id })
    row.append(left, btn)
    relBody.append(row)
  }
  const attCard = $('#attachments-card')
  const attBody = $('#attachments-body')
  attBody.replaceChildren()
  const atts = detail?.attachments || []
  attCard.hidden = !atts.length
  if (atts.length) {
    for (const a of atts) attBody.append(node('div', a.name, 'rel-item'))
    attBody.append(node('small', tr('附件请在 ONES 网页端查看', 'Open ONES in browser to view attachments'), 'muted'))
  }
}
function renderLongFields() {
  const wrap = $('#long-fields')
  wrap.replaceChildren()
  for (const f of detail?.longFields || []) {
    const card = node('section', '', 'card')
    const head = node('div', '', 'card-head')
    head.append(node('span', f.name))
    const body = node('div', '', 'card-body prose')
    renderProse(body, f.text)
    card.append(head, body)
    wrap.append(card)
  }
}
function renderWorkflow() {
  const card = $('#workflow-card')
  const body = $('#workflow-body')
  body.replaceChildren()
  if (!detail?.canWrite || !transitions.length) {
    card.hidden = true
    return
  }
  card.hidden = false
  $('#workflow-hint').textContent = tr(`当前：${detail.status}`, `Current: ${detail.status}`)
  const row = node('div', '', 'workflow-actions')
  const sorted = transitions.slice().sort((a, b) => {
    const rank = { approve: 0, reject: 1, neutral: 2 }
    return (rank[a.intent] ?? 2) - (rank[b.intent] ?? 2)
  })
  for (const w of sorted) {
    const cls = w.intent === 'approve' ? 'btn-approve' : w.intent === 'reject' ? 'btn-reject' : ''
    const btn = node('button', w.endName && w.endName !== w.name ? `${w.name} → ${w.endName}` : w.endName || w.name, cls + (selectedWay === w.id ? ' selected' : ''))
    btn.type = 'button'
    btn.disabled = busy
    btn.onclick = () => {
      selectedWay = w.id
      preview = null
      renderWorkflow()
    }
    row.append(btn)
  }
  body.append(row)
  const active = transitions.find((w) => w.id === selectedWay) || null
  const input = node('textarea')
  input.rows = 3
  input.maxLength = 60000
  input.value = approvalDraft
  input.disabled = busy
  input.placeholder = active?.intent === 'reject' ? tr('请填写驳回/退回原因（推荐填写）', 'Provide a reason for rejection (recommended)') : tr('输入审批或流转意见（可选，部分工作流节点必填）', 'Approval or transition comment (optional unless required)')
  input.oninput = () => {
    approvalDraft = input.value
  }
  const syncLabel = node('label', '', 'check-line')
  const syncBox = node('input')
  syncBox.type = 'checkbox'
  syncBox.checked = alsoComment
  syncBox.disabled = busy
  syncBox.onchange = () => {
    alsoComment = syncBox.checked
  }
  syncLabel.append(syncBox, tr('同步发表为工作项评论留痕', 'Also post as a work item comment'))
  const bar = node('div', '', 'bar bar-wrap')
  const previewBtn = node('button', tr('预览并确认', 'Preview & confirm'), 'primary')
  previewBtn.type = 'button'
  previewBtn.disabled = busy || !active
  previewBtn.onclick = () => {
    if (!active) return
    busy = true
    renderWorkflow()
    send('preview-transition', { transitionId: active.id, comment: approvalDraft, alsoComment })
  }
  bar.append(syncLabel, node('span', '', 'grow'), previewBtn)
  body.append(input, bar)
  if (preview) {
    const c = node('div', '', 'confirm-bar')
    c.append(node('div', `${preview.from} → ${preview.to} (${preview.actionName})`, 'flow'))
    if (preview.comment) c.append(node('div', preview.comment, 'preview-text'))
    else c.append(node('small', tr('未填写审批意见，将直接执行流转。', 'No comment entered; transition will run as-is.'), 'muted'))
    const acts = node('div', '', 'bar')
    const ok = node('button', tr('确认执行', 'Confirm'), preview.intent === 'reject' ? 'btn-reject' : 'primary')
    ok.type = 'button'
    ok.disabled = busy
    ok.onclick = () => {
      busy = true
      renderWorkflow()
      send('submit-transition', { ticket: preview.ticket })
    }
    const cancel = node('button', tr('取消', 'Cancel'))
    cancel.type = 'button'
    cancel.disabled = busy
    cancel.onclick = () => {
      send('discard-transition', { ticket: preview.ticket })
      preview = null
      renderWorkflow()
    }
    acts.append(ok, cancel)
    c.append(acts)
    body.append(c)
  }
}
function renderComments() {
  $('#comments-title').textContent = tr(`评论 (${comments.length})`, `Comments (${comments.length})`)
  const body = $('#comments-body')
  body.replaceChildren()
  if (!comments.length) {
    body.append(node('div', tr('暂无评论', 'No comments yet.'), 'muted'))
  } else {
    for (const c of comments) {
      const box = node('div', '', 'note')
      const head = node('div', '', 'note-head')
      head.append(node('b', c.author || tr('未知用户', 'Unknown')), node('small', formatTime(c.createdAt)))
      const text = node('div', '', 'prose')
      renderProse(text, c.text)
      box.append(head, text)
      body.append(box)
    }
  }
  if (!detail?.canWrite) return
  const form = node('div', '', 'card-body')
  form.style.padding = '12px 0 0'
  const input = node('textarea')
  input.rows = 3
  input.maxLength = 60000
  input.value = commentDraft
  input.disabled = busy
  input.placeholder = tr('输入评论内容（支持 Markdown，Ctrl+Enter 发送）', 'Write a comment (Markdown supported, Ctrl+Enter to send)')
  input.oninput = () => {
    commentDraft = input.value
  }
  const sendBtn = node('button', tr('发送评论', 'Send comment'), 'primary')
  sendBtn.type = 'button'
  sendBtn.disabled = busy
  const submit = () => {
    if (!input.value.trim()) return input.focus()
    busy = true
    renderComments()
    send('comment', { body: input.value })
  }
  sendBtn.onclick = submit
  input.onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      submit()
    }
  }
  const bar = node('div', '', 'bar')
  bar.append(node('small', tr('最多 60,000 字符', 'Up to 60,000 chars'), 'muted grow'), sendBtn)
  form.append(input, bar)
  body.append(form)
}
function renderAll() {
  applyLabels()
  renderHeader()
  renderProse($('#desc-body'), detail?.description || '')
  renderLongFields()
  renderSide()
  renderWorkflow()
  renderComments()
}
function receive(event, value) {
  if (event === 'issue') {
    detail = value.detail
    comments = value.comments || []
    transitions = value.transitions || []
    if (!transitions.some((w) => w.id === selectedWay)) selectedWay = ''
    busy = false
    renderAll()
  }
  if (event === 'comments') {
    comments = value || []
    commentDraft = ''
    busy = false
    applyLabels()
    renderComments()
  }
  if (event === 'preview') {
    preview = value
    busy = false
    renderWorkflow()
  }
  if (event === 'transitioned') {
    preview = null
    selectedWay = ''
    approvalDraft = ''
    busy = false
    if (value?.issue) receive('issue', value.issue)
  }
  if (event === 'notice') {
    $('#notice').className = value?.warn ? 'warn' : ''
    $('#notice').textContent = typeof value === 'string' ? value : value?.text || ''
    busy = false
  }
  if (event === 'error' || event === 'failure') {
    $('#error').textContent = String(value || '')
    busy = false
    if (detail) {
      renderWorkflow()
      renderComments()
    }
  }
}
function load() {
  if (busy) return
  generation++
  parts = new Map()
  preview = null
  $('#error').textContent = ''
  $('#notice').textContent = ''
  $('#title').textContent = host?.params?.id || 'ONES'
  send('load')
}
$('#reload').onclick = load
$('#native').onclick = () => send('native')
$('#web').onclick = () => send('web')
$('#start-btn').onclick = () => send('start')
$('#assign-btn').onclick = () => send('assign')
document.querySelectorAll('#mobile-nav button').forEach((b) => {
  b.onclick = () => {
    document.body.dataset.pane = b.dataset.pane
    document.querySelectorAll('#mobile-nav button').forEach((x) => x.classList.toggle('active', x === b))
  }
})
function theme({ mode }) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}
if (host) {
  theme(host.theme)
  host.onTheme(theme)
  host.onLocale((loc) => {
    zh = loc === 'zh-CN'
    renderAll()
  })
  host.onMessage((m) => {
    if (m.generation !== generation) return
    const text = (parts.get(m.event) || '') + m.part
    if (!m.end) return parts.set(m.event, text)
    parts.delete(m.event)
    receive(m.event, JSON.parse(text))
  })
}
applyLabels()
load()
