// SPDX-License-Identifier: Apache-2.0
/**
 * The rename of the continuous stage to the fly-through (docs/spec/fly-through.md, The names):
 * the `.glad` field `stage` became `flyThrough`, the code under `stage/` moved to `fly-through/`
 * and its identifiers lost the word "stage". Production tooling only, never part of the app.
 *
 *   node tools/migrate-flythrough.mjs json <file.json|file.glad|folder>...      # in place
 *   node tools/migrate-flythrough.mjs json --check <path>...                    # say which would change
 *   node tools/migrate-flythrough.mjs patches --base <commit> --out <dir> <patch|dir>...
 *   node tools/migrate-flythrough.mjs tree                                      # the one-off rename itself
 *
 * `json` renames the field in templates, fixtures and `.glad` files (a zip or a folder); a file
 * already migrated is left as it is. `patches` takes a `git format-patch` series made against
 * `--base` with the old names (a delivery that was built before the rename) and writes the same
 * series with the new paths, identifiers and field, so that `git am -3 <dir>/*.patch` applies it
 * on a branch after the rename. Run it in the repository that will apply the series: the old
 * series is applied to `--base` in a scratch index, every file it touches is rewritten by the
 * rules below before and after each commit, and the rewritten "before" blobs are stored in this
 * repository's objects, so `git am -3` can merge where the renamed branch has moved on since.
 * `tree` is the rename as it was made (git mv plus the rules), kept for the record.
 *
 * The rules: in the fly-through's own files (CORE) every identifier part `stage` becomes
 * `flyThrough` (`Stage` `FlyThrough`, `STAGE` `FLY_THROUGH`), a kebab or path part becomes
 * `fly-through`, and the word in comments and prose becomes "fly-through" ("continuous stage"
 * too); the interface dictionaries rename it in their keys only; any other file gets its imports
 * of the moved modules and the names it imports from them renamed. The video preview's stage
 * and the show's `components/show/stage.ts` are a different thing and keep their names.
 */
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'

/** the kinds of a fly-through (`FlyThroughKind`) */
const KINDS = new Set(['strip', 'model', 'road', 'space', 'canvas', 'fixed'])

const SPEC_OLD = 'docs/spec/slides-stage.md'
const SPEC_NEW = 'docs/spec/fly-through.md'

/** folders and file-name prefixes of the fly-through's own files, by their old paths */
const CORE_PREFIXES = [
  'packages/artboard/src/stage/',
  'packages/artboard/src/components/stage/',
  'packages/artboard/src/types-stage',
]
/** the fly-through's own files elsewhere, by their old paths */
const CORE_FILES = new Set([
  SPEC_OLD,
  'packages/artboard/src/agent/stage-ops.ts',
  'packages/artboard/src/agent/stage-ops.test.ts',
  'packages/artboard/src/export/glad-stage.ts',
  'packages/artboard/src/export/video/stage.ts',
  'packages/artboard/src/export/video/stage.test.ts',
  'packages/artboard/src/export/video/stage-frames.ts',
  'packages/artboard/src/export/video/stage-picture.ts',
  'packages/artboard/src/components/canvas/StageBackdrop.svelte',
  'packages/artboard/src/components/canvas/StageBackdrop.test.ts',
  'packages/artboard/src/components/canvas/StageBackdrop-phone.test.ts',
  'packages/artboard/src/components/show/StageShow.svelte',
  'packages/artboard/src/components/show/StageShow.test.ts',
  'packages/artboard/src/components/show/StageShow.fake.svelte',
  'packages/artboard/src/components/show/StagePlanes.svelte',
  'packages/artboard/src/components/video/PreviewStage-stage.test.ts',
  'packages/cli/tests/render-stage.test.ts',
  'packages/templates/tools/stage-check.ts',
  'packages/templates/src/stage-validate.test.ts',
  'tools/check-web-build/stage.mjs',
  'e2e/web/stage-helpers.ts',
  'e2e/web/slides-stage.spec.ts',
  'e2e/web/site-stage.spec.ts',
  'e2e/web/canvas-stage.spec.ts',
  'e2e/web/canvas-site-stage.spec.ts',
  'e2e/web/fixed-stage.spec.ts',
  'e2e/web/template-preview-stage.spec.ts',
])
/** the interface dictionaries: the word is renamed in their keys (the English) only */
const I18N = /^packages\/artboard\/src\/i18n\/(?:en|locales\/[a-zA-Z-]+)\.ts$/

/** the other stages, named in the fly-through's files: kept as they are */
const KEEP_TOKENS = new Set([
  'PreviewStage',
  'StageHost',
  'StageScene',
  'artboard-stage', // the exported deck's frame
  'template-preview-stage', // the template preview's frame
  'stage-fit',
  'data-preview-stage', // the video preview's
  'data-stage-scene',
])
const KEEP_TEXT = ["video preview's stage", 'preview stage', 'PreviewStage.svelte']
/** paths of the other stages (the video preview's, the show's, the search index's, …) */
const UNRELATED =
  /(?:^|\/)(?:(?<!export\/)video\/stage-|show\/stage\.|search\/stage|render\/stage|slides\/stage-check)|apps\/(?:pdf|svg)\//
/** the files the rules never touch: other apps' own stages */
const UNTOUCHED =
  /^(?:apps\/pdf\/|apps\/svg\/|packages\/scene3d-core\/|packages\/pipelines\/|tools\/migrate-flythrough\.mjs$|tools\/tests\/migrate-flythrough\.test\.mjs$)/

/** distinctive old names, renamed wherever they are written (paths are resolved, below) */
const FRAGMENTS = [
  ['slides-stage.md', 'fly-through.md'],
  ['@gladoffice/artboard/stage/', '@gladoffice/artboard/fly-through/'],
  ['StageBackdrop', 'FlyThroughBackdrop'],
  ['StageShow', 'FlyThroughShow'],
  ['StagePlanes', 'FlyThroughPlanes'],
  ['stage-helpers', 'fly-through-helpers'],
  ['slides-stage.spec', 'slides-fly-through.spec'],
  ['canvas-site-stage.spec', 'canvas-site-fly-through.spec'],
  ['site-stage.spec', 'site-fly-through.spec'],
  ['canvas-stage.spec', 'canvas-fly-through.spec'],
  ['fixed-stage.spec', 'fixed-fly-through.spec'],
  ['template-preview-stage.spec', 'template-preview-fly-through.spec'],
]

/** identifiers whose new name is not the plain rule's */
const SPECIAL = new Map([
  ['docStaged', 'docHoldsFlyThrough'],
  ['Staged', 'HoldsFlyThrough'],
])

export const isCore = (path) =>
  CORE_FILES.has(path) || CORE_PREFIXES.some((p) => path.startsWith(p))

/** the path a file has after the rename (its old path when it did not move) */
export function newPath(path) {
  if (path === SPEC_OLD) return SPEC_NEW
  if (!isCore(path)) return path
  return path
    .split('/')
    .map((segment) => renameCompound(segment, 'path'))
    .join('/')
}

// ── words ────────────────────────────────────────────────────────────────────────────────

const camelPart = (word) =>
  SPECIAL.get(word) ??
  word
    .replace(/STAGE(S?)(?![A-Za-z])/g, (_, s) => `FLY_THROUGH${s}`)
    .replace(/(?<![A-Za-z])stage(s?)(?![a-z])/g, (_, s) => `flyThrough${s}`)
    .replace(/Stage(s?)(?![a-z])/g, (_, s) => `FlyThrough${s}`)

const PROSE = {
  stage: 'fly-through',
  stages: 'fly-throughs',
  Stage: 'Fly-through',
  Stages: 'Fly-throughs',
}

/**
 * One word (letters, digits, `_`, `$` and inner hyphens) renamed. `mode`: 'code' (an
 * identifier), 'prose' (a comment's or a sentence's word), 'key' (a string that is one word)
 * or 'path'.
 */
function renameCompound(word, mode) {
  if (!/stage/i.test(word) || KEEP_TOKENS.has(word)) return word
  if (word.includes('-') || mode === 'path') {
    return word
      .split('-')
      .map((part) =>
        KEEP_TOKENS.has(part)
          ? part
          : /^(?:stages?|Stages?)$/.test(part)
            ? PROSE[part]
            : renameDotted(part),
      )
      .join('-')
  }
  if (mode === 'prose' && PROSE[word]) return PROSE[word]
  return camelPart(word)
}

/** a path segment such as `stage.ts` or `StageShow.test.ts`: the name before the dots */
function renameDotted(part) {
  const [name, ...rest] = part.split('.')
  if (!rest.length) return camelPart(part)
  const base = /^(?:stages?|Stages?)$/.test(name)
    ? PROSE[name]
    : KEEP_TOKENS.has(name)
      ? name
      : camelPart(name)
  return [base, ...rest].join('.')
}

const WORD = /[A-Za-z0-9_$]+(?:-[A-Za-z0-9_$]+)*/g
const FILE_EXT = /^\.(?:ts|js|mjs|cjs|svelte|md|json|css|html)\b/

/**
 * Every word of a run of text of one kind renamed: 'code', 'comment' or 'string' (the whole
 * contents of one string literal). A word next to a `/` or before a file extension is a path.
 */
function renameRun(text, kind) {
  if (!/stage/i.test(text)) return text
  if (kind !== 'code') text = text.replace(/\b([cC])ontinuous (stages?|Stages?)\b/g, (_, c, w) => w)
  const whole = kind === 'string' && /^[A-Za-z0-9_$]+$/.test(text)
  return text.replace(WORD, (word, at) => {
    if (!/stage/i.test(word)) return word
    const before = text[at - 1]
    const after = text.slice(at + word.length)
    if (before === '/' || after.startsWith('/') || FILE_EXT.test(after))
      return renameCompound(word, 'path')
    if (kind === 'code' || whole) return renameCompound(word, 'code')
    // a camelCase or snake word in a sentence is an identifier; a plain word is prose
    return renameCompound(word, /^[a-z]+$|^[A-Z][a-z]+$/.test(word) ? 'prose' : 'code')
  })
}

const PATHISH = /(?<![\w/.@-])[\w.@-]+(?:\/[\w.*<>-]+)+\/?/g

/**
 * A path written in a comment or a string (`packages/artboard/src/stage/edit.ts`, or from an
 * artboard file `stage/edit.ts`, `components/stage/`): its new form when it names a moved file
 * or folder, the same path when it names one of the other stages, null when it is neither.
 */
function mentionedPath(path, file) {
  if (UNRELATED.test(path)) return path
  if (/^\.\.?\//.test(path)) {
    const target = targetOf(path, file)
    if (UNRELATED.test(target)) return path
    const to = movedTarget(target)
    if (to === target && posix.dirname(newPath(file)) === posix.dirname(file)) return null
    const next = posix.relative(posix.dirname(newPath(file)), to) + (path.endsWith('/') ? '/' : '')
    return next.startsWith('.') ? next : `./${next}`
  }
  const prefixes = ['']
  if (/^(?:packages\/artboard\/|docs\/)/.test(file)) prefixes.push('packages/artboard/src/')
  for (const prefix of prefixes) {
    const full = prefix + path
    const dir = full.endsWith('/') ? full : `${full}/`
    if (isCore(full) || full === SPEC_OLD) return newPath(full).slice(prefix.length)
    if (isCore(dir)) return newPath(dir).slice(prefix.length, full.endsWith('/') ? undefined : -1)
  }
  return null
}

/**
 * Text renamed by `rename`, with the KEEP_TEXT phrases and the other stages' paths kept, the
 * moved paths and the FRAGMENTS renamed first.
 */
function guarded(text, rename, file) {
  if (!/stage/i.test(text)) return text
  const kept = []
  const hold = (value) => `\uE000${kept.push(value) - 1}\uE000`
  for (const phrase of KEEP_TEXT) text = text.split(phrase).join(hold(phrase))
  text = text.replace(PATHISH, (path) => {
    if (!/stage/i.test(path)) return path
    const next = mentionedPath(path, file)
    return next === null ? path : hold(next)
  })
  for (const [from, to] of FRAGMENTS) text = text.split(from).join(hold(to))
  text = rename(text)
  return text.replace(/\uE000(\d+)\uE000/g, (_, i) => kept[Number(i)])
}

// ── code ─────────────────────────────────────────────────────────────────────────────────

/**
 * A script (TypeScript, JavaScript, a Svelte component) cut into runs of code, comments and
 * string contents. Template literals' `${…}` parts are code. Regular expression literals are
 * read as code, which is right for every one the fly-through's files have.
 */
export function scan(text) {
  const runs = []
  let kind = 'code'
  let start = 0
  let quote = ''
  const depth = [] // the template literals open around a `${`, by brace depth
  let braces = 0
  const push = (end, next) => {
    if (end > start) runs.push({ kind, text: text.slice(start, end), quote })
    kind = next
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (kind === 'code') {
      if (c === '/' && text[i + 1] === '/' && text[i - 1] !== ':') {
        push(i, 'line')
        i++
      } else if (c === '/' && text[i + 1] === '*') {
        push(i, 'block')
        i++
      } else if (c === '<' && text.startsWith('!--', i + 1)) {
        push(i, 'html')
        i += 3
      } else if (c === "'" || c === '"' || c === '`') {
        push(i + 1, 'string')
        quote = c
      } else if (c === '{') braces++
      else if (c === '}') {
        if (depth.length && depth.at(-1) === braces) {
          depth.pop()
          push(i + 1, 'string')
          quote = '`'
        } else braces--
      }
    } else if (kind === 'line') {
      if (c === '\n') push(i, 'code')
    } else if (kind === 'block') {
      if (c === '*' && text[i + 1] === '/') {
        push(i + 2, 'code')
        i++
      }
    } else if (kind === 'html') {
      if (c === '-' && text.startsWith('->', i + 1)) {
        push(i + 3, 'code')
        i += 2
      }
    } else if (kind === 'string') {
      if (c === '\\') i++
      else if (c === quote) push(i, 'code')
      else if (quote === '`' && c === '$' && text[i + 1] === '{') {
        push(i, 'code')
        depth.push(braces)
        i++
      } else if (c === '\n' && quote !== '`') push(i, 'code') // a stray quote in markup text
    }
  }
  push(text.length, 'code')
  return runs
}

/** where a specifier written in `file` (by its old path) points, by old path */
const targetOf = (spec, file) => posix.normalize(posix.join(posix.dirname(file), spec))

/** a moved module's new path for a specifier's target (written with or without `.ts`, or a folder) */
function movedTarget(target) {
  if (isCore(target)) return newPath(target)
  if (isCore(`${target}/`)) return newPath(`${target}/`).slice(0, -1)
  if (!/\.\w+$/.test(target) && isCore(`${target}.ts`)) return newPath(`${target}.ts`).slice(0, -3)
  return target
}

/**
 * A module specifier written in `file` (by its old path) after the rename: a package one under
 * `@gladoffice/artboard/stage/` or a relative one, followed to the file's new place; null when
 * it does not change.
 */
function respecify(spec, file) {
  if (spec.startsWith('@gladoffice/artboard/stage/'))
    return spec.replace('@gladoffice/artboard/stage/', '@gladoffice/artboard/fly-through/')
  if (!/^\.\.?\//.test(spec)) return null
  const target = targetOf(spec, file)
  const to = movedTarget(target)
  if (to === target && newPath(file) === file) return null
  let next = posix.relative(posix.dirname(newPath(file)), to) + (spec.endsWith('/') ? '/' : '')
  if (!next.startsWith('.')) next = `./${next}`
  return next === spec ? null : next
}

const SPECIFIER_BEFORE =
  /(?:\bfrom|\bimport|\bimport\(|\bmock\(|\bimportActual\(|\bresolve\(|\bURL\()\s*['"`]$/
const isSpecifier = (spec) => /^(?:\.\.?\/|@gladoffice\/)/.test(spec)

/**
 * The names a script imports (`import { a, b as c } from '…'`) from a moved module, or with
 * `unrelated` from one of the other stages' modules.
 */
function importedNames(runs, file, unrelated = false) {
  const names = new Set()
  for (let i = 1; i < runs.length; i++) {
    const run = runs[i]
    if (run.kind !== 'string') continue
    if (
      unrelated
        ? !/^\.\.?\//.test(run.text) || !UNRELATED.test(targetOf(run.text, file))
        : !respecify(run.text, file)
    )
      continue
    const head = runs[i - 1].text
    const braces = /\{([^{}]*)\}\s*from\s*['"]$/.exec(head)
    for (const name of braces?.[1].split(',') ?? []) {
      const local = name
        .replace(/\btype\b/, '')
        .split(/\bas\b/)
        .at(-1)
        ?.trim()
      if (local && /stage/i.test(local)) names.add(local)
    }
    const single = /\bimport\s+(?:type\s+)?([A-Za-z_$][\w$]*)\s+from\s*['"]$/.exec(head)
    if (single && /stage/i.test(single[1])) names.add(single[1])
  }
  return names
}

/** a script rewritten: `core` renames every word, otherwise only the moved imports and their names */
function rewriteScript(text, file, core) {
  const runs = scan(text)
  const names = importedNames(runs, file, core)
  return runs
    .map((run, i) => {
      if (run.kind === 'string') {
        if (SPECIFIER_BEFORE.test(runs[i - 1]?.text ?? '') && isSpecifier(run.text))
          return respecify(run.text, file) ?? run.text
        return guarded(run.text, (t) => (core ? renameRun(t, 'string') : t), file)
      }
      if (run.kind === 'code') {
        if (core) {
          // the names imported from the other stages' modules are theirs
          const kept = []
          const held = run.text.replace(WORD, (word) =>
            names.has(word) ? `\uE001${kept.push(word) - 1}\uE001` : word,
          )
          const next = guarded(held, (t) => renameRun(t, 'code'), file)
          return next.replace(/\uE001(\d+)\uE001/g, (_, i) => kept[Number(i)])
        }
        if (!names.size) return run.text
        return run.text.replace(WORD, (word) =>
          names.has(word) ? renameCompound(word, 'code') : word,
        )
      }
      return guarded(run.text, (t) => (core ? renameRun(t, 'comment') : t), file)
    })
    .join('')
}

/** a dictionary: comments and keys renamed (the English's values too), the translations kept */
function rewriteDictionary(text, file) {
  const english = file.endsWith('/en.ts')
  const runs = scan(text)
  return runs
    .map((run, i) => {
      if (run.kind === 'string') {
        const key = /^\s*:/.test(runs[i + 1]?.text.slice(1) ?? '')
        return english || key ? guarded(run.text, (t) => renameRun(t, 'string'), file) : run.text
      }
      if (run.kind === 'code') return run.text
      return guarded(run.text, (t) => renameRun(t, 'comment'), file)
    })
    .join('')
}

// ── Markdown ─────────────────────────────────────────────────────────────────────────────

/** a `code` span: a sentence (a test's name) as prose, anything else as code */
const renameSpan = (span) =>
  /\s/.test(span) && /^[^:;=(){}<>[\]"]*$/.test(span)
    ? renameRun(span, 'comment')
    : rewriteScript(span, SPEC_OLD, true)

/** the spec: code blocks and `code` spans as code, the rest as prose */
function rewriteMarkdown(text) {
  let fence = false
  return text
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fence = !fence
        return line
      }
      if (fence) return rewriteScript(line, SPEC_OLD, true)
      return guarded(
        line,
        (t) =>
          t
            .split(/(`[^`]+`)/)
            .map((part) =>
              /^`[^`]+`$/.test(part)
                ? `\`${renameSpan(part.slice(1, -1))}\``
                : renameRun(part, 'comment'),
            )
            .join(''),
        SPEC_OLD,
      )
    })
    .join('\n')
}

// ── JSON ─────────────────────────────────────────────────────────────────────────────────

/** how many `stage` keys hold a fly-through (an object with a `kind`), and `flyThrough` keys */
function countHolders(value, counts = { old: 0, now: 0 }) {
  if (Array.isArray(value)) for (const item of value) countHolders(item, counts)
  else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const holds =
        child &&
        typeof child === 'object' &&
        !Array.isArray(child) &&
        typeof child.kind === 'string'
      if (key === 'stage' && holds) counts.old++
      if (key === 'flyThrough' && holds) counts.now++
      countHolders(child, counts)
    }
  }
  return counts
}

/**
 * A document's or template's JSON with every `"stage": {…}` that holds a fly-through renamed
 * `"flyThrough"`, the text otherwise as it was; the same text when there is none.
 */
export function migrateJsonText(text) {
  if (!text.includes('"stage"')) return text
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return text
  }
  const { old } = countHolders(parsed)
  if (!old) return text
  let found = 0
  const next = text.replace(/"stage"(\s*:\s*\{)/g, (_, rest) => (found++, `"flyThrough"${rest}`))
  if (found !== old || countHolders(JSON.parse(next)).old)
    throw new Error(
      `${found} "stage" objects in the text, ${old} hold a fly-through: migrate it by hand`,
    )
  return next
}

/** what a stored fly-through's `kind` is when it is one of ours (for the tests) */
export const isKind = (kind) => KINDS.has(kind)

// ── files ────────────────────────────────────────────────────────────────────────────────

const SCRIPT = /\.(?:ts|mts|js|mjs|cjs|svelte)$/

/** a file's text after the rename, by its old path (binary files come back as they are) */
export function rewrite(path, text) {
  if (text.includes('\u0000')) return text
  if (path.endsWith('.json')) return guarded(migrateJsonText(text), (t) => t, path)
  if (path === SPEC_OLD) return rewriteMarkdown(text)
  if (I18N.test(path)) return rewriteDictionary(text, path)
  if (UNTOUCHED.test(path)) return text
  if (SCRIPT.test(path)) return rewriteScript(text, path, isCore(path))
  return guarded(text, (t) => t, path)
}

// ── commands ─────────────────────────────────────────────────────────────────────────────

const git = (args, options = {}) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30, ...options })
const gitBytes = (args, options = {}) =>
  execFileSync('git', args, { maxBuffer: 1 << 30, ...options })

/** `json`: templates, fixtures and `.glad` packages (a zip or a folder) migrated in place */
async function migrateJsonFiles(args) {
  const check = args[0] === '--check'
  const paths = check ? args.slice(1) : args
  if (!paths.length) throw new Error('usage: json [--check] <file.json|file.glad|folder>...')
  let changed = 0
  const visit = async (path) => {
    const folder = statSync(path).isDirectory()
    if (folder && !path.endsWith('.glad')) {
      for (const name of readdirSync(path)) if (!name.startsWith('.')) await visit(join(path, name))
      return
    }
    if (path.endsWith('.json')) {
      const text = readFileSync(path, 'utf8')
      const next = migrateJsonText(text)
      if (next === text) return
      changed++
      if (check) console.log(`${path}: would change`)
      else writeFileSync(path, next)
      return
    }
    if (!path.endsWith('.glad')) return
    if (folder) {
      for (const name of readdirSync(path, { recursive: true }))
        if (String(name).endsWith('.json')) await visit(join(path, String(name)))
      return
    }
    await import('../packages/templates/tools/lib/ts-imports.mjs')
    const { packPackage, unpackPackage } = await import('@gladoffice/platform/package-folder')
    const entries = unpackPackage(new Uint8Array(readFileSync(path)))
    let touched = false
    for (const [name, bytes] of entries) {
      if (!name.endsWith('.json')) continue
      const text = new TextDecoder().decode(bytes)
      const next = migrateJsonText(text)
      if (next === text) continue
      entries.set(name, new TextEncoder().encode(next))
      touched = true
    }
    if (!touched) return
    changed++
    if (check) console.log(`${path}: would change`)
    else writeFileSync(path, packPackage(entries))
  }
  for (const path of paths) await visit(path)
  console.log(`${changed} file(s) ${check ? 'to migrate' : 'migrated'}`)
}

/** the series' patch files in order */
function patchFiles(args) {
  const files = []
  for (const path of args) {
    if (statSync(path).isDirectory())
      files.push(
        ...readdirSync(path)
          .filter((n) => n.endsWith('.patch'))
          .sort()
          .map((n) => join(path, n)),
      )
    else files.push(path)
  }
  return files
}

/** `patches`: an old-name series rewritten for the renamed tree (see the head of this file) */
function migratePatches(args) {
  const option = (name) => {
    const at = args.indexOf(name)
    if (at < 0) return undefined
    const [, value] = args.splice(at, 2)
    return value
  }
  const base = option('--base')
  const out = option('--out')
  const files = patchFiles(args)
  if (!base || !out || !files.length)
    throw new Error('usage: patches --base <commit> --out <dir> <patch|dir>...')
  const scratch = mkdtempSync(join(tmpdir(), 'migrate-flythrough-'))
  try {
    const oldIndex = { ...process.env, GIT_INDEX_FILE: join(scratch, 'old') }
    const newIndex = { ...process.env, GIT_INDEX_FILE: join(scratch, 'new') }
    git(['read-tree', base], { env: oldIndex })
    // the old trees, one per patch
    const trees = [git(['write-tree'], { env: oldIndex }).trim()]
    const infos = []
    for (const file of files) {
      git(['apply', '--cached', '--binary', file], { env: oldIndex })
      trees.push(git(['write-tree'], { env: oldIndex }).trim())
      const msg = join(scratch, 'msg')
      const header = git(['mailinfo', '-b', msg, join(scratch, 'patch')], {
        input: readFileSync(file),
      })
      const field = (name) => new RegExp(`^${name}: (.*)$`, 'm').exec(header)?.[1] ?? ''
      const body = readFileSync(msg, 'utf8')
      infos.push({
        message: `${field('Subject')}\n\n${body}`.trim() + '\n',
        env: {
          GIT_AUTHOR_NAME: field('Author'),
          GIT_AUTHOR_EMAIL: field('Email'),
          GIT_AUTHOR_DATE: field('Date'),
        },
      })
    }
    const changedPaths = (a, b) =>
      git(['diff-tree', '-r', '--no-renames', '--name-only', a, b]).split('\n').filter(Boolean)
    const touched = new Set()
    for (let i = 1; i < trees.length; i++)
      for (const p of changedPaths(trees[i - 1], trees[i])) touched.add(p)
    /** a path's entry in a tree, rewritten, as an index line; null when it is not there */
    const entry = (tree, path) => {
      const line = git(['ls-tree', tree, '--', path]).trim()
      if (!line) return null
      const [meta] = line.split('\t')
      const [mode, , sha] = meta.split(' ')
      const bytes = gitBytes(['cat-file', 'blob', sha])
      const text = bytes.includes(0) ? null : bytes.toString('utf8')
      const next = text === null ? bytes : rewrite(path, text)
      const blob = git(['hash-object', '-w', '--stdin'], { input: next }).trim()
      return `${mode} ${blob}\t${newPath(path)}`
    }
    const update = (tree, paths) => {
      const lines = []
      for (const path of paths) {
        const line = entry(tree, path)
        lines.push(line ?? `0 ${'0'.repeat(40)}\t${newPath(path)}`)
      }
      git(['update-index', '--index-info'], { env: newIndex, input: `${lines.join('\n')}\n` })
    }
    git(['read-tree', '--empty'], { env: newIndex })
    update(
      trees[0],
      [...touched].filter((p) => git(['ls-tree', trees[0], '--', p]).trim()),
    )
    // the scratch commits only feed format-patch, which keeps each patch's own author; a
    // fixed committer lets this run where git has no identity configured (CI)
    const scratchIdentity = {
      GIT_COMMITTER_NAME: 'fly-through migration',
      GIT_COMMITTER_EMAIL: 'migration@gladoffice.invalid',
    }
    let parent = git(
      ['commit-tree', git(['write-tree'], { env: newIndex }).trim(), '-m', 'fly-through base'],
      {
        env: {
          ...process.env,
          ...scratchIdentity,
          GIT_AUTHOR_NAME: 'fly-through migration',
          GIT_AUTHOR_EMAIL: 'migration@gladoffice.invalid',
          GIT_AUTHOR_DATE: '2026-11-28T00:00:00Z',
          GIT_COMMITTER_DATE: '2026-11-28T00:00:00Z',
        },
      },
    ).trim()
    const first = parent
    for (let i = 1; i < trees.length; i++) {
      update(trees[i], changedPaths(trees[i - 1], trees[i]))
      const tree = git(['write-tree'], { env: newIndex }).trim()
      parent = git(['commit-tree', tree, '-p', parent], {
        input: infos[i - 1].message,
        env: { ...process.env, ...scratchIdentity, ...infos[i - 1].env },
      }).trim()
    }
    mkdirSync(out, { recursive: true })
    git([
      'format-patch',
      '--binary',
      '--full-index',
      '--no-signature',
      '-o',
      out,
      `${first}..${parent}`,
    ])
    console.log(
      `${files.length} patch(es) rewritten into ${out}; apply with: git am -3 ${out}/*.patch`,
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** `tree`: the rename of the working tree (git mv, then the rules on every tracked text file) */
function renameTree() {
  const tracked = git(['ls-files', '-z']).split('\u0000').filter(Boolean)
  const moves = tracked.filter((p) => newPath(p) !== p)
  for (const path of moves) {
    mkdirSync(posix.dirname(newPath(path)), { recursive: true })
    git(['mv', path, newPath(path)])
  }
  let count = 0
  for (const path of tracked) {
    const now = newPath(path)
    const bytes = readFileSync(now)
    if (bytes.includes(0)) continue
    const text = bytes.toString('utf8')
    const next = rewrite(path, text)
    if (next === text) continue
    writeFileSync(now, next)
    count++
  }
  console.log(`${moves.length} files moved, ${count} rewritten`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2)
  try {
    if (command === 'json') await migrateJsonFiles(args)
    else if (command === 'patches') migratePatches(args)
    else if (command === 'tree') renameTree()
    else
      throw new Error(
        'usage: node tools/migrate-flythrough.mjs json|patches|tree … (see the head of the file)',
      )
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  }
}
