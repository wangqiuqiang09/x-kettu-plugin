'use strict'
let zh = true
const tr = (cn, en) => (zh ? cn : en)
const $ = (sel) => document.querySelector(sel)
const el = (tag, text = '', cls = '') => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== '') n.textContent = text
  return n
}

let navigation
export function connect(controller) {
  navigation = controller
}
let detail = null
let activeSection = 'overview'
let selectedAction = null
let pendingPreview = null
export let busy = false
let current

const send = (type, args) => navigation.send(type, args)

function applyLabels() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('#issue-loading').setAttribute('aria-label', tr('正在加载', 'Loading'))
  $('#assign-btn').textContent = tr('指派给我', 'Assign to me')
  $('#issue-native').textContent = tr('原生详情', 'Native view')
  $('#issue-reload').title = tr('刷新', 'Refresh')
  $('#desc-heading').textContent = tr('描述', 'Description')
  $('#approval-heading').textContent = tr('审批与状态流转', 'Approval & workflow')
  $('#sync-label').textContent = tr('同步发表为工作项评论（确保评论区留痕）', 'Also post as a work item comment')
  $('#props-heading').textContent = tr('属性', 'Properties')
  $('#related-heading').textContent = tr('关联工作项', 'Related work items')
  $('#attach-heading').textContent = tr('附件（需在 ONES 查看）', 'Attachments (view in ONES)')
  $('#comment-submit').textContent = tr('发送评论', 'Post comment')
  $('#comment-input').placeholder = tr('输入评论内容（Ctrl+Enter 快速发送）', 'Write a comment (Ctrl+Enter to send)')
  $('#approval-comment').placeholder =
    selectedAction?.intent === 'reject'
      ? tr('请填写驳回/退回原因', 'Please enter rejection reason')
      : tr('可选：填写审批或流转意见', 'Optional: add an approval or transition comment')
  $('#tab-overview').textContent = tr('概览与属性', 'Overview')
  if (!detail) {
    $('#tab-approval').textContent = tr('审批与流转', 'Approval')
    $('#tab-comments').textContent = tr('评论', 'Comments')
  }
}
applyLabels()

function ago(ms) {
  if (!ms) return ''
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (sec < 60) return tr('刚刚', 'just now')
  const min = Math.floor(sec / 60)
  if (min < 60) return tr(`${min} 分钟前`, `${min}m ago`)
  const hr = Math.floor(min / 60)
  if (hr < 24) return tr(`${hr} 小时前`, `${hr}h ago`)
  const days = Math.floor(hr / 24)
  if (days < 30) return tr(`${days} 天前`, `${days}d ago`)
  return ''
}

function highlightCode(codeEl, text) {
  const tokens = /\/\/.*|\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|class|import|export|async|await|try|catch|true|false|null|undefined|\d+)\b/g
  let pos = 0
  for (const m of text.matchAll(tokens)) {
    const w = m[0]
    codeEl.append(text.slice(pos, m.index), el('span', w, w.startsWith('/') ? 'comment' : /^["'\d]/.test(w) ? 'literal' : 'kw'))
    pos = m.index + w.length
  }
  codeEl.append(text.slice(pos))
}
function renderInline(parent, text) {
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|~~([^~]+)~~|\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g
  let pos = 0
  for (const m of text.matchAll(re)) {
    if (m.index > pos) parent.append(text.slice(pos, m.index))
    if (m[1] !== undefined) parent.append(el('code', m[1]))
    else if (m[2] !== undefined) parent.append(el('strong', m[2]))
    else if (m[3] !== undefined) parent.append(el('del', m[3]))
    else if (m[4] !== undefined && m[5] !== undefined) {
      const a = el('a', m[4])
      a.href = m[5]
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      parent.append(a)
    }
    pos = m.index + m[0].length
  }
  if (pos < text.length) parent.append(text.slice(pos))
}
function renderMarkdown(container, markdown) {
  container.replaceChildren()
  const text = String(markdown || '').trim()
  if (!text) {
    container.append(el('p', tr('没有描述。', 'No description.'), 'muted'))
    return
  }
  const lines = text.split('\n')
  let listEl = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^```/.test(line.trim())) {
      listEl = null
      const codeLines = []
      for (i++; i < lines.length && !/^```/.test(lines[i].trim()); i++) codeLines.push(lines[i])
      const pre = el('pre')
      const code = el('code')
      highlightCode(code, codeLines.join('\n'))
      pre.append(code)
      container.append(pre)
      continue
    }
    const hm = /^(#{1,4})\s+(.*)$/.exec(line)
    if (hm) {
      listEl = null
      const h = el(`h${hm[1].length}`)
      renderInline(h, hm[2])
      container.append(h)
      continue
    }
    if (/^>\s?/.test(line)) {
      listEl = null
      const bq = el('blockquote')
      renderInline(bq, line.replace(/^>\s?/, ''))
      container.append(bq)
      continue
    }
    const lm = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (lm) {
      if (!listEl) {
        listEl = el(/^\s*\d+\./.test(line) ? 'ol' : 'ul')
        container.append(listEl)
      }
      const li = el('li')
      renderInline(li, lm[1])
      listEl.append(li)
      continue
    }
    listEl = null
    if (!line.trim()) continue
    const p = el('p')
    renderInline(p, line)
    container.append(p)
  }
}

function statusTone(st) {
  if (!st) return 'neutral'
  if (st.stage === 'done') return 'success'
  if (st.isApproval) return 'warn'
  if (st.stage === 'doing') return 'info'
  return 'neutral'
}

function applyNarrowSection() {
  const map = {
    overview: ['#desc-card', '#side-col'],
    approval: ['#approval-card'],
    comments: ['#comments-card'],
  }
  const shown = new Set(map[activeSection] || map.overview)
  for (const sel of ['#desc-card', '#approval-card', '#comments-card', '#side-col']) {
    $(sel).classList.toggle('narrow-hidden', !shown.has(sel))
  }
  for (const btn of document.querySelectorAll('#narrow-nav button')) {
    btn.classList.toggle('active', btn.dataset.section === activeSection)
  }
}
function renderHeader(d) {
  const st = $('#status-pill')
  st.textContent = d.status?.name || ''
  st.className = `pill ${statusTone(d.status)}`
  const kp = $('#key-pill')
  kp.textContent = d.key || ''
  kp.hidden = !d.key
  $('#title').textContent = d.title || d.key || 'ONES'
  const startBtn = $('#start-btn')
  startBtn.textContent = d.startLabel || tr('新建会话处理', 'Start a session')
  startBtn.hidden = false
  $('#assign-btn').hidden = !d.canAssignMe
  const meta = $('#meta-pills')
  meta.replaceChildren()
  if (d.projectName) meta.append(el('span', d.projectName, 'muted'))
  if (d.type) meta.append(el('span', d.type, 'pill neutral'))
  if (d.priority) meta.append(el('span', d.priority, 'pill warn'))
  if (d.severity) meta.append(el('span', d.severity, 'pill danger'))
  if (d.assignee?.name) meta.append(el('span', tr(`负责人：${d.assignee.name}`, `Assignee: ${d.assignee.name}`), 'muted'))
}

function renderDescription(d) {
  renderMarkdown($('#description'), d.description)
  const longBox = $('#long-fields')
  longBox.replaceChildren()
  for (const lf of d.longFields || []) {
    const h = el('h3', lf.label)
    h.style.marginTop = '12px'
    const body = el('div', '', 'prose')
    renderMarkdown(body, lf.text)
    longBox.append(h, body)
  }
}

function renderSidebar(d) {
  const table = $('#props-table')
  table.replaceChildren()
  for (const f of d.fields || []) {
    table.append(el('div', f.label, 'kv-label'), el('div', f.value, 'kv-value'))
  }
  const relCard = $('#related-card')
  const relList = $('#related-list')
  relList.replaceChildren()
  const rel = d.related || {}
  const hasRel = Boolean(rel.parent || (rel.subIssues && rel.subIssues.length) || rel.subIssueCount)
  relCard.hidden = !hasRel
  if (rel.parent) {
    const btn = el('button', `${tr('父工作项', 'Parent')}: ${rel.parent.name}`, 'rel-item')
    btn.onclick = () => navigation.openIssue(rel.parent.id)
    relList.append(btn)
  }
  if (rel.subIssueCount) {
    relList.append(el('div', tr(`子工作项完成 ${rel.subIssueDoneCount}/${rel.subIssueCount}`, `Sub-items ${rel.subIssueDoneCount}/${rel.subIssueCount}`), 'muted'))
  }
  for (const sub of rel.subIssues || []) {
    const btn = el('button', `${tr('子工作项', 'Sub')}: ${sub.name}`, 'rel-item')
    btn.onclick = () => navigation.openIssue(sub.id)
    relList.append(btn)
  }
  const attCard = $('#attach-card')
  const attList = $('#attach-list')
  attList.replaceChildren()
  const atts = d.attachments || []
  attCard.hidden = !atts.length
  for (const a of atts) attList.append(el('div', [a.name, a.day].filter(Boolean).join(' · '), 'muted'))
}
function renderApproval(d) {
  const card = $('#approval-card')
  const actionsEl = $('#approval-actions')
  actionsEl.replaceChildren()
  const list = d.transitions || []
  card.hidden = !(d.write && list.length)
  $('#tab-approval').textContent = tr(`审批与流转 (${list.length})`, `Approval (${list.length})`)
  $('#tab-approval').hidden = !list.length
  if (!d.write || !list.length) {
    $('#workflow-hint').textContent = ''
    $('#preview-box').hidden = true
    return
  }
  $('#workflow-hint').textContent = d.status?.name ? tr(`当前：${d.status.name}`, `Current: ${d.status.name}`) : ''
  const ordered = [
    ...list.filter((t) => t.intent === 'approve'),
    ...list.filter((t) => t.intent === 'reject'),
    ...list.filter((t) => t.intent === 'neutral'),
  ]
  for (const t of ordered) {
    const label = t.name && t.endName && t.name !== t.endName ? `${t.name} → ${t.endName}` : t.endName || t.name
    const isSel = pendingPreview?.transitionId === t.id || selectedAction?.id === t.id
    const cls = [t.intent === 'approve' ? 'btn-approve' : t.intent === 'reject' ? 'btn-reject' : '', isSel ? 'selected' : ''].filter(Boolean).join(' ')
    const btn = el('button', label, cls)
    btn.type = 'button'
    btn.dataset.transitionId = t.id
    btn.dataset.intent = t.intent
    btn.disabled = busy
    btn.onclick = () => {
      selectedAction = t
      $('#approval-comment').placeholder =
        t.intent === 'reject'
          ? tr('请填写驳回/退回原因', 'Please enter rejection reason')
          : tr('可选：填写审批或流转意见', 'Optional: add an approval or transition comment')
      busy = true
      $('#issue-error').textContent = ''
      $('#issue-notice').textContent = ''
      renderApproval(d)
      send('preview-transition', {
        transitionId: t.id,
        comment: $('#approval-comment').value,
        alsoComment: $('#sync-comment').checked,
      })
    }
    actionsEl.append(btn)
  }
  renderPreview()
}

function renderPreview() {
  const box = $('#preview-box')
  box.replaceChildren()
  if (!pendingPreview) {
    box.hidden = true
    return
  }
  box.hidden = false
  const p = pendingPreview
  box.append(
    el('div', tr(`确认状态变更：${p.fromStatusName} → ${p.toStatusName}（${p.transitionName}）`, `Confirm transition: ${p.fromStatusName} → ${p.toStatusName} (${p.transitionName})`), 'flow'),
  )
  if (p.comment) {
    box.append(el('div', p.comment, 'preview-text'))
  } else if (p.intent === 'reject') {
    box.append(el('div', tr('提示：未填写驳回意见，建议在上方补充后重新点击动作按钮。', 'Tip: no rejection reason entered. Add one above and click the action again.'), 'muted'))
  }
  const row = el('div', '', 'bar')
  const okCls = p.intent === 'approve' ? 'btn-approve' : p.intent === 'reject' ? 'btn-reject' : 'primary'
  const ok = el('button', busy ? tr('提交中…', 'Submitting…') : tr('确认执行', 'Confirm'), okCls)
  ok.id = 'confirm-transition'
  ok.disabled = busy
  ok.onclick = () => {
    busy = true
    renderPreview()
    send('submit-transition', { ticket: p.ticket })
  }
  const cancel = el('button', tr('取消', 'Cancel'))
  cancel.id = 'cancel-transition'
  cancel.disabled = busy
  cancel.onclick = () => {
    pendingPreview = null
    send('discard-transition', { ticket: p.ticket })
    renderPreview()
  }
  row.append(ok, cancel)
  box.append(row)
}
function renderComments(comments, canWrite) {
  const list = comments || []
  $('#comments-heading').textContent = tr(`评论（${list.length}）`, `Comments (${list.length})`)
  $('#tab-comments').textContent = tr(`评论 (${list.length})`, `Comments (${list.length})`)
  const box = $('#comments-list')
  box.replaceChildren()
  if (!list.length) {
    box.append(el('p', tr('暂无评论。', 'No comments yet.'), 'muted'))
  } else {
    for (const c of list) {
      const item = el('div', '', 'comment-item')
      const head = el('div', '', 'comment-head')
      const initial = (c.author || '?').trim().slice(0, 1).toUpperCase()
      const stamp = [c.day, ago(c.createdAt)].filter(Boolean).join(' · ')
      head.append(el('span', initial, 'avatar'), el('strong', c.author || tr('未知', 'Unknown')), el('span', stamp, 'muted'))
      const body = el('div', '', 'prose')
      renderMarkdown(body, c.text)
      item.append(head, body)
      box.append(item)
    }
  }
  $('#composer').hidden = !canWrite
}

function renderAll(d) {
  detail = d
  renderHeader(d)
  renderDescription(d)
  renderSidebar(d)
  renderApproval(d)
  renderComments(d.comments, d.write)
  applyNarrowSection()
}

export function receive(event, value) {
  if (event === 'detail') {
    const opening = !detail
    busy = false
    $('#issue-loading').hidden = true
    selectedAction = null
    pendingPreview = null
    $('#issue-error').textContent = ''
    $('.detail-split').hidden = false
    $('#narrow-nav').hidden = false
    $('#issue-native').disabled = false
    $('#issue-web').disabled = false
    if (activeSection === 'approval' && !value.transitions?.length) activeSection = 'overview'
    renderAll(value)
    if (opening) {
      $('.detail-split').scrollTop = current.scroll || 0
      $('.detail-main').scrollTop = current.mainScroll || 0
      $('#side-col').scrollTop = current.sideScroll || 0
    }
    return
  }
  if (event === 'comments') {
    busy = false
    $('#comment-submit').disabled = false
    $('#comment-input').value = ''
    $('#comment-count').textContent = '0 / 60000'
    $('#issue-error').textContent = ''
    if (value?.notice) $('#issue-notice').textContent = value.notice
    if (detail) {
      detail.comments = value?.comments || []
      renderComments(detail.comments, detail.write)
    }
    return
  }
  if (event === 'preview') {
    busy = false
    pendingPreview = value
    if (detail) renderApproval(detail)
    return
  }
  if (event === 'discarded') {
    busy = false
    selectedAction = null
    pendingPreview = null
    if (detail) renderApproval(detail)
    return
  }
  if (event === 'drift') {
    busy = false
    selectedAction = null
    pendingPreview = null
    $('#warning').textContent = value?.message || ''
    if (value?.detail) renderAll(value.detail)
    return
  }
  if (event === 'transitioned') {
    busy = false
    selectedAction = null
    pendingPreview = null
    $('#issue-error').textContent = ''
    $('#issue-notice').textContent = value?.notice || ''
    $('#warning').textContent = value?.warning || ''
    $('#approval-comment').value = value?.commentDraft || ''
    if (value?.detail) renderAll(value.detail)
    return
  }
  if (event === 'notice') {
    busy = false
    $('#issue-notice').textContent = value?.text || ''
    return
  }
  if (event === 'error' || event === 'failure') {
    busy = false
    $('#issue-loading').hidden = true
    if (!detail) $('#title').textContent = tr('工作项加载失败', 'Could not load work item')
    $('#comment-submit').disabled = false
    if (detail) renderApproval(detail)
    $('#issue-error').textContent = value?.message || String(value || '')
    if (value?.code === 'need_comment') {
      pendingPreview = null
      renderPreview()
      $('#approval-comment').focus()
    }
  }
}
export function snapshot() {
  if (!detail) return current
  return {
    id: detail.id, activeSection, comment: $('#comment-input').value,
    approval: $('#approval-comment').value, sync: $('#sync-comment').checked,
    scroll: $('.detail-split').scrollTop, mainScroll: $('.detail-main').scrollTop, sideScroll: $('#side-col').scrollTop,
  }
}

export function load(entry) {
  current = entry
  detail = null
  activeSection = entry.activeSection || 'overview'
  selectedAction = null
  pendingPreview = null
  $('#comment-input').value = entry.comment || ''
  $('#comment-count').textContent = $('#comment-input').value.length + ' / 60000'
  $('#comment-submit').disabled = false
  $('#approval-comment').value = entry.approval || ''
  $('#sync-comment').checked = entry.sync ?? true
  applyLabels()
  $('.detail-split').hidden = true
  $('#issue-loading').hidden = false
  $('#narrow-nav').hidden = true
  $('#issue-native').disabled = true
  $('#issue-web').disabled = true
  $('#status-pill').textContent = ''
  $('#key-pill').hidden = true
  $('#meta-pills').replaceChildren()
  $('#assign-btn').hidden = true
  $('#start-btn').hidden = true
  $('#issue-error').textContent = ''
  $('#warning').textContent = ''
  $('#issue-notice').textContent = ''
  $('#title').textContent = tr('正在加载…', 'Loading…')
  send('load', { id: entry.id })
}

function submitComment() {
  const input = $('#comment-input')
  const text = input.value.trim()
  if (!text) return input.focus()
  busy = true
  $('#comment-submit').disabled = true
  $('#issue-error').textContent = ''
  $('#issue-notice').textContent = ''
  send('comment', { body: text })
}

$('#issue-reload').onclick = () => {
  if (!busy) load(snapshot())
}
$('#issue-native').onclick = () => send('open-native')
$('#issue-web').onclick = () => send('open-web')
$('#start-btn').onclick = () => send('start-session')
$('#assign-btn').onclick = () => {
  busy = true
  send('assign')
}
$('#comment-submit').onclick = submitComment
$('#comment-input').oninput = (e) => {
  $('#comment-count').textContent = `${e.target.value.length} / 60000`
}
$('#comment-input').onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault()
    submitComment()
  }
}
for (const btn of document.querySelectorAll('#narrow-nav button')) {
  btn.onclick = () => {
    activeSection = btn.dataset.section
    applyNarrowSection()
  }
}

function invalidatePreview() {
  if (!pendingPreview) return
  const ticket = pendingPreview.ticket
  pendingPreview = null
  send('discard-transition', { ticket })
  if (detail) renderApproval(detail)
}
$('#approval-comment').oninput = invalidatePreview
$('#sync-comment').onchange = invalidatePreview

export function setLocale(locale) {
  zh = locale === 'zh-CN'
  applyLabels()
  if (detail) renderAll(detail)
}
