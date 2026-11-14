// SPDX-License-Identifier: Apache-2.0
/**
 * Compare our hand-written base styles with the reset they replace, rule by rule, as
 * each app's Tailwind build emits them (artboard: src/reset.css against Tailwind's
 * preflight; pdf: src/app/base.css against the preflight of `@import 'tailwindcss'`).
 *
 *   node tools/untailwind/check-base.mjs
 *
 * Prints the rules that differ. Expected differences: font-family and font settings
 * written as the values Tailwind's variables held, and quote style.
 */
import { compile } from '@tailwindcss/node'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import postcss from 'postcss'
import { ROOT } from './oracle.mjs'

async function baseRules(css, base) {
  const compiler = await compile(css, { base, onDependency() {} })
  const out = compiler.build([])
  const rules = []
  postcss.parse(out).walkAtRules('layer', (layer) => {
    if (layer.params !== 'base' || !layer.nodes) return
    layer.walkRules((r) => {
      const at = []
      for (let p = r.parent; p && p !== layer; p = p.parent)
        if (p.type === 'atrule') at.unshift(`@${p.name} ${p.params.replace(/\s+/g, ' ')}`)
      const decls = r.nodes
        .filter((n) => n.type === 'decl')
        .map((d) => `${d.prop}: ${d.value.replace(/\s+/g, ' ').replaceAll('"', "'")}${d.important ? ' !important' : ''}`)
      rules.push(`${at.join(' ')} ${r.selectors.join(', ').replaceAll('"', "'")} { ${decls.join('; ')} }`.trim())
    })
  })
  return rules
}

const cases = [
  {
    name: 'artboard',
    entry: 'packages/artboard/tools/tailwind.css',
    before: (css) => css.replace("'../src/reset.css'", "'tailwindcss/preflight.css'"),
  },
  {
    name: 'pdf',
    entry: 'apps/pdf/src/app/styles.css',
    before: () => "@import 'tailwindcss';",
  },
]
let differences = 0
for (const c of cases) {
  const entry = join(ROOT, c.entry)
  const css = readFileSync(entry, 'utf8')
  const a = await baseRules(c.before(css), dirname(entry))
  const b = await baseRules(css, dirname(entry))
  console.log(`== ${c.name}: ${a.length} rules before, ${b.length} now`)
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) {
      differences++
      console.log(`- ${a[i]}\n+ ${b[i]}`)
    }
}
console.log(differences ? `${differences} rule(s) differ` : 'identical')
