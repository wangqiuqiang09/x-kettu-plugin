'use strict'
const host = typeof kettu === 'undefined' ? null : kettu
const zh = !host || host.locale === 'zh-CN'
const tr = (cn, en) => (zh ? cn : en)
const $ = (selector) => document.querySelector(selector)
const nav = createNavigation(host, tr, selectTab)
let generation = 0
let rendered = 0
let timer
let tabs = []
function node(tag, text, cls) {
  const el = document.createElement(tag)
  if (text) el.textContent = text
  if (cls) el.className = cls
  return el
}
function actionButton(action, row, label) {
  const button = node('button', label || action.label)
  button.title = button.ariaLabel = action.label
  button.onclick = () => host?.postMessage({ type: 'action', generation: rendered, action: action.id, row, ...nav.state() })
  return button
}
function renderRow(row) {
  const line = node('div', '', 'row')
  const [primary, ...more] = row.actions
  const open = actionButton(primary, row.id)
  open.className = 'copy'
  open.title = [row.title, row.subtitle].filter(Boolean).join('\n')
  open.ariaLabel = open.title
  const heading = node('div', '', 'heading')
  heading.append(node('span', row.title, 'title'))
  for (const badge of row.badges || []) heading.append(node('span', badge.text, 'badge ' + (badge.tone || 'neutral')))
  open.replaceChildren(heading)
  if (row.subtitle) open.append(node('div', row.subtitle, 'subtitle'))
  line.append(open)
  if (row.end) line.append(node('span', row.end, 'time'))
  for (const action of more) line.append(actionButton(action, row.id, action.id === 'browse' ? '↗' : '≡'))
  return line
}
function blockView(block) {
  if (block.type === 'notice') return node('div', block.text, 'message')
  if (block.type === 'buttons') {
    const bar = node('div', '', 'strip')
    for (const action of block.actions) bar.append(actionButton(action, '', (action.id === 'new' ? '＋ ' : '↗ ') + action.label))
    return bar
  }
  const card = node('div', '', 'card')
  if (block.title) card.append(node('h3', block.title))
  if (block.type === 'empty') card.append(node('div', block.description, 'empty'))
  if (block.type === 'list') {
    if (!block.rows.length) card.append(node('div', block.empty?.title, 'empty'))
    let group
    for (const row of block.rows) {
      if (row.group !== group) {
        group = row.group
        card.append(node('h3', block.groups.find((g) => g.id === group)?.title))
      }
      card.append(renderRow(row))
    }
  }
  return card
}
function selectTab(id) {
  const tab = tabs.find((item) => item.id === id)
  if (!tab) return
  for (const button of document.querySelectorAll('.tabs button')) button.setAttribute('aria-pressed', String(button.id === id))
  $('#list').replaceChildren(...tab.blocks.map(blockView))
}
function render(board) {
  const content = $('#content')
  content.replaceChildren()
  for (const block of board.blocks) {
    if (block.type !== 'tabs') {
      content.append(blockView(block))
      continue
    }
    tabs = block.tabs
    const bar = node('div', '', 'strip tabs')
    for (const tab of tabs) {
      const button = node('button', tab.label)
      button.id = tab.id
      button.onclick = () => nav.visit(tab.id)
      bar.append(button)
    }
    const list = node('div')
    list.id = 'list'
    content.append(bar, list)
    nav.start(tabs.map((tab) => tab.id))
  }
}
function load() {
  clearTimeout(timer)
  generation++
  $('#error').textContent = ''
  $('#status').textContent = rendered ? tr('正在刷新', 'Refreshing') : tr('正在加载', 'Loading')
  $('#loading').hidden = !!rendered
  $('#content').setAttribute('aria-busy', 'true')
  host?.postMessage({ type: 'load', generation })
}
function updateProjects(blocks) {
  const tab = tabs.find(item => item.id === 'projects')
  if (tab?.blocks[0]?.id !== 'loading-projects') return
  tab.blocks = blocks
  if ($('#projects').getAttribute('aria-pressed') === 'true') selectTab('projects')
}
function receive(message) {
  if (message.links) return nav.links(message.links)
  if (message.failure) {
    $('#error').textContent = message.failure
    return
  }
  if (message.generation !== generation) return
  if (message.projects) {
    if (rendered === generation) updateProjects(message.projects)
    return
  }
  if (message.scope) {
    $('#project').textContent = $('#project').title = message.scope
    $('#status').textContent = tr('同步列表', 'Loading lists')
    return
  }
  $('#loading').hidden = true
  $('#content').setAttribute('aria-busy', 'false')
  $('#status').textContent = ''
  if (message.error) {
    $('#error').textContent = message.error
    if (message.reset) {
      clearTimeout(timer)
      rendered = 0
      tabs = []
      $('#content').replaceChildren()
      $('#project').textContent = $('#project').title = 'GitLab'
    } else updateProjects([{ type: 'notice', text: message.error }])
    return
  }
  rendered = generation
  render(message.board)
  if (host && message.board.refreshSeconds) timer = setTimeout(load, message.board.refreshSeconds * 1000)
}
function theme({ mode }) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}
document.documentElement.lang = zh ? 'zh-CN' : 'en'
$('#loading').setAttribute('aria-label', tr('正在加载', 'Loading'))
$('#refresh').title = $('#refresh').ariaLabel = tr('刷新', 'Refresh')
$('#refresh').onclick = load
if (host) {
  theme(host.theme)
  host.onTheme(theme)
  host.onMessage(receive)
}
load()
