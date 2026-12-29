import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entry } from '../test-support/entries.mjs'

const { projectIn, pathOf, lines } = entry('gitlab', ['projectIn', 'pathOf', 'lines'])

test('GitLab 自建站点项目解析与议题路由', () => {
  const server = 'https://git.example/root'
  assert.equal(projectIn('https://other.example/team/product', server), null)
  for (const remote of ['git@git.example:team/product.git', server + '/team/product.git']) {
    const project = projectIn(remote, server)
    assert.equal(project, 'team/product')
    assert.equal(pathOf({ project, kind: 'issue', number: '8' }), '/projects/team%2Fproduct/issues/8')
    assert.match(lines(project, [{ iid: 8, title: '测试', state: 'opened', updated_at: '2026-01-01' }], 'issue'), /#8 \[opened\] 测试/)
  }
})
