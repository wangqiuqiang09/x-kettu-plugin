import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const folder = new URL('../gitlab/', import.meta.url)
const manifest = JSON.parse(readFileSync(new URL('plugin.json', folder), 'utf8'))
const views = manifest.extensions['sh.kettu'].views
const home = views.find((view) => view.id === 'gitlab')
const script = readFileSync(new URL('sh.kettu/main.js', folder), 'utf8')
const { boardData, collectActions, nextRoute, travel, addNavigation } = runInNewContext(
  script.slice(0, script.indexOf('kettu.on(')) +
  script.slice(script.indexOf('function stateOf'), script.indexOf('async function mine')) +
  script.slice(script.indexOf('const visits ='), script.indexOf('async function homeMessage')) +
  '\n;({boardData, collectActions, nextRoute, travel, addNavigation})',
  { exports: {} },
)
const project = 'group/app'
const item = { iid: 4, title: '<img src=x> 变更', source_branch: 'fix', target_branch: 'main', state: 'opened' }
const inputs = await Promise.allSettled([[item], [item], [{ id: 17, status: 'success', ref: 'fix' }], [], [],
  { review: [], merges: [], issues: [] }, [{ path_with_namespace: 'group/lib' }]])
const board = boardData(project, 'fix', true, inputs, 'zh-CN')
const actions = new Map()
collectActions(board.blocks, actions)

test('home routes keep project, tab, and nested forward history independent', () => {
  assert.equal(home.kind, 'custom')
  assert.ok(home.pane)
  assert.equal(views.find((v) => v.id === home.fallback).kind, 'page')
  const source = { view: 'gitlab', params: { project, trail: 'merges,pipelines:' } }
  const pipeline = nextRoute(source, actions.get('jobs:pipeline group/app 17').open)
  const job = nextRoute(pipeline, { view: 'job', params: { project, id: '42' } })
  const page = addNavigation({ ...job, locale: 'zh-CN' }, { blocks: [] })
  const [back, forward] = page.blocks[0].actions
  assert.ok(forward.disabled)
  assert.equal(back.open.view, 'pipeline')
  const root = travel(back.open, 'back', true)
  assert.equal(root.params.project, project)
  assert.equal(root.params.trail, 'merges,pipelines:')
  const again = travel(root, 'forward', true)
  assert.equal(again.params.id, '17')
  assert.equal(travel(again, 'forward', true).params.id, '42')
  const issue = nextRoute(root, actions.get('read:group/app#4').open)
  assert.equal(issue.view, 'item')
  assert.equal(travel(issue, 'forward', true), undefined)
  const other = nextRoute(root, actions.get('show:project group/lib').open)
  assert.equal(other.params.project, 'group/lib')
  assert.equal(travel(other, 'back', true).params.project, project)
  const changes = nextRoute(root, actions.get('read:group/app!4').open)
  const confirm = nextRoute(changes, { view: 'merge', params: { id: changes.params.id } })
  const cancel = nextRoute(confirm, { view: 'changes', params: { id: changes.params.id } })
  assert.equal(travel(cancel, 'back', true).view, 'gitlab')
})

test('home loading, refresh, tabs and navigation in Edge', { skip: !process.env.GITLAB_PLAYWRIGHT }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.GITLAB_PLAYWRIGHT)
  const browser = await chromium.launch({ channel: 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(3500)
  await page.goto(new URL(home.entry, folder).href)
  assert.ok(await page.isVisible('#skeleton'))
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
  await page.evaluate((scope) => receive({ generation: 1, scope }), project)
  assert.equal(await page.innerText('#project'), project)
  await page.evaluate((board) => receive({ generation: 1, board }), board)
  assert.ok(await page.isHidden('#skeleton'))
  assert.equal(await page.locator('img').count(), 0)
  assert.equal(await page.locator('.tabs button').count(), 5)
  assert.ok(await page.isDisabled('#back'))
  assert.ok(await page.isDisabled('#forward'))
  assert.equal(await page.locator('#back, #forward').count(), 2)
  assert.equal(await page.locator('.history svg').count(), 2)
  await page.click('#issues')
  assert.ok(await page.isEnabled('#back'))
  assert.ok(await page.isDisabled('#forward'))
  await page.click('#pipelines')
  await page.click('#back')
  assert.equal(await page.innerText('.tabs [aria-pressed=true]'), '议题')
  await page.keyboard.press('Alt+ArrowRight')
  assert.equal(await page.innerText('.tabs [aria-pressed=true]'), '流水线')
  await page.keyboard.press('Alt+ArrowLeft')
  await page.click('#projects')
  assert.ok(await page.isDisabled('#forward'))
  await page.click('#refresh')
  assert.equal(await page.innerText('#list .title'), 'group/lib')
  await page.evaluate(() => receive({ generation: 1, error: 'old' }))
  assert.equal(await page.innerText('#error'), '')
  await page.evaluate(() => receive({ generation: 2, error: 'GitLab' }))
  assert.equal(await page.innerText('#error'), 'GitLab')
  await page.click('#refresh')
  await page.evaluate((board) => receive({ generation: 3, board }), board)
  assert.equal(await page.innerText('#list .title'), 'group/lib')
  await page.setViewportSize({ width: 360, height: 650 })
  await page.evaluate(() => theme({ mode: 'dark' }))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
  await page.goto(new URL(views.find((v) => v.id === 'changes').entry, folder).href)
  await page.evaluate(() => receive('info', {
    id: 'group/app!4', title: '修复分支上的构建问题', state: '打开', branches: 'fix → main', open: true,
  }))
  assert.equal(await page.locator('#back, #forward').count(), 2)
  assert.equal(await page.locator('.history svg').count(), 2)
  assert.ok((await page.locator('#title').boundingBox()).width > 40)
  assert.ok((await page.locator('#merge').boundingBox()).x + (await page.locator('#merge').boundingBox()).width <= 360)
  await page.click('#about')
  await page.click('#back')
  assert.ok(await page.isVisible('main'))
  await page.click('#forward')
  assert.ok(await page.isVisible('#overview'))
  await page.click('#discussions')
  await page.click('#back')
  assert.ok(await page.isEnabled('#back'))
  assert.ok(await page.isEnabled('#forward'))
  await page.click('#changes')
  assert.ok(await page.isDisabled('#forward'))
})
