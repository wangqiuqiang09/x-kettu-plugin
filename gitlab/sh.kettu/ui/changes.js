'use strict'
const host = typeof kettu === 'undefined' ? null : kettu
const zh = !host || host.locale === 'zh-CN'
const tr = (cn, en) => (zh ? cn : en)
const $ = (selector) => document.querySelector(selector)
const node = (tag, text = '', cls = '') => {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
const narrow = matchMedia('(max-width:720px)')
const tree = $('aside'),
  pane = $('article'),
  progress = $('#status')
let generation = 0,
  data,
  write,
  selected,
  editor,
  busy,
  parts,
  loaded,
  threads,
  anchors
const nav = createNavigation(host, tr, tab)
const send = (type, args = {}) => host?.postMessage({ type, generation, ...nav.state(), ...args })
const labels = {
  merge: ['检查并合并', 'Check and merge'],
  native: ['原生详情', 'Native details'],
  about: ['概览', 'Overview'],
  changes: ['变更', 'Changes'],
  discussions: ['讨论', 'Discussions'],
  review: ['回复 / 解决 / 重开', 'Reply / Resolve / Reopen'],
  fold: ['全部折叠', 'Collapse all'],
}
for (const [id, pair] of Object.entries(labels)) $('#' + id).textContent = tr(...pair)
for (const id of ['merge', 'native', 'web', 'review'])
  $('#' + id).onclick = () => {
    $('#' + id).disabled = true
    send(id)
    setTimeout(() => ($('#' + id).disabled = false), 1200)
  }
$('#search').placeholder = tr('搜索文件', 'Find file')
$('#reload').title = tr('刷新', 'Refresh')
$('#toggle').title = tr('文件树', 'File tree')
function tab(id) {
  for (const [key, target] of Object.entries({ about: '#overview', changes: 'main', discussions: '#threads' })) {
    $(target).hidden = key !== id
    $('#' + key).classList.toggle('active', key === id)
  }
}
const sections = ['changes', 'about', 'discussions']
nav.start(sections)
for (const id of sections) $('#' + id).onclick = () => nav.visit(id)
function resize() {
  tree.hidden = narrow.matches
}
resize()
narrow.addEventListener('change', resize)
$('#toggle').onclick = () => (tree.hidden = !tree.hidden)
function foldLabel() {
  $('#fold').textContent = pane.querySelector('details[open]')
    ? tr('全部折叠', 'Collapse all')
    : tr('全部展开', 'Expand all')
}
$('#fold').onclick = () => {
  const open = !pane.querySelector('details[open]')
  for (const file of pane.children) file.open = open
  foldLabel()
}
function stats(el, file) {
  if (file.added === null) el.append(node('small', '—'))
  else el.append(node('b', '+' + file.added, 'plus'), node('b', '−' + file.removed, 'minus'))
}
function locate(i) {
  selected = i
  tree.querySelector('.selected')?.classList.remove('selected')
  $('#file' + i)?.classList.add('selected')
  if (narrow.matches) tree.hidden = true
  const file = pane.children[i]
  file.open = true
  file.scrollIntoView({ block: 'start' })
}
function directory() {
  if (!data) return
  tree.replaceChildren()
  const query = $('#search').value.toLowerCase()
  const dirs = new Map()
  data.files.forEach((f, i) => {
    if (!f.path.toLowerCase().includes(query)) return
    const names = f.new_path.split('/')
    const name = names.pop()
    let parent = tree,
      path = ''
    for (const dir of names) {
      path += dir + '/'
      if (!dirs.has(path)) {
        const group = node('details')
        group.open = true
        group.append(node('summary', dir))
        parent.append(group)
        dirs.set(path, group)
      }
      parent = dirs.get(path)
    }
    const btn = node('button')
    btn.id = 'file' + i
    btn.title = f.path
    btn.classList.toggle('selected', i === selected)
    btn.append(node('span', name))
    stats(btn, f)
    btn.onclick = () => locate(i)
    parent.append(btn)
  })
  if (!tree.childElementCount) tree.textContent = tr('未找到文件', 'No matches')
}
$('#search').oninput = () => {
  tree.hidden = false
  directory()
}
function skeleton(kind, count) {
  const box = node('div', '', 'skeleton ' + kind)
  box.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < count; i++) box.append(node('i'))
  return box
}
function fileProgress() {
  const total = data.files.length
  progress.textContent = loaded < total ? tr('加载差异 ', 'Loading files ') + loaded + '/' + total : ''
  pane.setAttribute('aria-busy', String(loaded < total))
}
function index(value) {
  data = value
  pane.replaceChildren()
  $('#search').disabled = $('#fold').disabled = !data.files.length
  fileProgress()
  let add = 0,
    del = 0,
    known = 0
  data.files.forEach((f) => {
    if (f.added !== null) {
      add += f.added
      del += f.removed
      known++
    }
    const file = node('details'),
      head = node('summary')
    file.open = true
    file.ontoggle = foldLabel
    head.title = f.path
    head.append(node('span', f.path, 'path'), node('small', f.summary.split(' · ')[0]))
    stats(head, f)
    file.append(head, skeleton('code-lines', 3))
    pane.append(file)
  })
  const total = data.files.length
  $('#count').textContent = 'v' + data.version + ' · ' + total + tr(' 个文件', ' files')
  $('#changes').textContent = tr('变更 ', 'Changes ') + total
  $('#totals').textContent =
    known < total || data.overflow ? tr('部分统计 ', 'Partial ') + known + '/' + total + ' ' : ''
  if (known) stats($('#totals'), { added: add, removed: del })
  if (data.overflow)
    $('#error').textContent = tr(
      '列表可能不完整，已停用行内评论。请在 GitLab 查看。',
      'Partial list. Inline comments disabled. Check GitLab.',
    )
  if (!total) $('#count').textContent = tr('无可用变更', 'No changes available')
  directory()
}
function highlight(code, text) {
  const tokens =
    /\/\/.*|\/\*.*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|#\w+|\b(?:if|else|return|for|while|break|continue|case|switch|default|static|extern|inline|struct|enum|typedef|union|unsigned|signed|const|volatile|void|int|short|long|char|double|float|bool|sizeof|NULL|true|false|[a-zA-Z_]\w*_t|0x[\da-fA-F]+|\d+)\b/g
  let pos = 0
  for (const match of text.matchAll(tokens)) {
    const word = match[0]
    code.append(
      text.slice(pos, match.index),
      node('i', word, word.startsWith('/') ? 'comment' : /^["'\d]/.test(word) ? 'literal' : 'kw'),
    )
    pos = match.index + word.length
  }
  code.append(text.slice(pos))
}
function controls(preview) {
  const { box, input, file, line, key } = editor
  busy = false
  const ok = node('button', preview ? tr('确认提交', 'Submit') : tr('预览', 'Preview'), 'primary')
  const cancel = node('button', tr('取消', 'Cancel'))
  box.replaceChildren(preview ? node('div', input.value) : input, ok, cancel)
  cancel.onclick = () => {
    if (key) send('discard', { key })
    box.remove()
    editor = null
  }
  ok.onclick = () => {
    if (!input.value.trim()) return input.focus()
    busy = ok.disabled = cancel.disabled = input.readOnly = true
    send(preview ? 'submit' : 'preview', { file, line, key, body: input.value, version: data.version, refs: data.refs })
  }
}
function edit(anchor, file, line) {
  if (editor) return editor.box.scrollIntoView({ block: 'center' })
  const box = node('div', '', 'editor'),
    input = node('textarea')
  input.rows = 3
  input.maxLength = 2000
  input.placeholder = tr('输入评审意见', 'Write a comment')
  anchor.prepend(box)
  editor = { box, input, file, line }
  controls(false)
  input.focus()
}
function coord(oldPath, newPath, oldLine, newLine) {
  return JSON.stringify([oldPath, newPath, oldLine, newLine])
}
function rows({ file, rows }) {
  const target = pane.children[file],
    meta = data.files[file]
  target.lastChild.remove()
  if (!rows.length) target.append(node('div', meta.summary, 'range'))
  const grid = node('div', '', 'grid')
  target.append(grid)
  let header
  rows.forEach((r, line) => {
    if (header !== r.header) {
      header = r.header
      grid.append(node('div', '⋯  ' + header, 'range'))
    }
    const sign = r.text[0],
      code = node('code'),
      anchor = node('div')
    const row = node('div', '', 'line ' + (sign === '+' ? 'add' : sign === '-' ? 'del' : ''))
    row.append(node('span', r.old_line), node('span', r.new_line), node('b', sign), code)
    highlight(code, r.text.slice(1))
    if (write && !data.overflow) {
      row.dataset.edit = line
      row.onclick = () => edit(anchor, file, line)
    }
    grid.append(row)
    if (r.noNewline) grid.append(node('small', tr('文件末尾无换行符', 'No newline at end of file')))
    grid.append(anchor)
    anchors.set(coord(meta.old_path, meta.new_path, r.old_line, r.new_line), anchor)
  })
  loaded++
  fileProgress()
}
function discussion(t) {
  const note = node('div', '', 'note')
  for (const n of t.notes) note.append(node('b', n.author + (n.resolved ? ' ✓' : '')), node('div', n.body))
  $('#notes').append(note)
  const p = t.notes[0]?.position
  if (p && data && [p.base_sha, p.start_sha, p.head_sha].join('-') === data.refs)
    anchors.get(coord(p.old_path, p.new_path, p.old_line, p.new_line))?.append(note.cloneNode(true))
  $('#discussions').textContent = tr('讨论 ', 'Discussions ') + ++threads
}
function receive(event, value) {
  if (event === 'info') {
    progress.textContent = tr('加载文件列表', 'Loading files')
    write = value.write
    $('#state').textContent = value.state
    $('#title').textContent = value.id + '  ' + value.title
    $('#branches').textContent = value.branches
    $('#merge').hidden = !value.open
    $('#blocked').textContent = value.blockers?.join(' · ') || ''
    $('#overview').textContent = [
      value.description,
      value.pipeline,
      ...(value.fields || []).map((f) => f.label + '  ' + f.value),
    ]
      .filter(Boolean)
      .join('\n\n')
  }
  if (event === 'index') index(value)
  if (event === 'rows') rows(value)
  if (event === 'threads') value.forEach(discussion)
  if (event === 'complete' || event === 'error') {
    $('#loadingNotes').hidden = true
    $('#discussions').removeAttribute('aria-busy')
  }
  if (event === 'preview' && editor) {
    editor.key = value
    controls(true)
  }
  if (event === 'submit') {
    busy = false
    load()
  }
  if (event === 'error' || event === 'diffError') {
    progress.textContent = ''
    pane.setAttribute('aria-busy', 'false')
    if (!data) {
      tree.replaceChildren()
      pane.replaceChildren()
    }
    for (const el of pane.querySelectorAll('.skeleton')) el.replaceWith(node('div', tr('加载失败', 'Load failed'), 'range'))
  }
  if (event === 'error' || event === 'diffError' || event === 'failure') {
    $('#error').textContent = value
    if (busy && editor) {
      editor.input.readOnly = false
      controls(!!editor.key)
    }
  }
}
function load() {
  if (busy) return
  generation++
  parts = new Map()
  anchors = new Map()
  data = editor = null
  selected = threads = loaded = 0
  for (const el of [tree, pane, $('#notes'), $('#error'), $('#totals'), $('#blocked'), $('#overview')])
    el.replaceChildren()
  $('#state').textContent = $('#branches').textContent = ''
  $('#title').textContent = host?.params.id || 'GitLab'
  $('#changes').textContent = tr('变更', 'Changes')
  $('#merge').hidden = true
  $('#count').textContent = ''
  $('#search').disabled = $('#fold').disabled = true
  progress.textContent = tr('加载合并请求', 'Loading merge request')
  pane.setAttribute('aria-busy', 'true')
  tree.append(skeleton('paths', 12))
  pane.append(skeleton('code-lines sheet', 9), skeleton('code-lines sheet', 6))
  $('#loadingNotes').textContent = tr('加载讨论…', 'Loading discussions…')
  $('#loadingNotes').hidden = false
  $('#discussions').setAttribute('aria-busy', 'true')
  $('#discussions').textContent = tr('讨论', 'Discussions')
  send('load')
}
$('#reload').onclick = load
function theme({ mode }) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}
if (host) {
  theme(host.theme)
  host.onTheme(theme)
  host.onMessage((m) => {
    if (m.links) return nav.links(m.links)
    if (m.failure) return receive('failure', m.failure)
    if (m.generation !== generation) return
    const text = (parts.get(m.event) || '') + m.part
    if (!m.end) return parts.set(m.event, text)
    parts.delete(m.event)
    receive(m.event, JSON.parse(text))
  })
}
load()
