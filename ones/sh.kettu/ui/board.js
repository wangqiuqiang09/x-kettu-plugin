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
let state = null
let activeTab = 'mine'
let stageFilter = 'open'
let onlyMine = false
let subtypeFilter = ''
let sortBy = 'updated'
let parts = new Map()
const send = (type, args = {}) => host?.postMessage({ type, generation, ...args })

function ago(ms) {
  if (!ms || !Number.isFinite(ms)) return ''
  const diff = Math.max(0, Date.now() - ms)
  const min = Math.floor(diff / 60000)
  if (min < 1) return tr('刚刚', 'just now')
  if (min < 60) return tr(`${min} 分钟前`, `${min}m ago`)
  const hr = Math.floor(min / 60)
  if (hr < 24) return tr(`${hr} 小时前`, `${hr}h ago`)
  const day = Math.floor(hr / 24)
  if (day < 30) return tr(`${day} 天前`, `${day}d ago`)
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function priorityRank(name) {
  const s = String(name || '').toLowerCase()
  if (/紧急|最高|urgent|blocker|p0/.test(s)) return 0
  if (/高|high|p1/.test(s)) return 1
  if (/中|medium|normal|p2/.test(s)) return 2
  if (/低|low|p3/.test(s)) return 3
  return 4
}
function priorityTone(name) {
  const r = priorityRank(name)
  return r <= 1 ? 'danger' : r === 2 ? 'warning' : 'outline'
}
function severityTone(name) {
  const s = String(name || '').toLowerCase()
  if (/致命|严重|critical|blocker|^[ab]/.test(s)) return 'danger'
  if (/一般|normal|^c/.test(s)) return 'warning'
  return 'outline'
}
function statusTone(item) {
  if (item.stage === 'done') return 'success'
  if (item.approvalStatus) return 'warning'
  if (item.stage === 'doing') return 'info'
  return 'outline'
}
function applyLabels() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('#new-btn').textContent = tr('+ 新建工作项', '+ New item')
  $('#native').textContent = tr('原生视图', 'Native view')
  $('#reload').title = tr('刷新', 'Refresh')
  $('#search').placeholder = tr('筛选编号、标题、负责人（回车全量搜索）', 'Filter ID, title, assignee (Enter to search)')
  $('#only-mine').textContent = tr('仅看我负责', 'Assigned to me')
  const stageBtns = document.querySelectorAll('#stage button')
  stageBtns[0].textContent = tr('未完成', 'Open')
  stageBtns[1].textContent = tr('已完成', 'Done')
  stageBtns[2].textContent = tr('全部', 'All')
  const opts = $('#sort').options
  opts[0].textContent = tr('最近更新', 'Recently updated')
  opts[1].textContent = tr('优先级', 'Priority')
  opts[2].textContent = tr('截止日期', 'Due date')
}
function tabDefs() {
  if (!state) return []
  const items = state.projectItems || []
  const byCat = (cat) => items.filter((it) => it.category === cat)
  const list = []
  if (state.hasToken) list.push({ id: 'mine', label: tr('指派给我', 'Yours'), items: state.mineItems || [] })
  if (state.project) {
    list.push({ id: 'bugs', label: tr('缺陷', 'Bugs'), items: byCat('bugs') })
    list.push({ id: 'approvals', label: tr('审批', 'Approvals'), items: byCat('approvals') })
    list.push({ id: 'tasks', label: tr('任务', 'Tasks'), items: byCat('tasks') })
    const others = byCat('others')
    if (others.length) list.push({ id: 'others', label: tr('需求与其他', 'Stories & Other'), items: others })
    if (state.sprint) list.push({ id: 'sprint', label: state.sprint.name, items: state.sprintItems || [] })
    list.push({ id: 'all', label: tr('全部', 'All'), items })
  }
  return list
}
function matchStage(item) {
  if (stageFilter === 'all') return true
  return stageFilter === 'done' ? item.stage === 'done' : item.stage !== 'done'
}
function filtered(items) {
  const q = $('#search').value.trim().toLowerCase()
  return items
    .filter((it) => {
      if (activeTab !== 'mine' && !matchStage(it)) return false
      if (onlyMine && state?.meId && it.assigneeId !== state.meId) return false
      if (subtypeFilter && it.type !== subtypeFilter) return false
      if (!q) return true
      const hay = [it.key, it.title, it.type, it.status, it.assignee, it.priority, it.severity].filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || (b.updatedAt || 0) - (a.updatedAt || 0)
      if (sortBy === 'due') return (a.due || '9999-99-99').localeCompare(b.due || '9999-99-99') || (b.updatedAt || 0) - (a.updatedAt || 0)
      return (b.updatedAt || 0) - (a.updatedAt || 0)
    })
}
function renderHeader() {
  const sel = $('#project')
  sel.replaceChildren()
  const projects = state?.projects || []
  const placeholder = node('option', projects.length ? tr('选择项目…', 'Pick a project…') : tr('暂无项目', 'No projects'))
  placeholder.value = ''
  sel.append(placeholder)
  for (const p of projects) {
    const opt = node('option', p.identifier ? `${p.name} (${p.identifier})` : p.name)
    opt.value = p.id
    if (state?.project?.id === p.id) opt.selected = true
    sel.append(opt)
  }
  $('#new-btn').hidden = !(state?.project && state?.hasToken)
  $('#state').textContent = state?.project?.identifier || 'ONES'
  $('#branch').replaceChildren()
  if (state?.branchIssue) {
    const b = state.branchIssue
    const tag = node('span', tr(`当前分支 ${state.branch || ''}`, `Branch ${state.branch || ''}`), 'pill info')
    const key = node('span', b.key || b.id, 'key-code')
    const title = node('span', b.title, 'grow')
    const open = node('button', tr('查看详情', 'Open'), 'primary')
    open.onclick = () => send('open-issue', { id: b.id })
    const start = node('button', tr('新建会话', 'Start session'))
    start.onclick = () => send('start', { id: b.id })
    $('#branch').append(tag, key, title, open, start)
  }
}
function renderRow(item) {
  const row = node('div', '', 'task-row')
  row.tabIndex = 0
  row.setAttribute('role', 'button')
  const open = () => send('open-issue', { id: item.id })
  row.onclick = open
  row.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }
  const main = node('div', '', 'task-main')
  const head = node('div', '', 'task-head')
  if (item.key) head.append(node('span', item.key, 'key-code'))
  head.append(node('span', item.title || item.id, 'task-title'))
  const meta = node('div', '', 'task-meta')
  meta.append(node('span', item.status || tr('未知', 'Unknown'), 'pill ' + statusTone(item)))
  if (item.type) meta.append(node('span', item.type, 'pill ' + (item.category === 'bugs' ? 'danger' : item.category === 'approvals' ? 'warning' : item.category === 'others' ? 'purple' : 'outline')))
  if (item.priority) meta.append(node('span', item.priority, 'pill ' + priorityTone(item.priority)))
  if (item.severity) meta.append(node('span', item.severity, 'pill ' + severityTone(item.severity)))
  if (item.due) meta.append(node('span', tr('截止 ', 'Due ') + item.due))
  main.append(head, meta)
  const right = node('div', '', 'task-right')
  right.append(node('span', item.assignee || tr('未分配', 'Nobody'), 'task-assignee'))
  if (item.updatedAt) right.append(node('span', ago(item.updatedAt), 'ago'))
  const actions = node('div', '', 'row-actions')
  const startBtn = node('button', tr('新建会话', 'Session'))
  startBtn.type = 'button'
  startBtn.onclick = (e) => {
    e.stopPropagation()
    send('start', { id: item.id })
  }
  actions.append(startBtn)
  right.append(actions)
  row.append(main, right)
  return row
}
function renderList(tab) {
  const wrap = $('#content')
  wrap.replaceChildren()
  if (state?.needsSetup) {
    const box = node('div', '', 'empty-box')
    box.append(node('strong', tr('连接你的 ONES', 'Connect your ONES')), node('div', tr('在插件设置里填写 ONES 的地址和 API 密钥。', 'Enter the address of your ONES and an API key in the settings.')))
    wrap.append(box)
    return
  }
  if (!tab) {
    const box = node('div', '', 'empty-box')
    box.append(node('strong', tr('请选择一个项目', 'Pick a project')), node('div', tr('在顶部下拉框中选择项目，查看该项目下的缺陷、审批与任务。', 'Select a project above to browse its bugs, approvals, and tasks.')))
    wrap.append(box)
    return
  }
  const items = filtered(tab.items)
  $('#count').textContent = tr(`${items.length} 条`, `${items.length} items`) + (tab.id === 'sprint' && state?.sprint?.range ? ` · ${state.sprint.range}` : '')
  if (!items.length) {
    const box = node('div', '', 'empty-box')
    box.append(node('strong', tr('暂无匹配的工作项', 'No matching work items')))
    if ($('#search').value || subtypeFilter || onlyMine || stageFilter !== 'open') {
      const reset = node('button', tr('重置筛选', 'Reset filters'))
      reset.onclick = () => {
        $('#search').value = ''
        subtypeFilter = ''
        onlyMine = false
        stageFilter = 'open'
        render()
      }
      const act = node('div', '', 'actions')
      act.append(reset)
      box.append(act)
    }
    wrap.append(box)
    return
  }
  if (tab.id === 'mine') {
    const groups = [
      { key: 'approval', label: tr('待审批 / 评审', 'Pending approval / review'), list: items.filter((it) => it.category === 'approvals' || it.approvalStatus) },
      { key: 'doing', label: tr('进行中', 'In progress'), list: items.filter((it) => !(it.category === 'approvals' || it.approvalStatus) && it.stage === 'doing') },
      { key: 'todo', label: tr('待办', 'To do'), list: items.filter((it) => !(it.category === 'approvals' || it.approvalStatus) && it.stage !== 'doing') },
    ].filter((g) => g.list.length)
    for (const g of groups) {
      wrap.append(node('div', `${g.label} (${g.list.length})`, 'group-head'))
      const box = node('div', '', 'task-list')
      for (const it of g.list) box.append(renderRow(it))
      wrap.append(box)
    }
    return
  }
  const box = node('div', '', 'task-list')
  for (const it of items) box.append(renderRow(it))
  wrap.append(box)
}
function renderSubtypes(tab) {
  const bar = $('#subtypes')
  bar.replaceChildren()
  if (!tab || tab.id === 'mine') {
    bar.hidden = true
    return
  }
  const types = [...new Set(tab.items.filter(matchStage).map((it) => it.type).filter(Boolean))]
  if (types.length <= 1) {
    subtypeFilter = ''
    bar.hidden = true
    return
  }
  if (subtypeFilter && !types.includes(subtypeFilter)) subtypeFilter = ''
  bar.hidden = false
  const mk = (label, value) => {
    const b = node('button', label, 'chip' + (subtypeFilter === value ? ' active' : ''))
    b.type = 'button'
    b.onclick = () => {
      subtypeFilter = value
      render()
    }
    return b
  }
  bar.append(mk(tr('全部类型', 'All types'), ''), ...types.map((t) => mk(t, t)))
}
function render() {
  applyLabels()
  renderHeader()
  const tabs = tabDefs()
  if (!tabs.some((t) => t.id === activeTab)) activeTab = tabs[0]?.id || ''
  const nav = $('#tabs')
  nav.replaceChildren()
  for (const t of tabs) {
    const btn = node('button', '', t.id === activeTab ? 'active' : '')
    btn.type = 'button'
    btn.setAttribute('role', 'tab')
    btn.setAttribute('aria-selected', String(t.id === activeTab))
    const visibleCount = t.id === 'mine' ? t.items.length : t.items.filter(matchStage).length
    btn.append(node('span', t.label), node('span', String(visibleCount), 'tab-count'))
    btn.onclick = () => {
      activeTab = t.id
      subtypeFilter = ''
      render()
    }
    nav.append(btn)
  }
  document.querySelectorAll('#stage button').forEach((b) => b.classList.toggle('active', b.dataset.stage === stageFilter))
  $('#only-mine').classList.toggle('selected', onlyMine)
  $('#only-mine').hidden = !state?.meId || activeTab === 'mine'
  $('#stage').hidden = activeTab === 'mine'
  const currentTab = tabs.find((t) => t.id === activeTab) || null
  renderSubtypes(currentTab)
  renderList(currentTab)
}
function receive(event, value) {
  if (event === 'board') {
    state = value
    $('#error').textContent = value.warning || ''
    render()
  }
  if (event === 'notice') {
    $('#notice').className = value?.warn ? 'warn' : ''
    $('#notice').textContent = typeof value === 'string' ? value : value?.text || ''
  }
  if (event === 'error' || event === 'failure') {
    $('#error').textContent = String(value || '')
    if (!state) $('#count').textContent = '—'
  }
}
function load() {
  generation++
  parts = new Map()
  $('#error').textContent = ''
  $('#notice').textContent = ''
  $('#count').textContent = tr('正在加载…', 'Loading…')
  send('load')
}
$('#reload').onclick = load
$('#native').onclick = () => send('native')
$('#web').onclick = () => send('web')
$('#new-btn').onclick = () => send('new-issue', { project: state?.project?.id || '' })
$('#project').onchange = (e) => {
  if (e.target.value) send('switch-project', { project: e.target.value })
}
$('#search').oninput = () => render()
$('#search').onkeydown = (e) => {
  if (e.key === 'Enter' && $('#search').value.trim()) send('search-server', { query: $('#search').value.trim() })
}
document.querySelectorAll('#stage button').forEach((b) => {
  b.onclick = () => {
    stageFilter = b.dataset.stage
    render()
  }
})
$('#only-mine').onclick = () => {
  onlyMine = !onlyMine
  render()
}
$('#sort').onchange = (e) => {
  sortBy = e.target.value
  render()
}
function theme({ mode }) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}
if (host) {
  theme(host.theme)
  host.onTheme(theme)
  host.onLocale((loc) => {
    zh = loc === 'zh-CN'
    render()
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
