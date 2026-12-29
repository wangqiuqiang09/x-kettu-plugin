import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'

const script = readFileSync(new URL('../gitlab/sh.kettu/main.js', import.meta.url), 'utf8')
const { changesData } = runInNewContext(
  script.slice(0, script.indexOf('kettu.on(')) +
    script.slice(script.indexOf('function changesData'), script.indexOf('/** @type {Map<string, { generation')) +
    '\n;({changesData})',
  { exports: {} },
)

test('renders Git changes and navigates files in Chromium', { skip: !process.env.GITLAB_PLAYWRIGHT }, async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'changes-ui-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' })
  git('init', '-q')
  const original = Array.from({ length: 90 }, (_, i) => 'int x' + i + ';')
  for (const name of ['main.c', 'old.h', 'move.c', 'remove.h']) writeFileSync(join(cwd, name), original.join('\n'))
  git('add', '.')
  const base = git('write-tree').trim()
  git('mv', 'old.h', 'new.h')
  git('mv', 'move.c', 'moved.c')
  git('rm', '-f', 'remove.h')
  original[2] = '\treturn 42; // <img src=x>'
  writeFileSync(join(cwd, 'moved.c'), original.join('\n'))
  original[89] = '\t// ' + 'x'.repeat(5000)
  writeFileSync(join(cwd, 'main.c'), original.join('\n'))
  mkdirSync(join(cwd, 'src/include'), { recursive: true })
  for (let i = 0; i < 12; i++) writeFileSync(join(cwd, 'src/include/file' + i + '.h'), original.slice(0, 45).join('\n'))
  writeFileSync(join(cwd, 'blob'), Buffer.from([0, 1, 2]))
  git('add', '.')
  const head = git('write-tree').trim()
  const files = git('diff', '-M', base, head)
    .split(/^diff --git /m)
    .slice(1)
    .map((block) => {
      const [, old_path, new_path] = /^a\/(\S+) b\/(\S+)/.exec(block)
      const at = block.indexOf('@@')
      return {
        old_path,
        new_path,
        renamed_file: old_path !== new_path,
        binary: block.includes('Binary files'),
        new_file: block.includes('new file mode'),
        deleted_file: block.includes('deleted file mode'),
        diff: at < 0 ? '' : block.slice(at),
      }
    })
  const data = changesData({ id: 1, files, base_sha: base, start_sha: base, head_sha: head, overflow: false }, true)
  assert.equal(data.files.length, 17)
  assert.equal(data.files.filter((f) => f.old_path !== f.new_path).length, 2)
  const { chromium } = createRequire(import.meta.url)(process.env.GITLAB_PLAYWRIGHT)
  const browser = await chromium.launch({ channel: 'msedge' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(3500)
  await page.goto(new URL('../gitlab/sh.kettu/ui/index.html', import.meta.url).href)
  assert.equal(await page.locator('#status').innerText(), '加载合并请求')
  assert.equal(await page.locator('.sheet').count(), 2)
  assert.ok(await page.isDisabled('#search'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
  await page.evaluate(() => receive('error', 'GitLab'))
  assert.equal(await page.locator('.skeleton').count(), 0)
  assert.ok(await page.isHidden('#status'))
  await page.click('#reload')
  await page.evaluate(() => receive('info', { write: true, open: true }))
  assert.equal(await page.locator('#status').innerText(), '加载文件列表')
  await page.evaluate((data) => {
    receive('index', data)
    receive('rows', { file: 0, rows: data.files[0].rows })
  }, data)
  assert.equal(await page.locator('#status').innerText(), '加载差异 1/17')
  assert.equal(await page.locator('.skeleton').count(), 16)
  assert.ok(await page.isEnabled('#search'))
  await page.evaluate((data) => {
    data.files.slice(1).forEach(({ rows }, i) => receive('rows', { file: i + 1, rows }))
    receive('complete')
  }, data)
  assert.ok(await page.isHidden('#status'))
  assert.equal(await page.locator('.skeleton').count(), 0)
  assert.equal(await page.locator('article').getAttribute('aria-busy'), 'false')
  assert.equal(await page.locator('article details[open]').count(), 17)
  assert.equal(await page.locator('img').count(), 0)
  assert.ok((await page.locator('.kw').count()) > 500)
  assert.ok(await page.locator('.grid').evaluateAll((els) => els.some((el) => el.scrollWidth > 4000)))
  assert.deepEqual(
    await page.locator('.line code').allTextContents(),
    Array.from(data.files).flatMap((f) => Array.from(f.rows, (r) => r.text.slice(1))),
  )
  assert.equal(await page.locator('aside details').count(), 2)
  await page.locator('aside summary').first().click()
  assert.equal(await page.locator('aside details[open]').count(), 1)
  await page.fill('#search', 'main.c')
  await page.click('aside button')
  assert.equal(await page.locator('aside .selected').count(), 1)
  assert.ok(await page.locator('article').evaluate((el) => el.scrollTop > 0))
  await page.click('#fold')
  assert.equal(await page.locator('article details[open]').count(), 0)
  await page.click('#fold')
  await page.locator('.add').first().click()
  await page.fill('textarea', 'review')
  await page.locator('.editor button').last().click()
  assert.equal(await page.locator('textarea').count(), 0)
  await page.evaluate(() => theme({ mode: 'dark' }))
  assert.equal(
    await page
      .locator('.add')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(20, 57, 41)',
  )
  await page.setViewportSize({ width: 420, height: 780 })
  await page.waitForSelector('aside', { state: 'hidden' })
  await page.click('#toggle')
  await page.click('aside button')
  await page.waitForSelector('article', { state: 'visible' })
  await page.evaluate((data) => {
    const [base_sha, start_sha, head_sha] = data.refs.split('-')
    const f = data.files.find((f) => f.new_path === 'main.c')
    const { old_line, new_line } = f.rows[0]
    const position = { base_sha, start_sha, head_sha, old_path: f.old_path, new_path: f.new_path, old_line, new_line }
    discussion({ notes: [{ position, author: 'local', body: 'current' }] })
    discussion({ notes: [{ position: { ...position, head_sha: base_sha }, author: 'local', body: 'outdated' }] })
  }, data)
  assert.equal(await page.locator('article .note').count(), 1)
  assert.equal(await page.locator('#notes .note').count(), 2)
  await page.evaluate((data) => {
    load()
    receive('info', { write: true, open: true })
    receive('index', { ...data, overflow: true })
    data.files.forEach(({ rows }, file) => receive('rows', { file, rows }))
  }, data)
  assert.equal(await page.locator('[data-edit]').count(), 0)
  await page.click('#about')
  assert.ok(await page.isVisible('#merge'))
  await page.click('#discussions')
  assert.ok(await page.isVisible('#review'))
  assert.ok(await page.isVisible('#loadingNotes'))
  await page.evaluate(() => receive('complete'))
  assert.ok(await page.isHidden('#loadingNotes'))
  await page.click('#changes')
  await page.click('#reload')
  assert.ok(await page.isVisible('#status'))
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 420)
  await page.evaluate(() => receive('diffError', 'GitLab'))
  assert.ok(await page.isHidden('#status'))
  assert.equal(await page.locator('.skeleton').count(), 0)
})
