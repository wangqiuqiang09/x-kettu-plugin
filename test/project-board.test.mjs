import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectBoard, shop, site } from '../test-support/project-board.mjs'

test('同一窗口在列表、详情和父工作项间前进后退时忽略旧页面操作', async (t) => {
  const { plugin, close } = await projectBoard()
  t.after(close)
  const send = async (message) => {
    await plugin.emit('ui.message', { view: 'ones', frame: 'sidebar', params: {}, locale: 'zh-CN', message })
    return plugin.posted.splice(0).map(({ message }) => JSON.parse(message.part))
  }
  const [board] = await send({ type: 'load', page: 'ones', generation: 1, project: shop.id })
  const id = board.items[0].id
  const [detail] = await send({ type: 'load', page: 'issue', generation: 2, id })
  assert.equal(detail.key, 'SHOP-1')
  const [parent] = await send({ type: 'load', page: 'issue', generation: 3, id: detail.related.parent.id })
  assert.equal(parent.key, 'SHOP-2')
  assert.deepEqual(await send({ type: 'load', page: 'ones', generation: 1 }), [])
  const [child] = await send({ type: 'load', page: 'issue', generation: 4, id })
  assert.equal(child.key, 'SHOP-1')
  const [back] = await send({ type: 'load', page: 'ones', generation: 5, project: shop.id })
  assert.equal(back.items[0].id, id)
  await send({ type: 'open-native', generation: 4 })
  assert.equal(plugin.opened.length, 0)
  const [forward] = await send({ type: 'load', page: 'issue', generation: 6, id })
  assert.equal(forward.id, id)
  await send({ type: 'open-native', generation: 6 })
  assert.equal(plugin.opened.at(-1).params.id, id)
})

test('项目筛选覆盖混合分页、编号索引、个人列表和切换后的搜索', async (t) => {
  const { plugin, close } = await projectBoard()
  t.after(close)
  const send = async (message) => {
    await plugin.emit('ui.message', { view: 'ones', frame: 'board', params: {}, locale: 'zh-CN', message })
    return plugin.posted.splice(0).map(({ message }) => JSON.parse(message.part))
  }
  const [initial] = await send({ type: 'load', generation: 1, project: shop.id })
  assert.deepEqual(initial.warnings, [])
  assert.deepEqual(initial.items.map((item) => item.key), ['SHOP-1'])
  assert.deepEqual(initial.mine.map((item) => item.key), ['SHOP-1'])
  assert.equal(plugin.storage.get('index')[shop.id][1], initial.items[0].id)
  const [next] = await send({ type: 'select-project', generation: 2, project: site.id })
  assert.deepEqual(next.items.map((item) => item.key), ['SITE-1'])
  assert.deepEqual(next.mine.map((item) => item.key), ['SITE-1'])
  assert.equal(plugin.storage.get('index')[site.id][1], next.items[0].id)
  assert.deepEqual(await send({ type: 'select-project', generation: 1, project: shop.id }), [])
  const [other] = await send({ type: 'server-search', generation: 2, query: 'SHOP-1' })
  assert.deepEqual(other.items, [])
  const [own] = await send({ type: 'server-search', generation: 2, query: 'SITE-1' })
  assert.deepEqual(own.items.map((item) => item.key), ['SITE-1'])
})

test('连续切换时只返回最后选择的项目，重新打开后保留该选择', async (t) => {
  const { plugin, close } = await projectBoard()
  t.after(close)
  const send = (message) => plugin.emit('ui.message', { view: 'ones', frame: 'board', params: {}, locale: 'zh-CN', message })
  await Promise.all([
    send({ type: 'load', generation: 1 }),
    send({ type: 'select-project', generation: 2, project: shop.id }),
    send({ type: 'select-project', generation: 3, project: site.id }),
  ])
  assert.deepEqual(plugin.posted.map(({ message }) => message.generation), [3])
  await send({ type: 'load', generation: 4 })
  const board = JSON.parse(plugin.posted.at(-1).message.part)
  assert.equal(board.project.id, site.id)
  assert.deepEqual(board.items.map((item) => item.key), ['SITE-1'])
})

test('原生视图的缺陷、个人列表和搜索使用显式选择的项目', async (t) => {
  const { plugin, close } = await projectBoard()
  t.after(close)
  plugin.setSetting('defaultProject', 'SITE')
  const request = { view: 'ones-native', params: { project: shop.id }, locale: 'zh-CN' }
  const board = await plugin.hook('view.data', request)
  const tabs = board.blocks.find((block) => block.type === 'tabs').tabs
  for (const id of ['mine', 'bugs']) {
    const rows = tabs.find((tab) => tab.id === id).blocks[0].rows
    assert.deepEqual(rows.map((row) => row.title), ['商城下单失败'])
  }
  const { open } = await plugin.hook('view.action', { ...request, action: 'search', values: { find: '失败' } })
  const found = await plugin.hook('view.data', { ...open, locale: 'zh-CN' })
  assert.equal(found.blocks[0].fields[0].value, '失败')
  assert.deepEqual(found.blocks[1].rows.map((row) => row.title), ['商城下单失败'])
})
