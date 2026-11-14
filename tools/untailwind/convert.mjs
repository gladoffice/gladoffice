// SPDX-License-Identifier: Apache-2.0
/**
 * Replace Tailwind utilities in Svelte components with one named class per element and
 * plain CSS in the component's <style>, computed by Tailwind itself (temporary tool, for
 * the move away from Tailwind; delete the folder when that is done).
 *
 *   node tools/untailwind/convert.mjs <artboard|pdf> [--dry] [--paper] <file.svelte ...>
 *   node tools/untailwind/convert.mjs <artboard|pdf> --scan        report every component
 *   node tools/untailwind/convert.mjs <artboard|pdf> --scan-ts     class-like strings in TS
 *   node tools/untailwind/convert.mjs <artboard|pdf> --css "<classes>" [--name n] [--global] [--paper]
 *       the plain CSS of one class list, for conversions by hand (TS strings, class props);
 *       --global writes a global stylesheet rule (artboard: under .gladoffice-artboard)
 *
 * --dry prints the diff and the report without writing. --paper treats the files as
 * document content (pdf: inside .pdf-paper). Without --paper, pdf files rendered inside a
 * .pdf-paper element (found from PageView down) are treated as paper automatically.
 * --json prints the report as JSON.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import prettier from 'prettier'
import { parse } from 'svelte/compiler'
import { makeEnv, printRules, Sheet } from './cascade.mjs'
import { convertComponent } from './component.mjs'
import { loadApp, ROOT } from './oracle.mjs'

function svelteFiles(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) out.push(...svelteFiles(p))
    else if (e.name.endsWith('.svelte')) out.push(p)
  }
  return out
}

/** class names hand-written global CSS of the app uses */
function globalClasses(oracle) {
  const out = new Set()
  for (const r of oracle.globals) r.ast.walkClasses((c) => out.add(c.value))
  return out
}

/** pdf: components rendered inside a .pdf-paper element, and everything they render */
export function paperFiles(oracle) {
  if (oracle.name !== 'pdf') return new Set()
  const src = join(ROOT, oracle.app.src)
  const files = svelteFiles(src)
  const graph = new Map()
  const roots = new Set()
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    let ast
    try {
      ast = parse(source, { modern: true })
    } catch {
      continue
    }
    const imports = new Map()
    for (const n of ast.instance?.content.body ?? [])
      if (n.type === 'ImportDeclaration' && String(n.source.value).endsWith('.svelte')) {
        const spec = String(n.source.value)
        const path = spec.startsWith('@/') ? join(src, spec.slice(2)) : resolve(dirname(file), spec)
        for (const sp of n.specifiers) imports.set(sp.local.name, path)
      }
    const all = new Set()
    const inPaper = new Set()
    const walk = (node, paper) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) return node.forEach((n) => walk(n, paper))
      let p = paper
      if (node.type === 'RegularElement') {
        const cls = node.attributes.find((a) => a.type === 'Attribute' && a.name === 'class')
        const text = Array.isArray(cls?.value) ? cls.value.map((v) => v.data ?? '').join(' ') : ''
        if (/(^|\s)pdf-paper(\s|$)/.test(text)) p = true
      }
      if (node.type === 'Component' && imports.has(node.name)) {
        all.add(imports.get(node.name))
        if (p) inPaper.add(imports.get(node.name))
      }
      for (const k of Object.keys(node)) if (k !== 'metadata') walk(node[k], p)
    }
    walk(ast.fragment, false)
    graph.set(file, all)
    for (const f of inPaper) roots.add(f)
  }
  const paper = new Set()
  const queue = [...roots]
  while (queue.length) {
    const f = queue.pop()
    if (paper.has(f)) continue
    paper.add(f)
    for (const g of graph.get(f) ?? []) queue.push(g)
  }
  return paper
}

/** definitions the converted CSS reads that the app's theme file does not hold yet */
function missingDefinitions(oracle, needs) {
  const css = readFileSync(join(ROOT, oracle.app.theme), 'utf8')
  const defined = new Set([...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map((m) => m[1]))
  return [...needs].filter(([name]) => !defined.has(name))
}

async function format(file, before, after) {
  const config = (await prettier.resolveConfig(file)) ?? {}
  const options = { ...config, filepath: file, parser: 'svelte', plugins: ['prettier-plugin-svelte'] }
  try {
    if (!(await prettier.check(before, options))) return after
    return await prettier.format(after, options)
  } catch {
    return after
  }
}

function diff(file, before, after) {
  const dir = join(ROOT, '..', 'tmp', 'untailwind-dry')
  execFileSync('mkdir', ['-p', dir])
  const a = join(dir, 'before.svelte')
  const b = join(dir, 'after.svelte')
  writeFileSync(a, before)
  writeFileSync(b, after)
  try {
    execFileSync('git', ['diff', '--no-index', '--color=never', a, b], { encoding: 'utf8' })
    return ''
  } catch (e) {
    return String(e.stdout).replaceAll(a, file).replaceAll(b, file)
  }
}

/** TS string literals that read like class lists (for --scan-ts) */
function scanTs(oracle) {
  const out = []
  const src = join(ROOT, oracle.app.src)
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (!/\/export$/.test(p)) walk(p)
      } else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) {
        const text = readFileSync(p, 'utf8')
        for (const m of text.matchAll(/(['"`])((?:(?!\1)[^\\\n]){3,})\1/g)) {
          const tokens = m[2].trim().split(/\s+/)
          if (tokens.length < 2 && !/[:[]/.test(m[2])) continue
          const utils = tokens.filter((t) => oracle.rules(t))
          if (utils.length >= Math.max(2, tokens.length / 2)) {
            const line = text.slice(0, m.index).split('\n').length
            out.push(`${relative(ROOT, p)}:${line}  ${m[2].slice(0, 100)}`)
          }
        }
      }
    }
  }
  walk(src)
  return out
}

async function main() {
  const args = process.argv.slice(2)
  const appName = args.shift()
  const flags = new Set(args.filter((a) => a.startsWith('--')))
  let files = args.filter((a) => !a.startsWith('--')).map((f) => resolve(f))
  if (flags.has('--css')) files = []
  if (!appName || (!files.length && !['--scan', '--scan-ts', '--css'].some((f) => flags.has(f)))) {
    console.error('usage: node tools/untailwind/convert.mjs <artboard|pdf> [--dry] [--paper] [--json] <file.svelte ...>')
    console.error('       node tools/untailwind/convert.mjs <artboard|pdf> --scan | --scan-ts')
    process.exit(2)
  }
  const oracle = await loadApp(appName)
  if (flags.has('--css')) {
    const list = process.argv[process.argv.indexOf('--css') + 1].trim().split(/\s+/)
    const at = process.argv.indexOf('--name')
    const name = at > 0 ? process.argv[at + 1] : 'name'
    const scope = flags.has('--global') ? (appName === 'artboard' ? '.gladoffice-artboard' : '') : null
    const sheet = new Sheet(oracle, scope)
    const env = makeEnv(oracle, { paper: flags.has('--paper') })
    const unknown = list.filter((c) => !oracle.rules(c))
    sheet.match([name], list.filter((c) => oracle.rules(c)), env)
    console.log(printRules(sheet.rules, ''))
    for (const n of [...env.notes, ...sheet.problems]) console.error(`note: ${n}`)
    if (unknown.length) console.error(`not utilities: ${unknown.join(' ')}`)
    const missing = missingDefinitions(oracle, env.needs)
    for (const [k, v] of missing) console.error(`define in ${oracle.app.theme}: ${k}: ${v}`)
    return
  }
  if (flags.has('--scan-ts')) {
    console.log(scanTs(oracle).join('\n'))
    return
  }
  const scan = flags.has('--scan')
  if (scan) files = svelteFiles(join(ROOT, oracle.app.src))
  const write = !flags.has('--dry') && !scan
  const paper = paperFiles(oracle)
  const classes = globalClasses(oracle)
  const report = []
  const needs = new Map()
  for (const path of files) {
    if (!existsSync(path)) {
      console.error(`no such file: ${path}`)
      process.exitCode = 1
      continue
    }
    const file = relative(ROOT, path)
    if (!file.startsWith(oracle.app.src + '/')) {
      console.error(`${file} is not under ${oracle.app.src}`)
      process.exitCode = 1
      continue
    }
    const before = readFileSync(path, 'utf8')
    let result
    try {
      result = convertComponent(oracle, before, {
        file,
        paper: flags.has('--paper') || paper.has(path),
        globalClasses: classes,
      })
    } catch (e) {
      report.push({ file, line: 0, category: 'error', message: e.stack ?? String(e) })
      continue
    }
    report.push(...result.report)
    for (const [k, v] of result.needs) needs.set(k, v)
    if (!result.changed) continue
    const after = await format(path, before, result.output)
    if (write) writeFileSync(path, after)
    else if (!scan) console.log(diff(file, before, after))
  }
  const missing = missingDefinitions(oracle, needs)
  for (const [name, value] of missing)
    report.push({
      file: oracle.app.theme,
      line: 0,
      category: 'theme-def',
      message: `define ${name}: ${value}`,
    })
  if (flags.has('--json')) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  const byCat = new Map()
  for (const r of report) {
    if (!byCat.has(r.category)) byCat.set(r.category, [])
    byCat.get(r.category).push(r)
  }
  for (const [cat, items] of byCat) {
    console.log(`\n== ${cat} (${items.length})`)
    for (const r of items) console.log(`${r.file}:${r.line}  ${r.message}`)
  }
  if (!report.length) console.log('nothing to report')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()

