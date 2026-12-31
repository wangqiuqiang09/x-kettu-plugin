'use strict'
import { openCreator, receiveForm, resetCreator } from './creator.js'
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
let state = null
let activeTab = 'mine'
let scope = 'open'
let mineOnly = false
let subtype = ''
let sortBy = 'updated'
let serverSearch = null
let searching = false
let current
let created = false

const send = (type, args) => navigation.send(type, args)

const ICONS = { bug: '🐞', check: '✓', list: '☑', star: '★', flag: '⚑', tag: '•', user: '👤', folder: '▤' }
const TABS = [
  { id: 'mine', icon: 'user', cn: '指派给我', en: 'Yours' },
  { id: 'bugs', icon: 'bug', cn: '缺陷', en: 'Bugs' },
  { id: 'approvals', icon: 'check', cn: '审批', en: 'Approvals' },
  { id: 'tasks', icon: 'list', cn: '任务', en: 'Tasks' },
  { id: 'others', icon: 'star', cn: '需求与其他', en: 'Stories & Other' },
  { id: 'sprint', icon: 'flag', cn: '当前迭代', en: 'Sprint' },
  { id: 'all', icon: 'folder', cn: '全部', en: 'All' },
]

const sortSelect = $('#sort')
function applyLabels() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('#loading').setAttribute('aria-label', tr('正在加载', 'Loading'))
  $('#new-btn').textContent = tr('+ 新建工作项', '+ New work item')
  $('#native').textContent = tr('原生视图', 'Native view')
  $('#reload').title = tr('刷新', 'Refresh')
  $('#search').placeholder = tr('搜索编号/标题/负责人（回车查服务端）', 'Filter or press Enter to search ONES')
  $('#clear-search').textContent = tr('清除搜索', 'Clear search')
  $('#mine-only').textContent = tr('仅看我负责', 'Assigned to me')
  sortSelect.replaceChildren()
  for (const [val, cn, en] of [
    ['updated', '最近更新', 'Recently updated'],
    ['priority', '优先级', 'Priority'],
    ['due', '截止日期', 'Due date'],
  ]) {
    const opt = el('option', tr(cn, en))
    opt.value = val
    if (sortBy === val) opt.selected = true
    sortSelect.append(opt)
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
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function todayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function scopeMatches(item) {
  if (scope === 'all') return true
  if (scope === 'done') return item.stage === 'done'
  return item.stage !== 'done'
}

function itemsForTab(tabId) {
  if (!state?.configured) return []
  if (tabId === 'mine') return state.mine || []
  const all = (state.items || []).filter(scopeMatches)
  if (tabId === 'all') return all
  if (tabId === 'sprint') return state.sprint ? all.filter((one) => one.sprintId === state.sprint.id) : []
  return all.filter((one) => one.category === tabId)
}

function renderScopeButtons() {
  const box = $('#scope')
  box.replaceChildren()
  for (const [id, cn, en] of [
    ['open', '未完成', 'Open'],
    ['done', '已完成', 'Done'],
    ['all', '全部', 'All'],
  ]) {
    const btn = el('button', tr(cn, en), scope === id ? 'active' : '')
    btn.dataset.scope = id
    btn.onclick = () => {
      scope = id
      subtype = ''
      renderScopeButtons()
      renderTabs()
      renderList()
    }
    box.append(btn)
  }
}

function renderProjects() {
  const sel = $('#project')
  sel.replaceChildren()
  $('#state').textContent = state?.project?.identifier || 'ONES'
  if (!state?.configured || !state.projects?.length) {
    sel.hidden = true
    return
  }
  sel.hidden = false
  if (!state.projects.some((p) => p.id === state.project?.id)) {
    const pick = el('option', state.project?.name || tr('选择项目…', 'Pick a project…'))
    pick.value = state.project?.id || ''
    sel.append(pick)
  }
  for (const p of state.projects) {
    const label = [p.name, p.identifier ? `(${p.identifier})` : '', p.archived ? tr('[归档]', '[Archived]') : '']
      .filter(Boolean)
      .join(' ')
    const opt = el('option', label)
    opt.value = p.id
    if (state.project?.id === p.id) opt.selected = true
    sel.append(opt)
  }
}
function renderBranch() {
  const banner = $('#branch-banner')
  banner.replaceChildren()
  if (!state?.branchIssue) {
    banner.hidden = true
    return
  }
  const it = state.branchIssue
  banner.hidden = false
  banner.append(
    el('span', tr(`当前分支 ${state.branch}`, `Branch ${state.branch}`), 'pill info'),
    el('span', it.key, 'key-pill'),
    el('span', it.title, 'grow'),
  )
  const openBtn = el('button', tr('查看详情', 'Open'))
  openBtn.onclick = () => navigation.openIssue(it.id)
  const startBtn = el('button', tr('新建会话', 'Start session'))
  startBtn.onclick = () => send('start-session', { id: it.id })
  banner.append(openBtn, startBtn)
}

function visibleTabs() {
  if (!state?.configured) return []
  const hasProject = Boolean(state.project)
  const otherCount = hasProject ? itemsForTab('others').length : 0
  return TABS.filter((tab) => {
    if (tab.id === 'mine') return Boolean(state.write)
    if (!hasProject) return false
    if (tab.id === 'others') return otherCount > 0
    if (tab.id === 'sprint') return Boolean(state.sprint)
    return true
  })
}

function renderTabs() {
  const nav = $('#tabs')
  nav.replaceChildren()
  const tabs = visibleTabs()
  if (!tabs.some((t) => t.id === activeTab)) activeTab = tabs[0]?.id || 'mine'
  for (const tab of tabs) {
    const count = itemsForTab(tab.id).length
    const btn = el('button', '', tab.id === activeTab ? 'active' : '')
    btn.role = 'tab'
    btn.dataset.tab = tab.id
    btn.setAttribute('aria-selected', String(tab.id === activeTab))
    const label = tab.id === 'sprint' && state.sprint?.name ? state.sprint.name : tr(tab.cn, tab.en)
    btn.append(el('span', ICONS[tab.icon] || '•'), el('span', label), el('span', String(count), 'badge-count'))
    btn.onclick = () => {
      if (tab.id !== activeTab) {
        navigation.visit({ ...snapshot(), page: 'ones', activeTab: tab.id, subtype: '', query: '', scroll: 0 }, 'tab')
        return
      }
      subtype = ''
      searching = false
      serverSearch = null
      $('#clear-search').hidden = true
      renderTabs()
      renderList()
    }
    nav.append(btn)
  }
}

function pillTone(item) {
  if (item.stage === 'done') return 'success'
  if (item.approvalStatus || item.category === 'approvals') return 'warn'
  if (item.stage === 'doing') return 'info'
  return 'neutral'
}
function typeTone(item) {
  if (item.category === 'bugs') return 'danger'
  if (item.category === 'approvals') return 'warn'
  if (item.category === 'others') return 'purple'
  return 'neutral'
}
function renderRow(item) {
  const row = el('div', '', 'issue-row')
  row.dataset.id = item.id
  row.tabIndex = 0
  row.setAttribute('role', 'button')
  row.onclick = () => navigation.openIssue(item.id)
  row.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      navigation.openIssue(item.id)
    }
  }
  const main = el('div', '', 'issue-main')
  const top = el('div', '', 'issue-top')
  top.append(el('span', ICONS[item.icon] || '•'), el('span', item.key, 'key-pill'), el('span', item.title, 'issue-title'))
  const meta = el('div', '', 'issue-meta')
  meta.append(el('span', item.statusName, `pill ${pillTone(item)}`))
  if (item.type) meta.append(el('span', item.type, `pill ${typeTone(item)}`))
  if (item.priority) {
    const pTone = item.priorityRank >= 3 ? 'danger' : item.priorityRank === 2 ? 'warn' : 'neutral'
    meta.append(el('span', item.priority, `pill ${pTone}`))
  }
  if (item.severity) meta.append(el('span', item.severity, 'pill danger'))
  if (item.dueDate && item.stage !== 'done' && item.dueDate < todayIso()) {
    meta.append(el('span', tr(`逾期 ${item.dueDate}`, `Overdue ${item.dueDate}`), 'pill danger'))
  }
  if (activeTab === 'mine' && item.projectName) meta.append(el('span', item.projectName))
  main.append(top, meta)
  const right = el('div', '', 'task-right')
  right.append(el('span', item.assigneeName || tr('未分配', 'Nobody'), 'task-assignee'))
  if (item.updatedAt) right.append(el('span', ago(item.updatedAt), 'ago'))
  const actions = el('div', '', 'row-actions')
  const startBtn = el('button', tr('新建会话', 'Session'))
  startBtn.type = 'button'
  startBtn.title = tr('用此工作项新建会话', 'Start a session on this work item')
  startBtn.onclick = (e) => {
    e.stopPropagation()
    send('start-session', { id: item.id })
  }
  actions.append(startBtn)
  right.append(actions)
  row.append(main, right)
  return row
}

function renderSubtypes(baseItems) {
  const box = $('#subtypes')
  box.replaceChildren()
  if (serverSearch || activeTab === 'mine') {
    box.hidden = true
    return
  }
  const counts = new Map()
  for (const item of baseItems) {
    const t = item.type || tr('未分类', 'Other')
    counts.set(t, (counts.get(t) || 0) + 1)
  }
  if (counts.size <= 1) {
    box.hidden = true
    return
  }
  box.hidden = false
  const addChip = (value, label) => {
    const btn = el('button', label, `chip${subtype === value ? ' active' : ''}`)
    btn.onclick = () => {
      subtype = value
      renderSubtypes(baseItems)
      renderList()
    }
    box.append(btn)
  }
  addChip('', `${tr('全部类型', 'All types')} (${baseItems.length})`)
  for (const [name, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) addChip(name, `${name} (${n})`)
}
function renderList() {
  const listEl = $('#list')
  listEl.replaceChildren()
  const isMineTab = activeTab === 'mine'
  $('#scope').hidden = isMineTab && !serverSearch
  $('#mine-only').hidden = isMineTab || !state?.meId
  $('#mine-only').classList.toggle('active', mineOnly)
  const sprintMeta = $('#sprint-meta')
  if (activeTab === 'sprint' && state?.sprint && !serverSearch) {
    const allSprint = (state.items || []).filter((i) => i.sprintId === state.sprint.id)
    const doneSprint = allSprint.filter((i) => i.stage === 'done').length
    const span = [state.sprint.startDate, state.sprint.endDate].filter(Boolean).join(' – ')
    sprintMeta.textContent = [state.sprint.name, span, tr(`进度 ${doneSprint}/${allSprint.length}`, `Done ${doneSprint}/${allSprint.length}`)].filter(Boolean).join(' · ')
    sprintMeta.hidden = false
  } else sprintMeta.hidden = true

  const base = serverSearch ? serverSearch.items : itemsForTab(activeTab)
  renderSubtypes(base)
  const q = $('#search').value.trim().toLowerCase()
  let filtered = base.filter((item) => {
    if (mineOnly && !isMineTab && !item.isMine) return false
    if (subtype && (item.type || tr('未分类', 'Other')) !== subtype) return false
    if (!q || serverSearch) return true
    return [item.key, item.title, item.assigneeName, item.type, item.statusName, item.priority].some((f) => String(f || '').toLowerCase().includes(q))
  })
  filtered = filtered.slice().sort((a, b) => {
    if (sortBy === 'priority') return b.priorityRank - a.priorityRank || b.updatedAt - a.updatedAt
    if (sortBy === 'due') return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99') || b.updatedAt - a.updatedAt
    return b.updatedAt - a.updatedAt
  })
  $('#summary').textContent = serverSearch
    ? tr(`服务端搜索「${serverSearch.query}」: ${filtered.length} 条`, `Search "${serverSearch.query}": ${filtered.length}`)
    : tr(`共 ${filtered.length} 条`, `${filtered.length} items`)

  if (!filtered.length) {
    const empty = el('div', '', 'empty-state')
    empty.append(el('h2', searching ? tr('正在搜索…', 'Searching…') : tr('暂无匹配的工作项', 'No matching work items')))
    if (!state?.project && !isMineTab) empty.append(el('p', tr('请先在顶部下拉框选择一个项目。', 'Pick a project from the dropdown above.')))
    else if ($('#search').value || subtype || mineOnly || scope !== 'open' || serverSearch) {
      const reset = el('button', tr('重置筛选', 'Reset filters'))
      reset.type = 'button'
      reset.onclick = () => {
        $('#search').value = ''
        subtype = ''
        mineOnly = false
        scope = 'open'
        serverSearch = null
        $('#clear-search').hidden = true
        renderScopeButtons()
        renderTabs()
        renderList()
      }
      const actions = el('div', '', 'actions')
      actions.append(reset)
      empty.append(actions)
    }
    listEl.append(empty)
    return
  }
  if (isMineTab && !serverSearch) {
    for (const [grp, cn, en] of [
      ['approval', '待审批 / 评审', 'Pending approval'],
      ['doing', '进行中', 'In progress'],
      ['todo', '待办', 'To do'],
    ]) {
      const groupItems = filtered.filter((one) => one.mineGroup === grp)
      if (!groupItems.length) continue
      listEl.append(el('div', `${tr(cn, en)} (${groupItems.length})`, 'group-title'))
      const box = el('div', '', 'task-list')
      for (const one of groupItems) box.append(renderRow(one))
      listEl.append(box)
    }
    return
  }
  const box = el('div', '', 'task-list')
  for (const one of filtered) box.append(renderRow(one))
  listEl.append(box)
}
export function receive(event, value) {
  if (event === 'connection-changed') {
    load({ project: '' }, 'load')
    return
  }
  if (event.startsWith('form-')) {
    if (receiveForm(value)) {
      created = true
      load(snapshot(), 'load')
    }
    return
  }
  if (event === 'board') {
    state = value
    $('#loading').hidden = true
    $('#native').disabled = false
    $('#web').disabled = false
    $('#notice').textContent = created ? tr('已创建工作项', 'Work item created') : ''
    created = false
    searching = false
    serverSearch = null
    $('#clear-search').hidden = true
    $('#error').textContent = ''
    $('#warnings').textContent = (value.warnings || []).join('\n')
    if (!value.configured) {
      $('#main').hidden = true
      $('#tabs').replaceChildren()
      $('#project').hidden = true
      $('#new-btn').hidden = true
      const setup = $('#setup')
      setup.hidden = false
      setup.replaceChildren(el('h2', value.title || 'ONES'), el('p', value.description || ''))
      return
    }
    $('#setup').hidden = true
    $('#main').hidden = false
    $('#new-btn').hidden = !(value.write && value.project)
    renderProjects()
    renderBranch()
    renderScopeButtons()
    renderTabs()
    renderList()
    if (current.query) {
      searching = true
      send('server-search', { query: current.query, stage: scope })
    } else $('#list').scrollTop = current.scroll || 0
    return
  }
  if (event === 'search-results') {
    if (!searching || value.query !== $('#search').value.trim()) return
    searching = false
    serverSearch = value
    $('#clear-search').hidden = false
    renderList()
    $('#list').scrollTop = current.scroll || 0
    return
  }
  if (event === 'notice') $('#notice').textContent = value?.text || ''
  if (event === 'error' || event === 'failure') {
    searching = false
    $('#loading').hidden = true
    $('#notice').textContent = ''
    $('#error').textContent = value?.message || String(value || '')
  }
}

export function snapshot() {
  if (!state) return current
  return {
    project: state.project?.id || '', activeTab, subtype, scope, mineOnly, sortBy,
    search: $('#search').value, query: serverSearch?.query || '', scroll: $('#list').scrollTop,
  }
}

export function load(entry, type) {
  current = entry
  activeTab = entry.activeTab || 'mine'
  scope = entry.scope || 'open'
  subtype = entry.subtype || ''
  mineOnly = Boolean(entry.mineOnly)
  sortBy = entry.sortBy || 'updated'
  sortSelect.value = sortBy
  $('#search').value = entry.search || ''
  serverSearch = null
  searching = false
  $('#clear-search').hidden = true
  if (type === 'tab') {
    renderTabs()
    renderList()
    $('#list').scrollTop = 0
    return
  }
  resetCreator()
  state = null
  $('#tabs').replaceChildren()
  $('#list').replaceChildren()
  $('#setup').hidden = true
  $('#loading').hidden = false
  $('#main').hidden = true
  $('#branch-banner').hidden = true
  $('#new-btn').hidden = true
  $('#native').disabled = true
  $('#web').disabled = true
  $('#state').textContent = 'ONES'
  $('#warnings').textContent = ''
  $('#error').textContent = ''
  $('#notice').textContent = ''
  send(type, { project: entry.project })
}

$('#reload').onclick = () => load(snapshot(), 'load')
$('#native').onclick = () => send('open-native', state?.project?.id ? { project: state.project.id } : {})
$('#web').onclick = () => send('open-web')
$('#new-btn').onclick = () => state?.project?.id && openCreator(state.project, send, tr)
$('#project').onchange = (e) => {
  const id = e.target.value
  if (!id) return
  navigation.visit({ ...snapshot(), page: 'ones', project: id, subtype: '', query: '', scroll: 0 }, 'select-project')
}
$('#search').oninput = () => {
  searching = false
  if (serverSearch && serverSearch.query !== $('#search').value.trim()) {
    serverSearch = null
    $('#clear-search').hidden = true
  }
  renderList()
}
$('#search').onkeydown = (e) => {
  if (e.key === 'Enter' && $('#search').value.trim()) {
    searching = true
    current.scroll = 0
    $('#summary').textContent = tr('正在服务端搜索…', 'Searching ONES…')
    send('server-search', { query: $('#search').value.trim(), stage: scope })
  }
}
$('#clear-search').onclick = () => {
  $('#search').value = ''
  searching = false
  serverSearch = null
  $('#clear-search').hidden = true
  renderList()
}
$('#mine-only').onclick = () => {
  mineOnly = !mineOnly
  renderList()
}
sortSelect.onchange = () => {
  sortBy = sortSelect.value
  renderList()
}

export function setLocale(locale) {
  zh = locale === 'zh-CN'
  applyLabels()
  if (state?.configured) {
    renderProjects()
    renderBranch()
    renderScopeButtons()
    renderTabs()
    renderList()
  }
}
