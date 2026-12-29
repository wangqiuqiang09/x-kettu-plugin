import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const script = readFileSync(new URL('../gitlab/sh.kettu/main.js', import.meta.url), 'utf8')
const functions = script.slice(0, script.indexOf('kettu.on(')) +
  script.slice(script.indexOf('const REASONS ='), script.indexOf('const DONE =')) +
  script.slice(script.indexOf('function mergeConditions'), script.indexOf('const merging ='))
const { patchRows, diffSummary, versionData, positionOf, mergeConditions } = runInNewContext(
  functions + '\n;({ patchRows, diffSummary, versionData, positionOf, mergeConditions })', { exports: {} })

test('Git patches retain ranges, source text and both coordinates through review', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'gitlab-changes-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trimEnd()
  git('init', '-q')
  const before = Array.from({ length: 90 }, (_, i) => 'line ' + i)
  const after = [...before]
  after.splice(4, 1, ...Array.from({ length: 45 }, (_, i) => '    added ' + i))
  after[after.length - 1] = '\t' + 'x'.repeat(9000)
  writeFileSync(join(cwd, 'file'), before.join('\n'))
  git('add', 'file')
  const base = git('write-tree')
  writeFileSync(join(cwd, 'file'), after.join('\n'))
  const patch = git('diff', '--no-color', '--', 'file')
  git('add', 'file')
  const head = git('write-tree')
  const file = { old_path: 'file', new_path: 'file', diff: patch.slice(patch.indexOf('@@')) }
  const rows = patchRows(file)
  assert.equal(new Set(rows.map(r => r.header)).size, 2)
  assert.equal(rows.filter(r => r.noNewline).length, 2)
  assert.equal(diffSummary(file, rows, true), '修改 · +46 −2')
  const latest = { id: 1, base_commit_sha: base, start_commit_sha: base, head_commit_sha: head }
  const refs = { base_sha: base, start_sha: base, head_sha: head }
  const version = versionData(latest, { ...latest, diffs: [file] }, refs)
  for (const row of rows) {
    const position = positionOf({ ...row, ...file, version_id: 1 }, version)
    if (position.old_line) assert.equal(row.text.slice(1), before[position.old_line - 1])
    if (position.new_line) assert.equal(row.text.slice(1), after[position.new_line - 1])
  }
  const partial = versionData(latest, { ...latest, state: 'overflow', diffs: [file] }, refs)
  assert.throws(() => positionOf({ ...rows[0], ...file, version_id: 1 }, partial), /Refresh/)
})

test('merge policy combines permissions, branch state, approvals and required CI', () => {
  const ref = { project: 'group/app', number: '2', kind: 'merge' }
  const mr = { iid: 2, source_project_id: 1, target_project_id: 1, source_branch: 'feature', target_branch: 'main',
    sha: 'a'.repeat(40), state: 'opened', draft: false, has_conflicts: false, user: { can_merge: true },
    detailed_merge_status: 'mergeable', head_pipeline: { status: 'failed' } }
  const project = { id: 1, only_allow_merge_if_pipeline_succeeds: false, squash_option: 'always' }
  const check = (changes, settings, approvals) => mergeConditions(ref, { ...mr, ...changes }, 'zh-CN', 'localhost',
    { ...project, ...settings }, approvals, true)
  assert.equal(check().blockers.length, 0)
  assert.equal(check().squash, true)
  assert.equal(check({ squash: true }, { squash_option: 'never' }).squash, false)
  assert.equal(check({ squash: false }, { squash_option: 'default_on' }).squash, false)
  for (const change of [{ user: {} }, { draft: true }, { has_conflicts: true }, { state: 'closed' },
    { sha: '' }, { merge_when_pipeline_succeeds: true }, { detailed_merge_status: 'need_rebase' }]) {
    assert.ok(check(change).blockers.length)
  }
  const required = { only_allow_merge_if_pipeline_succeeds: true }
  assert.ok(check({}, required).blockers.length)
  assert.equal(check({ head_pipeline: { status: 'skipped' } }, { ...required, allow_merge_on_skipped_pipeline: true }).blockers.length, 0)
  assert.ok(check({}, {}, { rules: [{ approvals_required: 1, approved: false }] }).blockers.length)
  assert.notDeepEqual(check().conditions, check({ target_branch: 'release' }).conditions)
})
