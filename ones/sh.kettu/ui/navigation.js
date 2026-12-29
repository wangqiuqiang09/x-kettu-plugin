import * as board from './board.js'
import * as issue from './issue.js'

const host = typeof kettu === 'undefined' ? null : kettu
const pages = { ones: board, issue }
const entries = [{ page: 'ones', project: host?.params?.project }]
const back = document.querySelector('#back')
const forward = document.querySelector('#forward')
const controls = document.querySelector('#history')
const parts = new Map()
let index = 0
let generation = 0

function updateButtons() {
  back.disabled = index === 0 || issue.busy
  forward.disabled = index === entries.length - 1 || issue.busy
}

function send(type, args) {
  if (type === 'load' || type === 'select-project') {
    generation++
    parts.clear()
  }
  host?.postMessage({ type, generation, page: entries[index].page, ...args })
  updateButtons()
}

function show(type) {
  const entry = entries[index]
  for (const name of Object.keys(pages)) {
    const root = document.getElementById(name + '-page')
    root.hidden = name !== entry.page
    if (!root.hidden) root.querySelector('header .bar').prepend(controls)
  }
  pages[entry.page].load(entry, type)
  updateButtons()
}

function save() {
  const entry = entries[index]
  Object.assign(entry, pages[entry.page].snapshot())
}

function visit(entry, type) {
  if (issue.busy) return
  save()
  entries.splice(index + 1, entries.length, entry)
  index++
  show(type)
}

function openIssue(id) {
  if (id && id !== entries[index].id) visit({ page: 'issue', id }, 'load')
}

function move(step) {
  if (issue.busy || !entries[index + step]) return
  save()
  index += step
  show('load')
}

back.onclick = () => move(-1)
forward.onclick = () => move(1)

function setLocale(locale) {
  const zh = locale === 'zh-CN'
  controls.setAttribute('aria-label', zh ? '页面导航' : 'Page navigation')
  for (const button of [back, forward]) {
    const title = button === back ? (zh ? '后退' : 'Back') : (zh ? '前进' : 'Forward')
    button.title = title
    button.setAttribute('aria-label', title)
  }
  board.setLocale(locale)
  issue.setLocale(locale)
}

function theme({ mode }) {
  document.documentElement.classList.toggle('dark', mode === 'dark')
}

board.connect({ send, openIssue, visit })
issue.connect({ send, openIssue })
if (host) {
  theme(host.theme)
  host.onTheme(theme)
  setLocale(host.locale)
  host.onLocale?.(setLocale)
  host.onMessage((message) => {
    if (message.generation !== generation) return
    const { event, part, end } = message
    const text = (parts.get(event) || '') + part
    if (!end) return parts.set(event, text)
    parts.delete(event)
    const value = JSON.parse(text)
    if (event === 'detail' && index === 1 && entries[0].project === undefined && value.projectId) {
      entries[0].project = value.projectId
    }
    pages[entries[index].page].receive(event, value)
    updateButtons()
  })
  if (host.view === 'issue') {
    entries.push({ page: 'issue', project: undefined, id: host.params.id })
    index++
  }
}
show('load')
