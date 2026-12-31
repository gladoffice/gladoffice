#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// What an app or package needs, for people who take a part of GladOffice (docs/FORKING.md).
//
//   node tools/parts.mjs subtitles            the packages, folders and data of one part
//   node tools/parts.mjs subtitles --json     the same as JSON
//   node tools/parts.mjs subtitles --dirs     only the folders to copy, one a line
//   node tools/parts.mjs --all                the table in docs/FORKING.md
//   node tools/parts.mjs --all --write        write that table; --check fails when it is old
//
// "Needs" is what the shipped source imports, types included, plus package.json
// `dependencies`. What only `devDependencies` name is listed apart: a copy without those
// packages works once their lines are taken out of package.json.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isShippedSource, listWorkspaces, packageGraphs, specifiers } from './check-imports.mjs'
import { FOLDERS } from './packs/packs-lib.mjs'

const GUIDE = 'docs/FORKING.md'
const BEGIN = '<!-- parts-table:begin -->'
const END = '<!-- parts-table:end -->'
/** Built, not in git and not in a pack. */
const BUILT = { 'packages/xlsx-wasm': 'packages/xlsx-wasm/generated/' }
const TEXT = /\.(ts|tsx|mts|js|mjs|svelte|css|json)$/

/** Every name reachable from `start`; `without` is not entered. */
export function closure(graph, start, without) {
  const found = new Set([start])
  for (const name of found) {
    for (const next of graph.get(name) ?? []) if (next !== without) found.add(next)
  }
  return found
}

/** The shortest chain of names from `start` to `goal`. */
export function chain(graph, start, goal) {
  const from = new Map([[start, undefined]])
  for (const name of from.keys()) {
    if (name === goal) break
    for (const next of graph.get(name) ?? []) if (!from.has(next)) from.set(next, name)
  }
  const out = []
  for (let name = goal; name; name = from.get(name)) out.unshift(name)
  return out
}

function trackedFiles(root) {
  const git = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 28 })
  if (git.status !== 0) throw new Error('tools/parts.mjs lists files with git: run it in a clone')
  return git.stdout.split('\n').filter((file) => file && existsSync(join(root, file)))
}

/** The workspaces, who needs whom, and the tracked files of each. */
export function readRepository(root) {
  const workspaces = listWorkspaces(root)
  const { types, manifests } = packageGraphs(root)
  const names = new Set(workspaces.map((ws) => ws.name))
  const needs = new Map()
  for (const ws of workspaces) {
    const declared = Object.keys(ws.json.dependencies ?? {}).filter((name) => names.has(name))
    needs.set(ws.name, new Set([...types.get(ws.name), ...declared]))
  }
  const files = new Map(workspaces.map((ws) => [ws.dir, /** @type {string[]} */ ([])]))
  for (const file of trackedFiles(root)) {
    files.get(file.split('/').slice(0, 2).join('/'))?.push(file)
  }
  return { root, workspaces, needs, manifests, files }
}

/** The import that makes `from` need `to`: a static one before one on use. */
function importOf(repo, from, to) {
  let onUse
  for (const file of repo.files.get(from.dir)) {
    if (!/\.(ts|tsx|mts|js|mjs|svelte)$/.test(file)) continue
    if (!isShippedSource(file.slice(from.dir.length + 1))) continue
    const text = readFileSync(join(repo.root, file), 'utf8')
    if (!text.includes(to.name)) continue
    for (const { line, spec, type } of specifiers(text)) {
      if (spec !== to.name && !spec.startsWith(`${to.name}/`)) continue
      const at = `${file}:${line}`
      const code = text.split('\n')[line - 1]
      if (!type && !/\bimport\s*\(/.test(code)) return `${at} (${spec})`
      onUse ??= `${at} (${spec}${type ? ', type only' : ', loaded on use'})`
    }
  }
  return onUse ?? `${from.dir}/package.json`
}

/** Files and folders outside every workspace that a workspace's files name by relative path. */
function outside(repo, dir) {
  const shipped = new Set()
  const tests = new Set()
  for (const file of repo.files.get(dir)) {
    if (!TEXT.test(file)) continue
    const text = readFileSync(join(repo.root, file), 'utf8')
    for (const [path] of text.matchAll(/(?:\.\.\/)+(?:tools|fixtures|e2e|tsconfig)[\w./-]*/g)) {
      const target = posix.join(posix.dirname(file), path)
      const [top, second] = target.split('/')
      if (!/^(tools|fixtures|e2e|tsconfig[\w.]*\.json)$/.test(top)) continue
      if (!existsSync(join(repo.root, target.replace(/[./]+$/, '')))) continue
      const folder = top === 'tools' && second && !/\.\w+$/.test(second)
      const name =
        top === 'fixtures' || top === 'e2e' ? `${top}/` : folder ? `${top}/${second}/` : target
      ;(isShippedSource(file.slice(dir.length + 1)) ? shipped : tests).add(name)
    }
  }
  return { shipped, tests }
}

/**
 * The part `query` names: a folder (`apps/pdf`), its last piece (`pdf`) or a package name.
 * `imports` false leaves out the import behind each package, which takes most of the time.
 */
export function describePart(repo, query, { imports = true } = {}) {
  const wanted = query.replace(/\/$/, '')
  const matches = repo.workspaces.filter(
    (ws) => ws.dir === wanted || ws.name === wanted || ws.dir.endsWith(`/${wanted}`),
  )
  if (matches.length !== 1) throw new Error(`no app or package "${query}"`)
  const [root] = matches
  const byName = new Map(repo.workspaces.map((ws) => [ws.name, ws]))
  const all = closure(repo.needs, root.name)
  const packages = [...all].map((name) => {
    const ws = byName.get(name)
    const bytes = repo.files
      .get(ws.dir)
      .reduce((sum, file) => sum + statSync(join(repo.root, file)).size, 0)
    if (name === root.name) return { dir: ws.dir, name, what: ws.json.description, bytes }
    const path = chain(repo.needs, root.name, name)
    // what would go too if nothing imported this package
    const brings = all.size - closure(repo.needs, root.name, name).size - 1
    return {
      dir: ws.dir,
      name,
      what: ws.json.description,
      bytes,
      brings,
      through: path.map((step) => byName.get(step).dir),
      ...(imports ? { because: importOf(repo, byName.get(path.at(-2)), ws) } : {}),
    }
  })
  packages.sort(
    (a, b) =>
      Number(b.name === root.name) - Number(a.name === root.name) || a.dir.localeCompare(b.dir),
  )
  const dirs = packages.map((p) => `${p.dir}/`)
  const inside = (path) => dirs.some((dir) => path.startsWith(dir))
  const shipped = new Set()
  const tests = new Set()
  for (const { dir } of packages) {
    const found = outside(repo, dir)
    for (const name of found.shipped) shipped.add(name)
    for (const name of found.tests) tests.add(name)
  }
  return {
    part: root.dir,
    packages,
    neededBy: repo.workspaces
      .filter((ws) => repo.needs.get(ws.name).has(root.name))
      .map((ws) => ws.dir),
    onlyForTests: [...closure(repo.manifests, root.name)]
      .filter((name) => !all.has(name))
      .map((name) => byName.get(name).dir)
      .sort(),
    outside: [...shipped].sort(),
    outsideForTestsAndScripts: [...tests].filter((name) => !shipped.has(name)).sort(),
    packs: Object.keys(FOLDERS).filter((group) => inside(FOLDERS[group])),
    built: Object.entries(BUILT)
      .filter(([dir]) => inside(`${dir}/`))
      .map(([, folder]) => folder),
  }
}

/** Packages that bring at least two others, the biggest first. */
const heavy = (part) =>
  part.packages.filter((p) => p.brings >= 2).sort((a, b) => b.brings - a.brings)

const megabytes = (bytes) => `${(bytes / 2 ** 20).toFixed(1)} MB`

function print(part) {
  const total = part.packages.reduce((sum, p) => sum + p.bytes, 0)
  const lines = [
    `${part.part} needs ${part.packages.length - 1} other packages (${megabytes(total)} in git)`,
    '',
  ]
  for (const p of part.packages) {
    lines.push(`  ${p.dir.padEnd(26)}${megabytes(p.bytes).padStart(9)}  ${p.what ?? ''}`)
  }
  const list = (title, items) =>
    items.length && lines.push('', title, ...items.map((i) => `  ${i}`))
  list(
    'What brings the most (packages that would go with it, and the first import that needs it):',
    heavy(part)
      .slice(0, 8)
      .map((p) => `${p.dir}: ${p.brings}\n    ${p.through.join(' > ')}\n    ${p.because}`),
  )
  list('Needed by (what stays in the way when you take it out):', part.neededBy)
  list('Outside the packages, in shipped code:', part.outside)
  list('Outside the packages, in tests, scripts and settings:', part.outsideForTestsAndScripts)
  list(
    'Data that is not in git (node tools/packs/packs.mjs fetch --group <group,...>):',
    part.packs.map((group) => `${group}: ${FOLDERS[group]}`),
  )
  list('Built, not in git (bun run build:wasm):', part.built)
  list('Only in devDependencies (take the lines out, or copy these too):', part.onlyForTests)
  return lines.join('\n')
}

/** The table of docs/FORKING.md: every app, and the packages that are a product of their own. */
export function table(repo) {
  const parts = repo.workspaces.filter(
    ({ dir }) =>
      (dir.startsWith('apps/') && dir !== 'apps/web') ||
      /^packages\/(artboard|image-editor|cli|ebook|viewer-(?!kit).*)$/.test(dir),
  )
  const rows = parts.map(({ dir }) => {
    const part = describePart(repo, dir, { imports: false })
    const most = heavy(part)
      .slice(0, 3)
      .map((p) => `${p.dir.replace('packages/', '')} (+${p.brings})`)
    const data = [...part.packs, ...part.built.map((folder) => folder.split('/')[1])]
    return `| \`${dir}\` | ${part.packages.length - 1} | ${most.join(', ')} | ${data.join(', ')} |`
  })
  return [
    '| Part | Other packages | What brings the most | Data and built files |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

/** A table without the padding Prettier gives it. */
const plain = (text) => text.replace(/ +/g, ' ').replace(/-{3,}/g, '---').trim()

export function guideTable(root) {
  const text = readFileSync(join(root, GUIDE), 'utf8')
  const start = text.indexOf(BEGIN)
  const end = text.indexOf(END)
  if (start < 0 || end < start) throw new Error(`${GUIDE} has no parts table`)
  return { text, start: start + BEGIN.length, end }
}

/** True when the table in the guide is the one `table` makes. */
export function guideIsCurrent(root, made) {
  const { text, start, end } = guideTable(root)
  return plain(text.slice(start, end)) === plain(made)
}

function main(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const query = argv.find((arg) => !arg.startsWith('--'))
  if (!query && !argv.includes('--all')) {
    console.error(
      'usage: node tools/parts.mjs <app or package> [--json|--dirs] | --all [--json|--write|--check]',
    )
    return 1
  }
  const repo = readRepository(root)
  if (query) {
    const part = describePart(repo, query, { imports: !argv.includes('--dirs') })
    if (argv.includes('--dirs')) console.log(part.packages.map((p) => p.dir).join('\n'))
    else console.log(argv.includes('--json') ? JSON.stringify(part, null, 2) : print(part))
    return 0
  }
  if (argv.includes('--json')) {
    const parts = repo.workspaces.map(({ dir }) => describePart(repo, dir))
    console.log(JSON.stringify(parts, null, 2))
    return 0
  }
  const made = table(repo)
  if (argv.includes('--write')) {
    const { text, start, end } = guideTable(root)
    writeFileSync(join(root, GUIDE), `${text.slice(0, start)}\n\n${made}\n\n${text.slice(end)}`)
    console.log(`${GUIDE} written: now run prettier --write ${GUIDE}`)
  } else if (argv.includes('--check')) {
    if (!guideIsCurrent(root, made)) {
      console.error(`${GUIDE}: the parts table is old; run bun run gen:parts`)
      return 1
    }
    console.log(`${GUIDE}: the parts table is current`)
  } else console.log(made)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2))
