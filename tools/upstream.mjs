// SPDX-License-Identifier: Apache-2.0
// The engine packages' upstream history (UPSTREAM.md, which has the runbook).
//
// Every engine has a line of vendor commits: upstream's package alone, at one upstream commit,
// after the rules of vendorText. The commits are parents of ours, so git merges an update from
// the right base in any full clone. A rebase or a squash loses them: merge these branches.
//
//   node tools/upstream.mjs update <engine> <upstream commit>   merge an update, not committed
//   node tools/upstream.mjs check                               our distance from upstream
//   node tools/upstream.mjs lost <engine> <commit before>       our changes that are gone since then
//   node tools/upstream.mjs init <engine> <upstream commit>     the first vendor commit
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import ts from 'typescript'

export const ENGINES = [
  'zip-gate',
  'font-metrics',
  'html2docx',
  'file-parse',
  'pdf2docx',
  'pptx-engine',
  'pptx-ops',
  'pptx-render',
  'xlsx-gateway',
  'xlsx-engine',
  'docx-engine',
]
/** Where an engine lives; the Rust reader of workbooks is no package */
export const folderOf = (engine) =>
  engine === 'xlsx-engine' ? 'apps/sheets/native/xlsx-engine/' : `packages/${engine}/`
/** the engines whose source runs in a browser, where Buffer is a package and no global */
const BROWSER = new Set(['pptx-engine', 'pptx-ops', 'pptx-render', 'xlsx-gateway'])

/** the engines entered through src/glad/index.ts, which has ours around upstream's */
const OUR_ENTRY = ['zip-gate', 'pptx-engine', 'pptx-render']
/**
 * names in upstream's files that ours stand in for, most of them imports: the files, theirs, ours
 * @type {[RegExp, RegExp, string][]}
 */
const STAND_INS = [
  [/^packages\/pptx-engine\/src\/[^/]+\.ts$/, /'node:(crypto|zlib)'/g, "'./glad/node-$1'"],
  [/^packages\/pptx-render\/src\/build-slide\.ts$/, /'\.\/build-chart'/g, "'./glad/chart'"],
  [/^packages\/pptx-ops\/src\/[^/]+\.ts$/, /'@gladoffice\/docx-engine\/math'/g, "'./glad/math'"],
  [
    /^packages\/pptx-ops\/src\/ops\/[^/]+\.ts$/,
    /'@gladoffice\/docx-engine\/math'/g,
    "'../glad/math'",
  ],
  // names that end up in people's files; src/glad/diagram-ids.ts and the extension's own id
  // keep the files GenOffice wrote readable
  [/^packages\/pptx-(?:engine|ops)\//, /urn:genoffice\/officeart/g, 'urn:gladoffice/officeart'],
  [
    /^packages\/pptx-engine\//,
    /http:\/\/genspark\.ai\/office\/drawing\/2026\/main/g,
    'urn:gladoffice/drawing/original-picture',
  ],
  [
    /^packages\/xlsx-gateway\/src\/domain\/[^/]+\.ts$/,
    /'\.\/workbook-dsl'/g,
    "'../glad/workbook-dsl'",
  ],
  [
    /^packages\/xlsx-gateway\/tests\//,
    /'\.\.\/src\/domain\/workbook-dsl'/g,
    "'../src/glad/workbook-dsl'",
  ],
]
/** The modules of upstream's whose place ours take there */
const STOOD_IN = [
  'packages/pptx-render/src/build-chart.ts',
  'packages/docx-engine/src/math.ts',
  'packages/xlsx-gateway/src/domain/workbook-dsl.ts',
]
const THEIR_ENTRY = new RegExp(`(\\.\\./(?:${OUR_ENTRY.join('|')})/src/)index\\.ts`, 'g')

const UPSTREAM_BRANCH = 'refs/remotes/upstream/main'
const NOTICE = 'Modified by GladOffice.'
const NO_HEADER = /\/(?:vendor|generated|fixtures|__snapshots__|snapshots)\//
const comment = (path) =>
  NO_HEADER.test(path)
    ? ''
    : /\.[cm]?[jt]sx?$/.test(path)
      ? '//'
      : /\.(?:py|sh)$/.test(path)
        ? '#'
        : ''

/**
 * Upstream's text of a file as our vendor commits hold it. The rules are mechanical and few:
 * a change that needs a judgement is ours, and is listed in UPSTREAM.md.
 */
export function vendorText(engine, path, source) {
  let text = source.replaceAll('@genoffice/', '@gladoffice/')
  if (path === `${folderOf(engine)}package.json`)
    return text
      .replace('".": "./src/index.ts"', (entry) =>
        OUR_ENTRY.includes(engine) ? '".": "./src/glad/index.ts"' : entry,
      )
      .replace('"typecheck": "tsc --noEmit"', '"typecheck": "node ../../tools/tsgo.mjs --noEmit"')
      .replace(/"typescript": "[^"]*"/, '"typescript": "~6.0.3"')
      .replace(/"vitest": "[^"]*"/, '"vitest": "^4.1.12"')
      .replace('"dependencies": {\n', (open) =>
        BROWSER.has(engine) && !text.includes('"buffer"')
          ? `${open}    "buffer": "^6.0.3",\n`
          : open,
      )
      .replace('    "@gladoffice/docx-engine": "*",\n', (dep) =>
        engine === 'pptx-ops' ? `${dep}    "@gladoffice/math-latex": "*",\n` : dep,
      )
      .replace(
        /\n\}\n$/,
        `,\n  "gladofficeNotice": "SPDX-License-Identifier: Apache-2.0; ${NOTICE}"\n}\n`,
      )
  if (/\/(?:tsconfig\.json|vitest\.config\.ts)$/.test(path))
    text = text.replace(THEIR_ENTRY, '$1glad/index.ts')
  for (const [files, theirs, ours] of STAND_INS)
    if (files.test(path)) text = text.replace(theirs, ours)
  if (path === `${folderOf(engine)}vitest.config.ts`)
    text = text.replace(
      /^ {2}test: \{\n/m,
      (open) => `${open}    globalSetup: ['../../tools/vitest-temp.mjs'],\n`,
    )
  if (
    BROWSER.has(engine) &&
    /\/src\/.*\.ts$/.test(path) &&
    /\bBuffer\.[a-z]/.test(text) &&
    !/import \{[^}]*\bBuffer\b/.test(text)
  )
    text = `import { Buffer } from 'buffer'\n${text}`
  const mark = comment(path)
  if (text === source || !mark) return text
  const shebang = /^#!.*\n/.exec(text)?.[0] ?? ''
  const header = `${mark} SPDX-License-Identifier: Apache-2.0\n${mark} ${NOTICE}\n`
  return shebang + header + text.slice(shebang.length)
}

function run(cwd, args, options = {}) {
  return spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30, ...options })
}
function git(cwd, args, options) {
  const result = run(cwd, args, options)
  if (result.status !== 0) throw new Error(`git ${args[0]}: ${result.error ?? result.stderr}`)
  return result.stdout
}

/**
 * The newest vendor commit of an engine in the history of a commit, with its upstream commit. A
 * squash or a rebase can carry the trailers into a commit that holds our files: that is none.
 */
export function vendorCommit(cwd, engine, of = 'HEAD') {
  const log = git(cwd, [
    'log',
    '--topo-order',
    `--grep=^Upstream-Engine: ${engine}$`,
    '--format=%H %(trailers:key=Upstream-Commit,valueonly,separator=)',
    of,
  ])
  for (const line of log.split('\n').filter(Boolean)) {
    const [commit, upstream] = line.split(' ')
    const outside = git(cwd, ['ls-tree', '-r', '--name-only', commit])
      .split('\n')
      .some((path) => path && !path.startsWith(folderOf(engine)))
    if (!outside) return { commit, upstream }
  }
  return undefined
}

const isAncestor = (cwd, commit, of) =>
  run(cwd, ['merge-base', '--is-ancestor', commit, of]).status === 0

/** A commit of upstream's own branch: any other would be taken for upstream's text */
function upstreamCommit(cwd, ref) {
  const found = run(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--end-of-options',
    `${ref}^{commit}`,
  ])
  if (found.status !== 0)
    throw new Error(`No commit ${ref} here: run \`git fetch upstream\` first (UPSTREAM.md)`)
  const commit = found.stdout.trim()
  if (!isAncestor(cwd, commit, UPSTREAM_BRANCH))
    throw new Error(
      `${ref} is not on upstream/main: run \`git fetch upstream\` first (UPSTREAM.md)`,
    )
  return commit
}

/** Write a vendor commit: the engine's package at an upstream commit, after the rules */
function writeVendorCommit(cwd, engine, upstream, parent) {
  const prefix = folderOf(engine)
  const entries = git(cwd, ['ls-tree', '-r', '-z', upstream, prefix]).split('\0').filter(Boolean)
  if (!entries.length) throw new Error(`Upstream ${upstream} has no ${prefix}`)
  const index = entries.map((entry) => {
    const [meta, path] = entry.split('\t')
    const [mode, , blob] = meta.split(' ')
    /** @type {any} a Buffer, by the encoding asked for */
    const bytes = git(cwd, ['cat-file', 'blob', blob], { encoding: 'buffer' })
    if (bytes.includes(0)) return `${mode} ${blob}\t${path}`
    const source = bytes.toString('utf8')
    const text = vendorText(engine, path, source)
    // the bytes as they are where no rule applies: a file need not be UTF-8
    if (text === source) return `${mode} ${blob}\t${path}`
    const written = git(cwd, ['hash-object', '-w', '--stdin'], { input: text }).trim()
    return `${mode} ${written}\t${path}`
  })
  const file = join(git(cwd, ['rev-parse', '--absolute-git-dir']).trim(), 'upstream-index')
  const env = { ...process.env, GIT_INDEX_FILE: file }
  try {
    git(cwd, ['update-index', '--index-info'], { env, input: `${index.join('\n')}\n` })
    const tree = git(cwd, ['write-tree'], { env }).trim()
    const message =
      `Vendor: ${engine} of GenOffice ${upstream.slice(0, 10)}\n\n` +
      `Upstream-Engine: ${engine}\nUpstream-Commit: ${upstream}\n`
    const parents = parent ? ['-p', parent] : []
    return git(cwd, ['commit-tree', tree, ...parents, '-F', '-'], { input: message }).trim()
  } finally {
    rmSync(file, { force: true })
  }
}

function ready(cwd, engine) {
  if (!ENGINES.includes(engine)) throw new Error(`${engine} is not an engine package`)
  if (git(cwd, ['status', '--porcelain', '--untracked-files=no']).trim())
    throw new Error('The worktree has uncommitted changes')
}

/** Record the upstream commit an engine already comes from; no file changes */
export function init(cwd, engine, ref) {
  ready(cwd, engine)
  if (vendorCommit(cwd, engine)) throw new Error(`${engine} has a vendor commit already`)
  const upstream = upstreamCommit(cwd, ref)
  const commit = writeVendorCommit(cwd, engine, upstream)
  const message = `Upstream: ${engine} comes from GenOffice ${upstream.slice(0, 10)}`
  git(cwd, ['merge', '-q', '-s', 'ours', '--allow-unrelated-histories', '-m', message, commit])
  return { commit, upstream }
}

/** The text of each top-level declaration of a file, and of each member of its classes */
function declarations(text) {
  const file = ts.createSourceFile('a.ts', text, ts.ScriptTarget.Latest, true)
  const found = new Map()
  const add = (/** @type {any} */ node, owner = '') => {
    const name = (node.declarationList?.declarations[0] ?? node).name?.getText(file) ?? ''
    found.set(owner + name, `${found.get(owner + name) ?? ''}${node.getText(file)}\n`)
  }
  for (const node of file.statements)
    if (ts.isClassDeclaration(node))
      for (const member of node.members) add(member, `${node.name?.text}.`)
    else add(node)
  return found
}

/** The declarations that never run: a call of ours is their first line, or only such ones use them */
function idleNames(text) {
  const live = declarations(text)
  const idle = [...live.keys()].filter((name) => /\{\n *if \(GLAD\)/.test(live.get(name)))
  // grows while it is read
  for (const gone of idle) {
    live.delete(gone)
    for (const [name, own] of live)
      if (/^\w+$/.test(name) && !own.startsWith('export') && !idle.includes(name)) {
        const use = new RegExp(`\\b${name}\\b`)
        if (![...live].some(([other, body]) => other !== name && use.test(body))) idle.push(name)
      }
  }
  return idle
}

/** What upstream changed between two vendor commits where ours runs instead: git merges it in silence */
function idleChanges(cwd, engine, from, to) {
  const show = (commit, path) => run(cwd, ['show', `${commit}:${path}`]).stdout
  const files = [folderOf(engine), ':(exclude)*/src/glad/*']
  const taken = run(cwd, ['grep', '-lF', 'if (GLAD)', '--', ...files])
  const places = [
    ...(taken.stdout.match(/.+/g) ?? []).flatMap((path) =>
      idleNames(show('HEAD', path)).map((name) => ({ path, name })),
    ),
    ...STOOD_IN.filter((path) => path.startsWith(files[0])).map((path) => ({ path, name: '' })),
  ]
  return places.flatMap(({ path, name }) => {
    const [before, after] = [from, to].map((commit) => {
      const input = name ? declarations(show(commit, path)).get(name) : show(commit, path)
      return git(cwd, ['hash-object', '-w', '--stdin'], { input: input ?? '' }).trim()
    })
    if (before === after) return []
    const diff = git(cwd, ['diff', before, after]).replace(/^[^@]*/, '')
    return [{ path, name: name || '(whole file)', diff }]
  })
}

/** Merge an upstream commit into an engine; the merge is left to resolve and commit */
export function update(cwd, engine, ref) {
  ready(cwd, engine)
  const upstream = upstreamCommit(cwd, ref)
  const last = vendorCommit(cwd, engine)
  if (!last) throw new Error(`${engine} has no vendor commit: run init first`)
  // an older commit would take upstream's later fixes away without a conflict
  const older = new Error(`${ref} is not newer than ${engine}'s ${last.upstream.slice(0, 10)}`)
  if (!isAncestor(cwd, last.upstream, upstream)) throw older
  const commit = writeVendorCommit(cwd, engine, upstream, last.commit)
  // the same commit again brings only what a new rule of vendorText changes
  if (upstream === last.upstream && !run(cwd, ['diff', '--quiet', last.commit, commit]).status)
    throw older
  const idle = idleChanges(cwd, engine, last.commit, commit)
  const message = `Upstream: ${engine} to GenOffice ${upstream.slice(0, 10)}`
  // renames off: a similar file elsewhere in the repository must not take an engine's change
  const merge = ['merge', '--no-ff', '--no-commit', '-X', 'no-renames', '-m', message, commit]
  const result = run(cwd, merge)
  const paths = git(cwd, ['diff', '--name-only', '--diff-filter=U', '-z'])
    .split('\0')
    .filter(Boolean)
  if (result.status !== 0 && !paths.length) throw new Error(result.stderr || result.stdout)
  const conflicts = paths.map((path) => {
    const file = join(cwd, path)
    const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
    // one side deleted the file: one decision
    return { path, places: text.match(/^<{7} /gm)?.length || 1 }
  })
  return { commit, upstream, conflicts, idle }
}

/** Our distance from an engine's vendor commit: changed lines per upstream file, own files */
export function distance(cwd, engine) {
  const vendor = vendorCommit(cwd, engine)
  if (!vendor) return undefined
  const prefix = folderOf(engine)
  const theirs = new Set(
    git(cwd, ['ls-tree', '-r', '-z', '--name-only', vendor.commit]).split('\0').filter(Boolean),
  )
  const changed = []
  const own = []
  const stat = git(cwd, ['diff', '--numstat', '--no-renames', '-z', vendor.commit, '--', prefix])
  for (const row of stat.split('\0').filter(Boolean)) {
    const [added, deleted, path] = row.split('\t')
    const entry = { path: path.slice(prefix.length), lines: added === '-' ? 1 : +added + +deleted }
    ;(theirs.has(path) ? changed : own).push(entry)
  }
  return { ...vendor, changed, own }
}

/** Our changed lines at a commit that are no change of ours now, each with its file */
export function lost(cwd, engine, before) {
  const changes = (at) => {
    const vendor = vendorCommit(cwd, engine, at)
    if (!vendor) throw new Error(`${engine} has no vendor commit in the history of ${at}`)
    const args = [
      'diff',
      '-U0',
      '--no-renames',
      '--diff-filter=MD',
      `--relative=packages/${engine}/`,
    ]
    let path = ''
    return git(cwd, [...args, vendor.commit, at, '--'])
      .split('\n')
      .flatMap((line) => {
        if (line.startsWith('--- a/')) path = line.slice(6)
        return /^[+-](?!--|\+\+).*\S/.test(line) ? [`${path}: ${line}`] : []
      })
  }
  const now = new Map()
  for (const line of changes('HEAD')) now.set(line, (now.get(line) ?? 0) + 1)
  return changes(before).filter((line) => {
    const left = now.get(line) ?? 0
    now.set(line, left - 1)
    return left < 1
  })
}

const TESTS = /(?:^|\/)tests?\/|\.test\.ts$/

/** Exports of an engine's src/glad/ that no source uses: an update can have taken the call away */
export function uncalled(cwd, engine) {
  const list = (...paths) =>
    git(cwd, ['ls-files', '-z', '--', ...paths])
      .split('\0')
      .filter((path) => path && !TESTS.test(path))
  // a list that only hands names on is no use of them
  const texts = list(`${folderOf(engine)}src/*.ts`).map((path) => [
    path,
    readFileSync(join(cwd, path), 'utf8').replace(/^export \{[^}]*\} from .*/gm, ''),
  ])
  const words = new Map()
  for (const [, text] of texts)
    for (const word of text.match(/\w+/g) ?? []) words.set(word, (words.get(word) ?? 0) + 1)
  const alone = texts.flatMap(([path, text]) =>
    path.includes('/src/glad/')
      ? [...text.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)]
          .filter(([, name]) => words.get(name) < 2)
          .map(([, name]) => ({ path: path.slice(folderOf(engine).length), name }))
      : [],
  )
  if (!alone.length) return []
  const grep = ['grep', '-howF', ...alone.flatMap(({ name }) => ['-e', name]), '--']
  const outside = [
    ':(exclude)' + folderOf(engine),
    ':(exclude,glob)**/tests/**',
    '*.ts',
    '*.svelte',
    '*.mjs',
  ]
  const used = new Set(run(cwd, [...grep, ...outside]).stdout.split('\n'))
  return alone.filter(({ name }) => !used.has(name)).map(({ path, name }) => `${path} ${name}`)
}

const sum = (files) => files.reduce((total, file) => total + file.lines, 0)

/** Compare each engine with its record in UPSTREAM.md */
export function check(cwd, engines = ENGINES) {
  const record = readFileSync(join(cwd, 'UPSTREAM.md'), 'utf8')
  const problems = []
  const report = []
  for (const engine of engines) {
    const now = distance(cwd, engine)
    if (!now) {
      problems.push(
        `${engine}: no vendor commit in this history (a shallow clone, or a rebase lost it)`,
      )
      continue
    }
    const total = sum(now.changed)
    report.push(
      `${engine.padEnd(13)} ${now.upstream.slice(0, 10)} ${String(total).padStart(6)} changed lines in ` +
        `${now.changed.length} upstream files, ${sum(now.own)} lines in ${now.own.length} own files`,
    )
    const row = new RegExp(`^\\| *${engine} *\\| *\`?(\\w+)\`? *\\| *(\\d+|open) *\\|`, 'm').exec(
      record,
    )
    if (!row) {
      problems.push(`${engine}: no row in the table of UPSTREAM.md`)
      continue
    }
    if (!now.upstream.startsWith(row[1]))
      problems.push(
        `${engine}: UPSTREAM.md records upstream ${row[1]}, the history ${now.upstream}`,
      )
    // not split yet: nothing is listed, so there is nothing to hold it to
    if (row[2] === 'open') continue
    if (total !== +row[2])
      problems.push(
        `${engine}: ${total} changed lines, ${row[2]} recorded in UPSTREAM.md` +
          (total < +row[2]
            ? `. Which are gone: node tools/upstream.mjs lost ${engine} <commit before>`
            : ''),
      )
    const section = new RegExp(`^### ${engine}\\n([\\s\\S]*?)(?=^##|(?![\\s\\S]))`, 'm').exec(
      record,
    )
    for (const { path } of now.changed)
      if (path !== 'package.json' && !section?.[1].includes(`\`${path}\``))
        problems.push(`${engine}: ${path} is changed but not listed in UPSTREAM.md`)
    for (const name of uncalled(cwd, engine))
      problems.push(`${engine}: ${name}: nothing calls it: a lost call, or code to delete`)
  }
  return { problems, report }
}

/** @param {string[]} args */
function main([command, engine, ref, ...rest]) {
  const cwd = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim()
  if (command === 'check' && !engine) {
    const { problems, report } = check(cwd)
    console.log(report.join('\n'))
    if (!problems.length) return 0
    console.error(
      `\n${problems.join('\n')}\n\nCode of ours goes beside an engine, not into upstream's files (UPSTREAM.md, Our` +
        ' changes). What cannot: list the file, why and its test there, and record the new number.',
    )
    return 1
  }
  if (!ref || rest.length || !['init', 'lost', 'update'].includes(command)) {
    console.error(
      'Usage: node tools/upstream.mjs check | update <engine> <commit> | lost <engine> <commit before>' +
        ' | init <engine> <commit>',
    )
    return 2
  }
  if (command === 'init') {
    const { commit } = init(cwd, engine, ref)
    console.log(`${engine}: vendor commit ${commit.slice(0, 10)}`)
    return 0
  }
  if (command === 'lost') {
    console.log(lost(cwd, engine, ref).join('\n'))
    return 0
  }
  const { conflicts, idle, upstream } = update(cwd, engine, ref)
  for (const { path, name, diff } of idle)
    console.log(`Ours runs instead of this change of upstream's: ${path} ${name}\n${diff}`)
  const places = conflicts.reduce((total, file) => total + file.places, 0)
  for (const file of conflicts) console.log(`${String(file.places).padStart(4)} ${file.path}`)
  console.log(
    `${engine} to ${upstream.slice(0, 10)}: ${places} conflict places in ${conflicts.length} files.` +
      ' Resolve them, run the tests, then `git commit`.',
  )
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 2
  }
}
