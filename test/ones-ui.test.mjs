import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { load } from '../test-support/load.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')

const HOST = 'https://northwind.ones.ai'
const TEAM = '2oF4mAeA'
const SHOP = '9BUysSgA7kM2pQ4e'
const KEY = 'secret-key'
const ANN = { id: '9BUysSgA', name: 'Ann Lee' }
const BOB = { id: 'Bv2kDd7E', name: 'Bob Wu' }
const ST_NEW = { id: 'st000001', name: '新建', category: 'to_do' }
const ST_REVIEW = { id: 'st000002', name: '待审批', category: 'in_progress' }
const ST_DOING = { id: 'st000003', name: '开发中', category: 'in_progress' }
const ST_DONE = { id: 'st000004', name: '审批通过', category: 'done' }
const ST_REJECT = { id: 'st000005', name: '已驳回', category: 'to_do' }
const STATUSES = [ST_NEW, ST_REVIEW, ST_DOING, ST_DONE, ST_REJECT]
const PROJECTS = [{ id: SHOP, name: 'Shop', identifier: 'SHOP', isArchive: false }]
const WAYS = [
  { id: 'wfApprove', name: '审批通过', start: ST_REVIEW.id, end: ST_DONE.id },
  { id: 'wfReject', name: '驳回', start: ST_REVIEW.id, end: ST_REJECT.id },
  { id: 'wfStart', name: '开始处理', start: ST_NEW.id, end: ST_DOING.id },
]
const idOf = (n) => `9BUysSgAWenQfX${String(n).padStart(2, '0')}`

function makeIssue(n, more = {}) {
  return {
    id: idOf(n),
    number: n,
    title: `Work item ${n}`,
    description: '<!doctype html><p>Hello <b>world</b></p>',
    status: ST_NEW,
    issueType: { id: 't1', name: '开发任务' },
    priority: { id: 'p1', name: '高' },
    assignee: ANN,
    creator: BOB,
    project: { id: SHOP, name: 'Shop' },
    sprint: { id: 'spr1', name: 'Sprint 9' },
    createTime: 1799000000123456,
    serverUpdateStamp: 1799000000654321,
    fieldValues: [{ fieldID: '7oei8xa2', value: '8C2GVyS5RCNuJHx8' }],
    ...more,
  }
}

function fakeServer({ needComment = false, failCommentPost = false, workflowAddsComment = false, extraComments = 0 } = {}) {
  const issues = new Map([
    [idOf(1), makeIssue(1, { title: 'Crash on save', issueType: { id: 'b1', name: '缺陷' }, status: ST_DOING })],
    [idOf(2), makeIssue(2, { title: 'Release review', issueType: { id: 'a1', name: '评审任务' }, status: ST_REVIEW })],
    [idOf(3), makeIssue(3, { title: 'Pending submit task', issueType: { id: 't1', name: '开发任务' }, status: { id: 'st000006', name: '待提交', category: 'to_do' } })],
    [idOf(4), makeIssue(4, { title: 'Build API', issueType: { id: 't1', name: '开发任务' }, status: ST_DOING })],
    [idOf(5), makeIssue(5, { title: 'Trial ledger', issueType: { id: 'o1', name: '试产台账' }, status: ST_NEW, assignee: BOB })],
    [idOf(6), makeIssue(6, { title: 'Closed bug', issueType: { id: 'b2', name: '来源问题' }, status: ST_DONE })],
  ])
  const commentsByIssue = new Map()
  const baseComments = Array.from({ length: 2 + extraComments }, (_, i) => ({
    id: `c_${i + 1}`,
    createTime: 1799100000000000 + i * 1000000,
    owner: i % 2 ? BOB : ANN,
    text: `Comment #${i + 1}`,
  }))
  commentsByIssue.set(idOf(2), structuredClone(baseComments))
  const store = { issues, commentsByIssue, movedBodies: [], commentPosts: [] }
  return { store, answer: makeAnswer(store, { needComment, failCommentPost, workflowAddsComment }) }
}
function makeAnswer(store, opts) {
  const ok = (data) => ({ status: 200, body: { result: 'SUCCESS', data } })
  const bad = (errorCode, errorMsg, status = 400) => ({ status, body: { result: 'FAIL', errorCode, errorMsg } })
  return ({ method, url, body }) => {
    const { pathname, searchParams } = new URL(url)
    const p = pathname.replace(/^.*\/openapi\/v2/, '')
    if (pathname === '/oauth2/introspect') return { status: 200, body: { active: true, sub: ANN.id } }
    if (p === '/account/teams') return ok({ teams: [{ id: TEAM, name: 'Team 1' }] })
    if (p === '/system/endpoints') return ok({ universal_endpoint: `${HOST}/` })
    if (p === '/project/projects') return ok({ list: PROJECTS, pageInfo: { hasNextPage: false, endCursor: '0' } })
    if (p === `/project/projects/${SHOP}/sprints`) return ok({ list: [{ id: 'spr1', name: 'Sprint 9', startDate: '2026-12-01', endDate: '2026-12-31', currentStage: { id: 's', name: 'Go' } }] })
    if (p === '/project/issueStatuses') return ok({ list: STATUSES })
    if (p === '/project/issueTypes') return ok({ list: [] })
    if (p === '/project/issueFields') return ok({ list: [] })
    if (p === '/account/users/search') return ok({ list: [ANN, BOB] })
    if (p === '/onesql/query') return { status: 404, body: 'no' }
    if (p === '/project/issues' && method === 'GET') {
      const list = [...store.issues.values()]
      return ok({ list: structuredClone(list), pageInfo: { hasNextPage: false, endCursor: String(list.length - 1), startCursor: '0', totalCount: list.length } })
    }
    const one = /^\/project\/issues\/([0-9A-Za-z]{16})$/.exec(p)
    if (one) {
      const found = store.issues.get(one[1])
      if (!found) return bad('NotFound', 'Not found', 404)
      if (searchParams.get('action') === 'executableWorkflow') return ok(WAYS.filter((w) => w.start === found.status.id))
      if (method === 'POST') {
        if (opts.needComment && !body.comment?.length) return bad('MissingParameter', 'MissingParameter workflow comment')
        store.movedBodies.push(body)
        const way = WAYS.find((w) => w.id === body.id)
        if (way) found.status = STATUSES.find((s) => s.id === way.end)
        if (opts.workflowAddsComment && body.comment?.[0]?.text) {
          const list = store.commentsByIssue.get(found.id) ?? []
          list.push({ id: `wf_c_${list.length + 1}`, createTime: 1799900000000000, owner: ANN, text: body.comment[0].text })
          store.commentsByIssue.set(found.id, list)
        }
        return { status: 200, body: { result: 'SUCCESS' } }
      }
      if (method === 'PUT') {
        if (body.assignee) found.assignee = ANN
        return ok(found)
      }
      return ok(structuredClone(found))
    }
    const cm = /^\/project\/issues\/([0-9A-Za-z]{16})\/comments$/.exec(p)
    if (cm) {
      const list = store.commentsByIssue.get(cm[1]) ?? []
      if (method === 'POST') {
        if (opts.failCommentPost) return bad('InternalError', 'Comment store unavailable', 500)
        store.commentPosts.push(body)
        list.push({ id: `c_new_${list.length + 1}`, createTime: 1799950000000000, owner: ANN, text: body.text })
        store.commentsByIssue.set(cm[1], list)
        return { status: 200, body: { result: 'SUCCESS' } }
      }
      const start = searchParams.get('cursor') ? Number(searchParams.get('cursor')) : 0
      const limit = Number(searchParams.get('limit') || 100)
      const slice = list.slice(start, start + limit)
      return ok({ list: structuredClone(slice), pageInfo: { hasNextPage: start + limit < list.length, endCursor: String(start + slice.length) } })
    }
    return bad('NotFound', 'Not Found', 404)
  }
}

const makePlugin = (server) =>
  load('ones', {
    fetch: server.answer,
    secrets: { token: KEY },
    settings: { server: HOST, team: TEAM, defaultProject: 'SHOP' },
    sessions: [{ id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app', updatedAt: 1 }],
    git: { 'git.status': () => ({ branch: 'feat/SHOP-1-fix', defaultBranch: 'main', upstream: null, remote: null }) },
  })
function decodePosted(plugin, frame, since = 0) {
  const buf = new Map()
  const events = []
  for (const item of plugin.posted.slice(since)) {
    if (item.frame !== frame) continue
    const { generation, event, part, end } = item.message
    const k = `${generation}:${event}`
    const full = (buf.get(k) || '') + part
    if (!end) buf.set(k, full)
    else {
      buf.delete(k)
      events.push({ generation, event, data: JSON.parse(full) })
    }
  }
  return events
}

const sendMsg = (plugin, view, frame, message, params = {}, locale = 'zh-CN') =>
  plugin.emit('ui.message', {
    view,
    frame,
    params,
    locale,
    context: { session: { id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app' } },
    message,
  })

test('board custom UI categorizes bugs, approvals, tasks, others and fixes microsecond timestamps', async () => {
  const server = fakeServer()
  const plugin = makePlugin(server)
  await sendMsg(plugin, 'ones', 'f-board', { type: 'load', generation: 1 })
  const [{ event, data }] = decodePosted(plugin, 'f-board')
  assert.equal(event, 'board')
  assert.equal(data.configured, true)
  assert.equal(data.branchIssue.key, 'SHOP-1')
  const byKey = Object.fromEntries(data.items.map((i) => [i.key, i]))
  assert.equal(byKey['SHOP-1'].category, 'bugs')
  assert.equal(byKey['SHOP-2'].category, 'approvals')
  assert.equal(byKey['SHOP-3'].category, 'approvals')
  assert.equal(byKey['SHOP-4'].category, 'tasks')
  assert.equal(byKey['SHOP-5'].category, 'others')
  assert.equal(byKey['SHOP-6'].category, 'bugs')
  assert.equal(byKey['SHOP-6'].stage, 'done')
  // 16-digit microseconds converted to milliseconds (year 2027, not 58962)
  assert.equal(new Date(byKey['SHOP-1'].updatedAt).getUTCFullYear(), 2027)
  // Yours tab groups pending approval first
  assert.equal(data.mine.find((i) => i.key === 'SHOP-2').mineGroup, 'approval')
  assert.equal(data.mine.find((i) => i.key === 'SHOP-1').mineGroup, 'doing')
  // Navigation actions
  await sendMsg(plugin, 'ones', 'f-board', { type: 'open-issue', generation: 1, id: idOf(2) })
  await sendMsg(plugin, 'ones', 'f-board', { type: 'open-native', generation: 1 })
  await sendMsg(plugin, 'ones', 'f-board', { type: 'open-web', generation: 1 })
  assert.equal(plugin.opened.find((o) => o.kind === 'view' && o.view === 'issue').params.id, idOf(2))
  assert.equal(plugin.opened.find((o) => o.kind === 'view' && o.view === 'ones-native').params.project, SHOP)
  assert.ok(plugin.opened.some((o) => o.kind === 'url' || String(o.url ?? '').includes(SHOP)))
})

test('issue detail loads paginated comments, strips doctype and unknown 16-char UUIDs, and posts comments', async () => {
  const server = fakeServer({ extraComments: 120 })
  const plugin = makePlugin(server)
  await sendMsg(plugin, 'issue', 'f-issue', { type: 'load', generation: 1 }, { id: idOf(2) })
  const [{ event, data }] = decodePosted(plugin, 'f-issue')
  assert.equal(event, 'detail')
  assert.equal(data.key, 'SHOP-2')
  assert.equal(data.comments.length, 122)
  assert.equal(data.description, 'Hello **world**')
  assert.ok(!data.fields.some((f) => f.label === '7oei8xa2' || f.value.includes('8C2GVyS5RCNuJHx8')))
  assert.deepEqual(
    data.transitions.map((t) => [t.id, t.intent]),
    [
      ['wfApprove', 'approve'],
      ['wfReject', 'reject'],
    ],
  )
  const mark = plugin.posted.length
  await sendMsg(plugin, 'issue', 'f-issue', { type: 'comment', generation: 1, body: 'Looks good to me!' }, { id: idOf(2) })
  const after = decodePosted(plugin, 'f-issue', mark)
  assert.equal(after[0].event, 'comments')
  assert.equal(after[0].data.comments.length, 123)
  assert.equal(after[0].data.comments.at(-1).text, 'Looks good to me!')
  assert.ok(plugin.refreshes.length >= 1)
})
test('approval workflow supports preview confirmation, comment sync dedup, drift guard and error recovery', async () => {
  const server = fakeServer({ needComment: true })
  const plugin = makePlugin(server)
  await sendMsg(plugin, 'issue', 'f1', { type: 'load', generation: 1 }, { id: idOf(2) })

  // 1) Missing required workflow comment returns structured code need_comment
  let mark = plugin.posted.length
  await sendMsg(plugin, 'issue', 'f1', { type: 'preview-transition', generation: 1, transitionId: 'wfApprove', comment: '', alsoComment: true }, { id: idOf(2) })
  const prev1 = decodePosted(plugin, 'f1', mark)[0]
  assert.equal(prev1.event, 'preview')
  mark = plugin.posted.length
  await sendMsg(plugin, 'issue', 'f1', { type: 'submit-transition', generation: 1, ticket: prev1.data.ticket }, { id: idOf(2) })
  const err1 = decodePosted(plugin, 'f1', mark)[0]
  assert.equal(err1.event, 'failure')
  assert.equal(err1.data.code, 'need_comment')

  // 2) Valid approval with comment executes workflow + syncs comment + refreshes status
  mark = plugin.posted.length
  await sendMsg(plugin, 'issue', 'f1', { type: 'preview-transition', generation: 1, transitionId: 'wfApprove', comment: '同意发布', alsoComment: true }, { id: idOf(2) })
  const prev2 = decodePosted(plugin, 'f1', mark)[0]
  assert.equal(prev2.data.fromStatusName, '待审批')
  assert.equal(prev2.data.toStatusName, '审批通过')
  mark = plugin.posted.length
  await sendMsg(plugin, 'issue', 'f1', { type: 'submit-transition', generation: 1, ticket: prev2.data.ticket }, { id: idOf(2) })
  const done = decodePosted(plugin, 'f1', mark)[0]
  assert.equal(done.event, 'transitioned')
  assert.equal(done.data.detail.status.name, '审批通过')
  assert.deepEqual(server.store.movedBodies[0], { id: 'wfApprove', comment: [{ contentType: 1, text: '同意发布' }] })
  assert.equal(server.store.commentPosts.length, 1)
  assert.equal(server.store.commentPosts[0].text, '[审批通过] 同意发布')
  assert.ok(done.data.detail.comments.some((c) => c.text.includes('同意发布')))

  // 3) Dedup when workflow itself already created the comment
  const serverDedup = fakeServer({ workflowAddsComment: true })
  const pluginDedup = makePlugin(serverDedup)
  await sendMsg(pluginDedup, 'issue', 'f2', { type: 'load', generation: 1 }, { id: idOf(2) })
  mark = pluginDedup.posted.length
  await sendMsg(pluginDedup, 'issue', 'f2', { type: 'preview-transition', generation: 1, transitionId: 'wfApprove', comment: 'LGTM', alsoComment: true }, { id: idOf(2) })
  const prevDedup = decodePosted(pluginDedup, 'f2', mark)[0]
  await sendMsg(pluginDedup, 'issue', 'f2', { type: 'submit-transition', generation: 1, ticket: prevDedup.data.ticket }, { id: idOf(2) })
  assert.equal(serverDedup.store.commentPosts.length, 0)

  // 4) Status drift between preview and submit refuses execution and refreshes
  const serverDrift = fakeServer()
  const pluginDrift = makePlugin(serverDrift)
  await sendMsg(pluginDrift, 'issue', 'f3', { type: 'load', generation: 1 }, { id: idOf(2) })
  mark = pluginDrift.posted.length
  await sendMsg(pluginDrift, 'issue', 'f3', { type: 'preview-transition', generation: 1, transitionId: 'wfReject', comment: 'Needs fix', alsoComment: false }, { id: idOf(2) })
  const prevDrift = decodePosted(pluginDrift, 'f3', mark)[0]
  // Simulate another user changing status on ONES
  serverDrift.store.issues.get(idOf(2)).status = ST_DONE
  mark = pluginDrift.posted.length
  await sendMsg(pluginDrift, 'issue', 'f3', { type: 'submit-transition', generation: 1, ticket: prevDrift.data.ticket }, { id: idOf(2) })
  const driftEv = decodePosted(pluginDrift, 'f3', mark)[0]
  assert.equal(driftEv.event, 'drift')
  assert.equal(driftEv.data.detail.status.name, '审批通过')
  assert.equal(serverDrift.store.movedBodies.length, 0)

  // 5) Partial failure when comment sync fails preserves draft and returns warning
  const serverPartial = fakeServer({ failCommentPost: true })
  const pluginPartial = makePlugin(serverPartial)
  await sendMsg(pluginPartial, 'issue', 'f4', { type: 'load', generation: 1 }, { id: idOf(2) })
  mark = pluginPartial.posted.length
  await sendMsg(pluginPartial, 'issue', 'f4', { type: 'preview-transition', generation: 1, transitionId: 'wfApprove', comment: 'Keep this draft', alsoComment: true }, { id: idOf(2) })
  const prevPartial = decodePosted(pluginPartial, 'f4', mark)[0]
  mark = pluginPartial.posted.length
  await sendMsg(pluginPartial, 'issue', 'f4', { type: 'submit-transition', generation: 1, ticket: prevPartial.data.ticket }, { id: idOf(2) })
  const partEv = decodePosted(pluginPartial, 'f4', mark)[0]
  assert.equal(partEv.event, 'transitioned')
  assert.equal(partEv.data.commentDraft, 'Keep this draft')
  assert.ok(partEv.data.warning.includes('同步写入评论区失败'))
})

test('native issue fallback supports approval form with comment and stale generation is ignored', async () => {
  const server = fakeServer({ needComment: true })
  const plugin = makePlugin(server)
  const res = await plugin.hook('view.action', {
    view: 'issue-native',
    action: 'approve',
    params: { id: idOf(2) },
    values: { to: 'wfReject', comment: '请补充测试用例' },
    context: { session: { id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app' } },
    locale: 'zh-CN',
  })
  assert.equal(res.notice, 'SHOP-2 已变为「已驳回」')
  assert.deepEqual(server.store.movedBodies[0], { id: 'wfReject', comment: [{ contentType: 1, text: '请补充测试用例' }] })
  // Stale generation message ignored
  await sendMsg(plugin, 'ones', 'f-stale', { type: 'load', generation: 2 })
  const mark = plugin.posted.length
  await sendMsg(plugin, 'ones', 'f-stale', { type: 'load', generation: 1 })
  assert.equal(plugin.posted.length, mark)
})

test('custom UI assets align with GitLab theme tokens, support locale/theme hooks, and avoid innerHTML', () => {
  const css = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui/ones.css'), 'utf8')
  for (const token of ['--paper:', '--ink:', '--muted:', '--edge:', '--soft:', '--blue:', '--range:', '--green:', '--red:', '--amber:', '--purple:', '--add:', '--del:', '--key:', '--str:', ':root.dark', '@media (max-width: 720px)']) {
    assert.ok(css.includes(token), `missing CSS token/rule ${token}`)
  }
  for (const file of ['board.js', 'issue.js', 'navigation.js']) {
    const js = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui', file), 'utf8')
    assert.ok(!js.includes('innerHTML'), `${file} must not use innerHTML`)
  }
  const navigation = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui/navigation.js'), 'utf8')
  assert.match(navigation, /host\.onTheme\(/)
  assert.match(navigation, /host\.onLocale/)
})
