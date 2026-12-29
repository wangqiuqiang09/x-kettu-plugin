import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { load } from '../test-support/load.mjs'

const script = readFileSync(new URL('../gitlab/sh.kettu/main.js', import.meta.url), 'utf8')
const { diffLines, versionData, positionOf, commentRequest, statusRequest } = runInNewContext(
  script.slice(0, script.indexOf('kettu.on(')) + '\n;({ diffLines, versionData, positionOf, commentRequest, statusRequest })',
  { exports: {} },
)
const ref = { project: 'group/app', kind: 'merge', number: '26' }
const path = '/projects/group%2Fapp/merge_requests/26'
const paths = { old_path: 'before.h', new_path: 'after.h' }
const diff = "@@ -7,7 +7,6 @@\n \n \n \n-\n \n \n \n@@ -26,13 +25,6 @@\n \n \n \n-\n-\n-\n-\n-\n-\n-\n \n \n \n@@ -40,13 +32,6 @@\n \n \n \n-\n-\n-\n-\n-\n-\n-\n \n \n \n@@ -215,7 +200,6 @@\n \n \n \n-\n \n \n \n@@ -244,7 +228,6 @@\n \n \n \n-\n \n \n "
const file = { ...paths, diff }
const refs = { base_sha: 'a'.repeat(40), start_sha: 'b'.repeat(40), head_sha: 'c'.repeat(40) }
const latest = { id: 7, base_commit_sha: refs.base_sha, start_commit_sha: refs.start_sha, head_commit_sha: refs.head_sha }
const version = versionData(latest, { ...latest, diffs: [file] }, refs)
const position = (lines) => positionOf({ ...paths, version_id: 7, ...lines }, version)
const json = (value) => JSON.parse(JSON.stringify(value))

test('registers review as a page and keeps link patterns and tool schemas compatible', () => {
  const manifest = JSON.parse(readFileSync(new URL('../gitlab/plugin.json', import.meta.url), 'utf8'))
  const entry = manifest.extensions['sh.kettu']
  assert.equal(entry.views.find(({ id }) => id === 'review')?.kind, 'page')
  assert.ok(entry.links.every(({ patterns }) => patterns?.length))
  for (const tool of entry.tools) {
    for (const field of Object.values(tool.inputSchema.properties)) assert.ok(!('minLength' in field))
  }
})

test('maps removed and context lines across five hunks and preserves both paths', () => {
  const removed = position({ old_line: 10 })
  assert.deepEqual(json(removed), { position_type: 'text', ...refs, ...paths, old_line: 10 })
  assert.equal(position({ old_line: 11, new_line: 10 }).new_line, 10)
  assert.equal(position({ old_line: 247 }).old_line, 247)
  assert.deepEqual(json(commentRequest(ref, 'review', 'thread', undefined, removed)), {
    method: 'POST', path: path + '/discussions', body: { body: 'review', position: json(removed) },
  })
  assert.deepEqual(json(diffLines({ ...paths, diff: '@@ -0,0 +1 @@\n+text\n\\ No newline at end of file' })), [{ text: '+text', new_line: 1 }])
})

test('rejects stale, partial and unavailable positions', () => {
  for (const lines of [{}, { old_line: 11 }, { new_line: 10 }, { old_line: 10, version_id: 6 }, { old_line: 10, old_path: 'wrong' }]) {
    assert.throws(() => position(lines), /Refresh/)
  }
  assert.throws(() => versionData(latest, { ...latest, diffs: [] }, { ...refs, head_sha: refs.base_sha }), /Refresh/)
  for (const flags of [{ binary: true }, { collapsed: true }, { too_large: true }, { diff: '@@ -1,2 +1 @@\n-x' }]) {
    assert.equal(diffLines({ ...file, ...flags }).length, 0)
  }
})

test('builds note, reply and resolution requests without sending', () => {
  assert.equal(commentRequest(ref, 'review', 'note').path, path + '/notes')
  assert.equal(commentRequest(ref, 'review', 'reply', 'a1').path, path + '/discussions/a1/notes')
  for (const resolved of [true, false]) {
    assert.deepEqual(json(statusRequest(ref, 'a1', resolved)), { path: path + '/discussions/a1', method: 'PUT', body: { resolved } })
  }
  assert.throws(() => statusRequest(ref, '../notes', true))
  assert.throws(() => statusRequest(ref, 'a1', 'false'))
  assert.throws(() => commentRequest(ref, ' \n', 'note'))
})

test('preview, cancellation and invalid tool arguments make no network requests', async () => {
  const plugin = load('gitlab')
  const event = { view: 'review', locale: 'zh-CN', params: { id: 'group/app!26' } }
  const { open } = await plugin.hook('view.action', { ...event, action: 'preview-review', values: { body: '检查' } })
  const page = await plugin.hook('view.data', { ...event, ...open })
  assert.ok(page.blocks.some((block) => block.code === '检查'))
  await plugin.hook('view.action', { ...event, ...open, action: 'discard-review' })
  assert.ok((await plugin.hook('view.action', { ...event, ...open, action: 'submit-review' })).error)
  const target = { merge_request: event.params.id }
  await assert.rejects(plugin.tool('list_discussions', { ...target, per_page: 101 }))
  await assert.rejects(plugin.tool('create_discussion', { ...target, old_line: 1, body: 'x' }))
  await assert.rejects(plugin.tool('reply_discussion', { ...target, discussion_id: '../x', body: 'x' }))
  await assert.rejects(plugin.tool('set_discussion_resolved', { ...target, discussion_id: 'a', resolved: 'false' }))
  assert.equal(plugin.requests.length, 0)
})
