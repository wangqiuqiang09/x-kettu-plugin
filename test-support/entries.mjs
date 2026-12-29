import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

export function entry(id, names) {
  const source = readFileSync(new URL('../' + id + '/sh.kettu/main.js', import.meta.url), 'utf8')
  const file = ts.createSourceFile('main.js', source, ts.ScriptTarget.ES2022)
  const declarations = file.statements
    .filter(node => ts.isFunctionDeclaration(node) || ts.isVariableStatement(node))
    .map(node => node.getText(file))
  return runInNewContext([...declarations, ';({' + names.join(',') + '})'].join('\n'))
}
