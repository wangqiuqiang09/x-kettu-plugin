import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

const ROOT = path.resolve(import.meta.dirname, '..')

test('custom UI assets align with GitLab theme tokens, support locale/theme hooks, and avoid innerHTML', () => {
  const css = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui/ones.css'), 'utf8')
  for (const token of ['--paper:', '--ink:', '--muted:', '--edge:', '--soft:', '--blue:', '--range:', '--green:', '--red:', '--amber:', '--purple:', '--add:', '--del:', '--key:', '--str:', ':root.dark', '@media (max-width: 720px)']) {
    assert.ok(css.includes(token), `missing CSS token/rule ${token}`)
  }
  for (const file of ['board.js', 'creator.js', 'issue.js', 'navigation.js']) {
    const js = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui', file), 'utf8')
    assert.ok(!js.includes('innerHTML'), `${file} must not use innerHTML`)
  }
  const navigation = readFileSync(path.join(ROOT, 'ones/sh.kettu/ui/navigation.js'), 'utf8')
  assert.match(navigation, /host\.onTheme\(/)
  assert.match(navigation, /host\.onLocale/)
})
