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
const TO_DO = { id: 'LS1jaMvi', name: '待提交', category: 'to_do' }
const DOING = { id: 'QS3kbnwj', name: '开发中', category: 'in_progress' }
const DONE = { id: 'QXSKmnQQ', name: '已通过', category: 'done' }
const REJECTED = { id: 'RJ9kbnwj', name: '已驳回', category: 'to_do' }

const makeIssue = (id, number, title, issueType, status, extra = {}) => ({
  id,
  number,
  title,
  status,
  issueType: { id: 't' + number, name: issueType },
  priority: { id: 'p1', name: '高' },
  assignee: ANN,
  creator: ANN,
  project: { id: SHOP, name: 'Shop' },
  sprint: { id: 'spr1', name: 'Sprint 9' },
  createTime: 1799000000000000,
  serverUpdateStamp: 1799000500000000,
  description: '<!doctype html><p>Fix <strong>layout</strong></p>',
  fieldValues: [{ fieldID: 'unknown1', value: '8C2GVyS5RCNuJHx8' }],
  attachments: [{ id: 'a1', name: 'spec.pdf' }],
  ...extra,
})

function setup() {
  const issues = new Map([
    ['9BUysSgAWenQfX11', makeIssue('9BUysSgAWenQfX11', 11, '页面抖动', '缺陷', DOING, { severityLevel: { value: 'A致命' } })],
    ['9BUysSgAWenQfX12', makeIssue('9BUysSgAWenQfX12', 12, '发版评审', '评审任务', TO_DO)],
    ['9BUysSgAWenQfX13', makeIssue('9BUysSgAWenQfX13', 13, '样式统一', '开发任务', DOING)],
    ['9BUysSgAWenQfX14', makeIssue('9BUysSgAWenQfX14', 14, '新增筛选需求', '需求', DOING)],
  ])
  const comments = [
    { id: 'c1', createTime: 1799000100000000, owner: ANN, text: '<p>第一页评论</p>' },
    { id: 'c2', createTime: 1799000200000000, owner: ANN, text: '<p>第二页评论</p>' },
  ]
  const ways = [
    { id: 'wPass', name: '审批通过', start: TO_DO.id, end: DONE.id },
    { id: 'wReject', name: '驳回', start: TO_DO.id, end: REJECTED.id },
  ]
  const ok = (data) => ({ status: 200, body: { result: 'SUCCESS', data } })
  const plugin = load('ones', {
    secrets: { token: KEY },
    settings: { server: HOST, team: TEAM, defaultProject: 'SHOP' },
    sessions: [{ id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app', updatedAt: 1 }],
    git: { 'git.status': () => ({ branch: 'fix/SHOP-11-ui', defaultBranch: 'main', upstream: null, remote: null }) },
    fetch: ({ method, url, body }) => {
      const { pathname, searchParams } = new URL(url)
      const p = pathname.replace(/^.*\/openapi\/v2/, '')
      if (pathname === '/oauth2/introspect') return { status: 200, body: { active: true, sub: ANN.id } }
      if (p === '/system/endpoints') return ok({ universal_endpoint: `${HOST}/` })
      if (p === '/project/projects') return ok({ list: [{ id: SHOP, name: 'Shop', identifier: 'SHOP', isArchive: false }], pageInfo: { hasNextPage: false } })
      if (p === `/project/projects/${SHOP}/sprints`) return ok({ list: [{ id: 'spr1', name: 'Sprint 9', startDate: '2026-12-01', endDate: '2026-12-31', currentStage: { id: 'st1', name: 'Going' } }] })
      if (p === '/project/issueStatuses') return ok({ list: [TO_DO, DOING, DONE, REJECTED] })
      if (p === '/project/issueTypes') return ok({ list: [] })
      if (p === '/project/issueFields') return ok({ list: [] })
      if (p === '/account/users/search') return ok({ list: [ANN] })
      if (p === '/project/issues' && method === 'GET') return ok({ list: [...issues.values()], pageInfo: { hasNextPage: false } })
      const one = /^\/project\/issues\/([0-9A-Za-z]{16})$/.exec(p)
      if (one) {
        const it = issues.get(one[1])
        if (searchParams.get('action') === 'executableWorkflow') return ok(ways.filter((w) => w.start === it.status.id))
        if (method === 'POST') {
          const w = ways.find((x) => x.id === body.id)
          if (w) it.status = [TO_DO, DOING, DONE, REJECTED].find((s) => s.id === w.end)
          return { status: 200, body: { result: 'SUCCESS' } }
        }
        return ok(structuredClone(it))
      }
      const cm = /^\/project\/issues\/([0-9A-Za-z]{16})\/comments$/.exec(p)
      if (cm) {
        if (method === 'POST') {
          comments.push({ id: 'c' + (comments.length + 1), createTime: 1799000300000000, owner: ANN, text: body.text })
          return { status: 200, body: { result: 'SUCCESS' } }
        }
        const cursor = searchParams.get('cursor')
        if (!cursor) return ok({ list: [comments[0]], pageInfo: { hasNextPage: comments.length > 1, endCursor: 'p1' } })
        return ok({ list: comments.slice(1), pageInfo: { hasNextPage: false, endCursor: 'p2' } })
      }
      return { status: 404, body: { result: 'FAIL', errorCode: 'NotFound', errorMsg: 'Not found' } }
    },
  })
  return { plugin, issues, comments }
}

function decode(posted, event) {
  const parts = posted.filter((p) => p.message?.event === event)
  assert.ok(parts.length > 0, `expected event ${event}`)
  const lastGen = parts.at(-1).message.generation
  const same = parts.filter((p) => p.message.generation === lastGen)
  return JSON.parse(same.map((p) => p.message.part).join(''))
}

test('custom UI assets align with GitLab theme tokens and avoid innerHTML', () => {
  const css = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui/ones.css'), 'utf8')
  for (const token of ['--paper:', '--ink:', '--muted:', '--edge:', '--soft:', '--blue:', '--range:', '--green:', '--red:', '--amber:', ':root.dark', '@media (max-width: 720px)']) {
    assert.ok(css.includes(token), `missing CSS token/rule ${token}`)
  }
  for (const file of ['board.js', 'issue.js']) {
    const js = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui', file), 'utf8')
    assert.ok(!js.includes('innerHTML'), `${file} must not use innerHTML`)
    assert.ok(js.includes('onTheme'), `${file} must listen to theme changes`)
  }
})

test('custom board ui.message classifies bugs, approvals, tasks, and others and supports native/web navigation', async () => {
  const { plugin } = setup()
  const ctx = { session: { id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app' } }
  const send = (message) => plugin.hook('ui.message', { view: 'ones', params: {}, frame: 'f-board', locale: 'zh-CN', context: ctx, message })
  await send({ type: 'load', generation: 1 })
  const data = decode(plugin.posted, 'board')
  assert.equal(data.branchIssue.key, 'SHOP-11')
  assert.deepEqual(
    Object.fromEntries(data.projectItems.map((it) => [it.key, it.category])),
    { 'SHOP-11': 'bugs', 'SHOP-12': 'approvals', 'SHOP-13': 'tasks', 'SHOP-14': 'others' },
  )
  assert.equal(data.projectItems[0].updatedAt, 1799000500000)
  await send({ type: 'native', generation: 1 })
  await send({ type: 'web', generation: 1 })
  assert.ok(plugin.opened.some((o) => o.kind === 'view' && o.view === 'ones-native'))
  assert.ok(plugin.opened.some((o) => o.kind === 'url' && o.url.includes(`/team/${TEAM}/project/${SHOP}`)))
})

test('custom issue ui.message loads paginated comments and runs preview-confirm comment approval with drift guard', async () => {
  const { plugin, issues, comments } = setup()
  const ctx = { session: { id: 's1', projectKey: 'app', projectName: 'app', projectPath: '/work/app' } }
  const send = (message) => plugin.hook('ui.message', { view: 'issue', params: { id: '9BUysSgAWenQfX12' }, frame: 'f-issue', locale: 'zh-CN', context: ctx, message })
  await send({ type: 'load', generation: 1 })
  const loaded = decode(plugin.posted, 'issue')
  assert.equal(loaded.detail.key, 'SHOP-12')
  assert.equal(loaded.comments.length, 2)
  assert.deepEqual(loaded.transitions.map((t) => [t.id, t.intent]), [['wPass', 'approve'], ['wReject', 'reject']])
  assert.ok(!loaded.detail.description.toLowerCase().includes('doctype'))
  await send({ type: 'comment', generation: 1, body: '看起来不错' })
  assert.equal(comments.length, 3)
  await send({ type: 'preview-transition', generation: 1, transitionId: 'wPass', comment: '同意发布', alsoComment: true })
  const prev = decode(plugin.posted, 'preview')
  assert.equal(prev.from, '待提交')
  assert.equal(prev.to, '已通过')
  await send({ type: 'submit-transition', generation: 1, ticket: prev.ticket })
  assert.equal(issues.get('9BUysSgAWenQfX12').status.id, DONE.id)
  assert.equal(comments.length, 4)
  assert.match(comments.at(-1).text, /\[审批通过\] 同意发布/)
  // Stale ticket after status drift is rejected cleanly.
  await send({ type: 'submit-transition', generation: 1, ticket: prev.ticket })
  const err = decode(plugin.posted, 'failure')
  assert.match(err, /失效/)
  await send({ type: 'native', generation: 1 })
  await send({ type: 'web', generation: 1 })
  assert.ok(plugin.opened.some((o) => o.kind === 'view' && o.view === 'issue-native'))
  assert.ok(plugin.opened.some((o) => o.kind === 'url' && o.url.includes('/task/9BUysSgAWenQfX12')))
})
