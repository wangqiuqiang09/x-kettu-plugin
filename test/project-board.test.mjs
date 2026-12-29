import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectBoard } from '../test-support/ones-project-board.mjs'

test('ONES 项目选择与前进后退', async t => {
  const page = await projectBoard(t)
  const projects = [{ id: 'shop', name: '商城' }, { id: 'site', name: '网站' }]
  const render = index => page.evaluate(async ({ projects, index }) => {
    const board = await import('./board.js')
    board.receive('board', { configured: true, projects, project: projects[index], items: [] })
  }, { projects, index })
  await render(0)
  assert.equal(await page.isDisabled('#back'), true)
  await page.selectOption('#project', 'site')
  await render(1)
  assert.equal(await page.inputValue('#project'), 'site')
  await page.click('#back')
  await render(0)
  assert.equal(await page.isEnabled('#forward'), true)
  await page.click('#forward')
  assert.equal(await page.isDisabled('#forward'), true)
})
