import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { launchBrowser } from './browser.mjs'

export async function projectBoard(t) {
  const files = new Map()
  for (const file of ['board.html', 'navigation.js', 'board.js', 'creator.js', 'issue.js', 'ones.css']) {
    files.set('/' + file, readFileSync(new URL('../ones/sh.kettu/ui/' + file, import.meta.url)))
  }
  const server = createServer(({ url }, response) => {
    if (!files.has(url)) return response.writeHead(404).end()
    const type = url.endsWith('.js') ? 'javascript' : url.split('.').pop()
    response.setHeader('Content-Type', 'text/' + type + '; charset=utf-8')
    response.end(files.get(url))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  t.after(() => assert.deepEqual(errors, []))
  await page.goto('http://127.0.0.1:' + server.address().port + '/board.html')
  return page
}
