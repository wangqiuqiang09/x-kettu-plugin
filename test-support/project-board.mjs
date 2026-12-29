import { createServer } from 'node:http'
import { once } from 'node:events'
import { load } from './load.mjs'

export const shop = { id: '9BUysSgA7kM2pQ4e', identifier: 'SHOP', name: '商城' }
export const site = { id: 'RhT5cD3eZx8LmNPb', identifier: 'SITE', name: '网站' }
const assignee = { id: '9BUysSgA', name: 'Ann' }
const bug = (id, project, title) => ({
  id, project, title, number: 1, assignee, issueType: { name: '缺陷' }, status: { name: '新建', category: 'to_do' },
})
const issues = [
  bug('9BUysSgAWenQfX01', site, '网站登录失败'),
  bug('9BUysSgAWenQfX02', undefined, '缺少项目信息'),
  { ...bug('9BUysSgAWenQfX03', shop, '商城下单失败'), parent: { id: '9BUysSgAWenQfX04', name: '商城订单管理' } },
]
const parent = { ...bug('9BUysSgAWenQfX04', shop, '商城订单管理'), number: 2, issueType: { name: '需求' } }

export async function projectBoard() {
  const server = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://localhost')
    const send = (data) => res.end(JSON.stringify(data))
    if (pathname === '/oauth2/introspect') return send({ active: true, sub: assignee.id })
    if (pathname === '/openapi/v2/project/projects') return send({ list: [shop, site] })
    if (pathname === '/openapi/v2/project/issues') {
      const offset = Number(searchParams.get('cursor'))
      return send({ list: issues.slice(offset, offset + 2), pageInfo: { hasNextPage: offset + 2 < issues.length, endCursor: String(offset + 2) } })
    }
    if (pathname.endsWith('/comments')) return send({ list: [] })
    if (searchParams.get('action') === 'executableWorkflow') return send([])
    const issue = [...issues, parent].find((item) => pathname === '/openapi/v2/project/issues/' + item.id)
    if (issue) return send(issue)
    if (pathname.endsWith('/sprints')) return send({ list: [] })
    if (pathname.endsWith('/endpoints')) return send({})
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const plugin = load('ones', {
    settings: { server: 'http://127.0.0.1:' + server.address().port, team: '2oF4mAeA' },
    secrets: { token: 'local' },
    async fetch({ url, method, headers, raw }) {
      const response = await fetch(url, { method, headers, body: raw })
      return { status: response.status, body: await response.text() }
    },
  })
  return { plugin, close: () => server.close() }
}
