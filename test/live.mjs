import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entry } from '../test-support/entries.mjs'

function required(key) {
  assert.ok(process.env[key], '缺少 ' + key)
  return process.env[key]
}

async function read(server, path, headers) {
  const url = new URL(server)
  assert.equal(url.protocol, 'https:')
  assert.ok(!url.username && !url.password && !url.search && !url.hash)
  const response = await fetch(server.replace(/\/+$/, '') + path, {
    headers, redirect: 'error', signal: AbortSignal.timeout(15000)
  })
  assert.equal(response.status, 200)
  return response.json()
}

test('ONES 测试项目工作项与评论', async () => {
  const { boardItemOf, commentDto, ask } = entry('ones', ['boardItemOf', 'commentDto', 'ask'])
  const server = required('ONES_SERVER')
  const team = required('ONES_TEAM')
  const projectID = required('ONES_PROJECT')
  const headers = { Authorization: 'Bearer ' + required('ONES_TOKEN') }
  const path = '/openapi/v2/project/issues'
  const result = await read(server, path + ask({ teamID: team, projectID, limit: 10 }), headers)
  assert.ok(result.list.length)
  const issue = result.list[0]
  assert.ok(issue.project.id === projectID)
  const item = boardItemOf(issue, { server, team }, '', 'zh-CN')
  assert.ok(item.url.endsWith('/task/' + issue.id))
  const comments = await read(server, path + '/' + encodeURIComponent(issue.id) + '/comments' + ask({ teamID: team }), headers)
  for (const comment of comments.list) assert.equal(typeof commentDto(comment).text, 'string')
})

test('GitLab 测试项目议题与合并请求', async () => {
  const { projectIn, base, lines } = entry('gitlab', ['projectIn', 'base', 'lines'])
  const server = required('GITLAB_SERVER')
  const project = projectIn(required('GITLAB_PROJECT'), server)
  assert.ok(project)
  const headers = process.env.GITLAB_TOKEN ? { 'private-token': process.env.GITLAB_TOKEN } : {}
  for (const [resource, kind] of [['issues', 'issue'], ['merge_requests', 'merge']]) {
    const rows = await read(server, '/api/v4' + base(project) + '/' + resource + '?per_page=10', headers)
    assert.ok(Array.isArray(rows))
    assert.ok(lines(project, rows, kind).includes(project))
  }
})
