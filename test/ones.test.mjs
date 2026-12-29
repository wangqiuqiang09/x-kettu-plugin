import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entry } from '../test-support/entries.mjs'

const { boardItemOf, commentDto } = entry('ones', ['boardItemOf', 'commentDto'])

test('ONES 看板分类、工作项地址与评论时间', () => {
  const spot = { server: 'https://ones.example', team: 'team' }
  const createTime = 1700000000000000
  for (const [name, category] of [['缺陷', 'bugs'], ['审批', 'approvals'], ['任务', 'tasks'], ['需求', 'others']]) {
    const issue = { id: 'work', project: { id: 'site' }, issueType: { name }, createTime }
    const item = boardItemOf(issue, spot, '', 'zh-CN')
    assert.equal(item.category, category)
    assert.equal(item.url, 'https://ones.example/#/team/team/project/site/task/work')
    assert.equal(item.createdAt, createTime / 1000)
  }
  const comment = commentDto({ text: '<p>已完成</p>', createTime })
  assert.equal(comment.text, '已完成')
  assert.equal(comment.createdAt, createTime / 1000)
})
