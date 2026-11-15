#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Sharded model jobs for a template delivery (IMPORT.md, Model work). Each kind is cut
 * into shards: a folder with the job's input and RULES.md, and `<shard>.job.json` beside it
 * (model, effort, working folder, prompt) that tools/delivery/run-jobs.sh hands to
 * `codex exec`, one process per shard. `merge` checks every output and writes it into the
 * templates without reformatting them.
 *
 *   node tools/delivery/jobs.mjs prepare <kind> --ids <file> --jobs <dir> [--size N]
 *        styles-looks [--all: also templates with styles or looks] [--styles-only: keep their looks,
 *          merge writes styles only] [--parallel N: render processes] | tags-en [--und <file>] | tags-i18n | lexicon [--concepts <file>] (no --ids) |
 *        deco --unsure <file> (no --ids) | roles | tr --tag <dNNN> [--langs en,fr,…] [--all: also translated ones |
 *          --stale: only the stale items of stored translations and templates' i18n, --ids optional
 *          (default every template), --langs default: the six and every language with stale i18n]
 *   node tools/delivery/jobs.mjs left --jobs <dir|queue file>      shards without a valid output
 *   node tools/delivery/jobs.mjs merge <kind> --jobs <dir|queue file> [--dry-run]
 *   node tools/delivery/jobs.mjs check-tr --jobs <queue file>       size checks of applied translations
 *
 * Kinds use gpt-6-astra xhigh, template text (`tr`) gpt-6.1-sol xhigh (AGENTS.md). `tr`
 * shards live in the translation jobs folder (default GLADOFFICE_TR_JOBS, or `tr-jobs/` beside the checkout,
 * where tr-helper.mjs and PROMPT-codex-bl.md are) as `<tag>-<lang>-<n>`, queued in
 * `queue-<tag>.txt`; other kinds queue in `<jobs>/queue.txt`. Traditional Chinese is never
 * translated: it is generated from Simplified Chinese (tools/zh-tw.mjs).
 */
import { spawnSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEMPLATES_ROOT, readFamilies } from '../../scripts/build-translations.mjs'
import { allIds, extract } from '../translations.mjs'
import { sourceHash, staleTranslations } from '../../scripts/translation-sources.mjs'
import { prunePendingMeta } from '../../scripts/pending-meta.mjs'
import { readLooks, readStyles, splitRules } from '../../scripts/style-names.mjs'
import {
  KINDS,
  checkDeco,
  checkLexicon,
  checkRoles,
  checkStylesLooks,
  checkTagsEn,
  checkTagsI18n,
  flatElements,
  guardedEdit,
  setMember,
  setRole,
  shardName,
  shards,
  sheetPlan,
  styleEvidence,
  tagsEnInput,
  tagsI18nInput,
} from './jobs-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = TEMPLATES_ROOT
const TR_LANGS = ['en', 'fr', 'zh', 'es', 'ja', 'ko']
const TR_TARGET = {
  en: 'English',
  fr: 'French',
  zh: 'Simplified Chinese',
  es: 'Spanish',
  ja: 'Japanese',
  ko: 'Korean',
}
const LEXICON_NAMES = {
  ar: 'Arabic',
  bn: 'Bengali',
  cs: 'Czech',
  de: 'German',
  el: 'Greek',
  es: 'Spanish',
  fa: 'Persian',
  fr: 'French',
  he: 'Hebrew',
  hi: 'Hindi',
  id: 'Indonesian',
  it: 'Italian',
  ja: 'Japanese',
  ko: 'Korean',
  ms: 'Malay',
  nl: 'Dutch',
  pl: 'Polish',
  pt: 'Portuguese',
  ru: 'Russian',
  sv: 'Swedish',
  th: 'Thai',
  tr: 'Turkish',
  uk: 'Ukrainian',
  vi: 'Vietnamese',
  zh: 'Simplified Chinese',
}
const SAMPLE_CONCEPTS = [
  '2026',
  'bowl',
  'pottery',
  'small business',
  'adult workshop',
  'oaxaca',
  'dog',
  'earth tones',
  'hand-drawn',
  'wedding',
  'pet care',
  'cozy',
]
const RENDER_TMP = join(process.env.HOME ?? '/tmp', '.cache', 'gladoffice-e2e-tmp')

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const writeJson = (p, v, indent = 1) => writeFileSync(p, JSON.stringify(v, null, indent) + '\n')
const lines = (p) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
const templatePath = (id) => join(ROOT, 'templates', `${id}.json`)
const readTemplate = (id) => readJson(templatePath(id))
const prompt = (name) => readFileSync(join(here, 'prompts', `${name}.md`), 'utf8')

function fail(message) {
  console.error(message)
  process.exit(2)
}

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  const args = []
  for (let i = 0; i < rest.length; i++) {
    if (['--dry-run', '--all', '--styles-only', '--stale'].includes(rest[i]))
      flags[rest[i].slice(2)] = true
    else if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i]
    else args.push(rest[i])
  }
  return { command, kind: args[0], flags }
}

/** the queue file a --jobs value names: a queue file, or <dir>/queue.txt */
const queueOf = (jobs) =>
  existsSync(jobs) && statSync(jobs).isDirectory() ? join(jobs, 'queue.txt') : resolve(jobs)

function shardsOf(jobs) {
  const queue = queueOf(jobs)
  if (!existsSync(queue)) fail(`no queue ${queue}`)
  const dir = dirname(queue)
  return lines(queue).map((name) => ({
    name,
    dir: join(dir, name),
    job: readJson(join(dir, `${name}.job.json`)),
  }))
}

/** write a shard: its folder, input files, RULES.md and the job file the runner reads */
function writeShard(jobsDir, name, kind, files, extra = {}) {
  const dir = join(jobsDir, name)
  mkdirSync(dir, { recursive: true })
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(
      join(dir, file),
      typeof content === 'string' ? content : JSON.stringify(content, null, 1) + '\n',
    )
  }
  const { model, effort } = KINDS[kind]
  const ask = {
    'styles-looks':
      'Read RULES.md in the current directory and do exactly what it says: read the style digest in digest/ and looks.txt, then evidence.json, look at every contact sheet in sheets/ (and at single renders in render/ where you need detail), and write output.json and reasons.json here. Classify every template in evidence.json; do not stop early. Use only style ids from digest/ and look ids from looks.txt. Do not modify evidence.json.',
    'tags-en':
      'Read RULES.md in the current directory and do exactly what it says: read input.json and write output.json here (and lang.json when RULES.md asks for it). Work through every template in input.json carefully; do not stop early.',
    'tags-i18n':
      'Read RULES.md in the current directory and do exactly what it says: read input.json and write output.json here. Work through every template in input.json carefully; do not stop early.',
    lexicon:
      'Read RULES.md in the current directory and do exactly what it says: read input.json and write output.json here. Work through every concept in input.json carefully; do not stop early.',
    deco: 'Read RULES.md in the current directory and do exactly what it says: read input.json, look at the renders it names and write output.json here. Decide every key; do not stop early.',
    roles:
      'Read RULES.md in the current directory and do exactly what it says: read input.json, look at every render it names and write output.json here. Do not stop early.',
  }[kind]
  writeJson(join(jobsDir, `${name}.job.json`), {
    kind,
    model,
    effort,
    cwd: dir,
    prompt: ask,
    ...extra,
  })
  return name
}

function writeQueue(jobsDir, names, file = 'queue.txt') {
  writeFileSync(join(jobsDir, file), names.join('\n') + '\n')
  console.log(`${names.length} shard(s) queued in ${join(jobsDir, file)}`)
  console.log(`launch: bash ${join(here, 'run-jobs.sh')} ${join(jobsDir, file)} [parallel]`)
}

/**
 * The picker's styles (styles/styles.json less the looks and old ids) and the templates'
 * looks (looks/looks.json), as the styles-looks job and the tag jobs read them.
 */
function styleVocab() {
  const { map, aliases } = splitRules()
  const looks = readLooks()
  const styles = readStyles().filter((s) => !map[s.id] || map[s.id].kind === 'style')
  for (const [id, entry] of Object.entries(map)) if (entry.kind === 'alias') aliases[id] = entry.to
  return {
    styles,
    looks,
    vocab: {
      styles: new Map(styles.map((s) => [s.id, s.group])),
      looks: new Map(looks.map((s) => [s.id, s.group])),
      aliases,
    },
    names: new Map([...styles, ...looks].map((s) => [s.id, s])),
  }
}

function vocabText(rows, title) {
  const first = ['photo', 'visual', 'medium', 'drawing', 'painting', 'print', 'layout']
  const groups = [...new Set([...first, ...rows.map((s) => s.group)])]
  const out = [`# ${title}: id | group | English name`, '']
  for (const g of groups) {
    const list = rows.filter((s) => s.group === g)
    if (!list.length) continue
    out.push(`## group ${g}`, ...list.map((s) => `${s.id} | ${g} | ${s.en}`), '')
  }
  return out.join('\n')
}

const manifestAssets = () => readJson(join(ROOT, 'assets', 'manifest.json')).assets

function assetSource(rel) {
  const p = join(ROOT, 'assets', rel)
  if (!existsSync(p) || statSync(p).size > 2e6) return undefined
  return readFileSync(p, 'utf8')
}

function render(ids, out, flag) {
  mkdirSync(RENDER_TMP, { recursive: true })
  const args = [join(ROOT, 'tools', 'render.mjs'), ...ids, '--out', out, ...(flag ? [flag] : [])]
  const r = spawnSync('node', args, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: RENDER_TMP },
  })
  if (r.status !== 0)
    console.error(
      `render ${flag ?? ''} failed for ${ids.length} template(s):\n${r.stderr.slice(-2000)}`,
    )
}

/**
 * stylepick's style digest (packages/stylepick/tools/export/style-digest.ts): `digest/categories.md`
 * and one `digest/<level-1>.md` per top category, as shard files.
 */
function styleDigest() {
  const stylepick = join(ROOT, '..', 'stylepick')
  const r = spawnSync('bun', ['tools/export/style-digest.ts'], { cwd: stylepick, encoding: 'utf8' })
  if (r.status !== 0) fail(`style digest failed:\n${r.stderr}`)
  const dir = join(stylepick, 'dist', 'digest')
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .map((f) => [`digest/${f}`, readFileSync(join(dir, f), 'utf8')]),
  )
}

/** renders and contact sheets of styles-looks shards (tools/delivery/sheets.mjs), `parallel` at once */
function renderSheets(dirs, parallel) {
  mkdirSync(RENDER_TMP, { recursive: true })
  const groups = Array.from({ length: Math.min(parallel, dirs.length) }, (_, g) =>
    dirs.filter((_, i) => i % parallel === g),
  )
  const started = Date.now()
  let left = groups.length
  for (const group of groups) {
    const child = spawn('node', [join(here, 'sheets.mjs'), ...group], {
      cwd: ROOT,
      env: { ...process.env, TMPDIR: RENDER_TMP },
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    child.on('close', (code) => {
      if (code) console.error(`sheets.mjs exited ${code} for ${group.join(' ')}`)
      if (!--left)
        console.log(`renders and sheets done in ${Math.round((Date.now() - started) / 1000)} s`)
    })
  }
}

// ───────────────────────── prepare

function prepare(kind, flags) {
  if (!KINDS[kind]) fail(`unknown kind ${kind}: ${Object.keys(KINDS).join(', ')}`)
  const ids = flags.ids ? lines(flags.ids) : []
  const size = Number(flags.size ?? KINDS[kind].size)
  if (kind === 'tr') return prepareTr(ids, flags, size)
  if (!flags.jobs) fail('--jobs <dir> is required')
  const jobs = resolve(flags.jobs)
  mkdirSync(jobs, { recursive: true })
  const names = []
  if (kind === 'styles-looks') {
    const { looks } = styleVocab()
    const manifest = manifestAssets()
    const families = readFamilies()
    const done = (t) => t.styles?.length || t.looks?.length
    const todo = flags.all ? ids : ids.filter((id) => !done(readTemplate(id)))
    if (todo.length < ids.length)
      console.log(`${ids.length - todo.length} template(s) already have styles or looks`)
    const digest = styleDigest()
    const stylesOnly = !!flags['styles-only']
    for (const [i, part] of shards(todo, size).entries()) {
      const templates = part.map(readTemplate)
      const plan = sheetPlan(templates)
      const evidence = templates.map((t, n) => {
        const e = styleEvidence(t, { manifest, families, source: assetSource })
        if (t.styles?.length) e.earlierStyles = t.styles
        // --styles-only: the looks stay as they are (RULES.md, Looks)
        if (stylesOnly) e.fixedLooks = t.looks ?? []
        return { ...e, ...plan[n] }
      })
      names.push(
        writeShard(
          jobs,
          shardName(kind, i + 1),
          kind,
          {
            'RULES.md': prompt('styles-looks'),
            'looks.txt': vocabText(looks, 'Look vocabulary (layout and visual traits)'),
            'evidence.json': evidence,
            ...digest,
          },
          { ids: part, ...(stylesOnly ? { stylesOnly } : {}) },
        ),
      )
    }
    writeQueue(jobs, names)
    renderSheets(
      names.map((n) => join(jobs, n)),
      Number(flags.parallel ?? 6),
    )
    return
  } else if (kind === 'tags-en' || kind === 'tags-i18n') {
    const { names: styleNames } = styleVocab()
    const styleName = (s) => styleNames.get(s)
    const manifest = manifestAssets()
    const und = new Set(flags.und ? lines(flags.und) : [])
    for (const [i, part] of shards(ids, size).entries()) {
      const input = part.map((id) =>
        kind === 'tags-en'
          ? tagsEnInput(readTemplate(id), { manifest, styleName, und: und.has(id) })
          : tagsI18nInput(readTemplate(id), { styleName }),
      )
      const undHere = part.filter((id) => und.has(id))
      names.push(
        writeShard(
          jobs,
          shardName(kind, i + 1),
          kind,
          { 'RULES.md': prompt(kind), 'input.json': input },
          { ids: part, und: undHere },
        ),
      )
    }
  } else if (kind === 'lexicon') {
    const concepts = readJson(flags.concepts ?? join(ROOT, 'lexicon', 'concepts.json'))
    const seen = new Map()
    for (const f of readdirSync(join(ROOT, 'templates')).filter((f) => f.endsWith('.json'))) {
      const t = readJson(join(ROOT, 'templates', f))
      for (const tag of t.tags ?? []) {
        const k = String(tag).toLowerCase()
        const list = seen.get(k) ?? []
        if (list.length < 3) list.push(`${t.name} (${t.category})`)
        seen.set(k, list)
      }
    }
    for (const [lang, langName] of Object.entries(LEXICON_NAMES)) {
      const own = readJson(join(ROOT, 'lexicon', `${lang}.json`))
      const missing = concepts.filter((c) => !(c in own))
      if (!missing.length) continue
      const sampleKeys = SAMPLE_CONCEPTS.filter((c) => c in own)
      const sample = `{\n${sampleKeys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(own[k])}`).join(',\n')}\n}`
      const rules = prompt('lexicon')
        .replaceAll('LANGNAME', langName)
        .replaceAll('LANGCODE', lang)
        .replace('SAMPLE', sample)
      for (const [i, part] of shards(missing, size).entries()) {
        const input = part.map((concept) => ({ concept, seen: seen.get(concept) ?? [] }))
        names.push(
          writeShard(
            jobs,
            `lexicon-${lang}-${i + 1}`,
            kind,
            { 'RULES.md': rules, 'input.json': input },
            { lang, concepts: part },
          ),
        )
      }
    }
  } else if (kind === 'deco') {
    if (!flags.unsure)
      fail('prepare deco needs --unsure <file> (from tools/infer-deco.mjs --unsure)')
    const byTemplate = new Map()
    for (const line of lines(flags.unsure)) {
      const u = JSON.parse(line)
      const list = byTemplate.get(u.template) ?? []
      list.push(u)
      byTemplate.set(u.template, list)
    }
    const manifest = manifestAssets()
    for (const [i, part] of shards([...byTemplate.keys()], size).entries()) {
      const name = shardName(kind, i + 1)
      const dir = join(jobs, name)
      const started = Date.now()
      render(part, join(dir, 'render'))
      render(part, join(dir, 'deco'), '--deco')
      const input = part.map((id) => {
        const t = readTemplate(id)
        const pages = new Map()
        for (const u of byTemplate.get(id)) {
          const page = t.pages[u.page - 1]
          const node = flatElements(page.elements).find((n) => n.el.id === u.id)
          const el = node?.el ?? {}
          const entry = pages.get(u.page) ?? {
            page: u.page,
            render: `render/${id}/p${u.page}.png`,
            decoRender: `deco/${id}/p${u.page}.png`,
            elements: [],
          }
          const src = String(el.src ?? '')
          entry.elements.push({
            key: u.key,
            id: u.id,
            type: el.type,
            box: node
              ? [
                  Math.round(node.x),
                  Math.round(node.y),
                  Math.round(/** @type {number} */ (el.width ?? 0)),
                  Math.round(/** @type {number} */ (el.height ?? 0)),
                ]
              : undefined,
            shape: el.shapeId,
            fill:
              typeof el.fill === 'string' ? el.fill : el.fill ? 'gradient or pattern' : undefined,
            stroke: el.stroke,
            picture: src.startsWith('asset:')
              ? (manifest[src.slice(6)]?.description ?? src.slice(6))
              : undefined,
            proposal: u.deco ? `${u.deco}${u.ornamentKind ? `/${u.ornamentKind}` : ''}` : null,
            reason: u.reason,
          })
          pages.set(u.page, entry)
        }
        return {
          id,
          category: t.category,
          size: `${t.width}x${t.height}`,
          pages: [...pages.values()],
        }
      })
      const keys = input.flatMap((t) => t.pages.flatMap((p) => p.elements.map((e) => e.key)))
      names.push(
        writeShard(
          jobs,
          name,
          kind,
          { 'RULES.md': prompt('deco'), 'input.json': input },
          { ids: part, keys },
        ),
      )
      console.log(
        `${name}: ${part.length} template(s) rendered in ${Math.round((Date.now() - started) / 1000)} s`,
      )
    }
  } else if (kind === 'roles') {
    for (const [i, part] of shards(ids, size).entries()) {
      const name = shardName(kind, i + 1)
      const dir = join(jobs, name)
      const started = Date.now()
      render(part, join(dir, 'render'), '--roles')
      const input = part.map((id) => {
        const t = readTemplate(id)
        return {
          id,
          category: t.category,
          pages: t.pages.map((page, n) => ({
            page: page.id,
            number: n + 1,
            pageRole: page.role,
            render: `render/${id}/p${n + 1}.png`,
            elements: flatElements(page.elements).map(({ el, x, y }) => ({
              id: el.id,
              type: el.type,
              role: el.role,
              box: [
                Math.round(x),
                Math.round(y),
                Math.round(/** @type {number} */ (el.width ?? 0)),
                Math.round(/** @type {number} */ (el.height ?? 0)),
              ],
              ...(el.type === 'text'
                ? { text: String(el.text ?? '').slice(0, 80), fontSize: el.fontSize }
                : {}),
            })),
          })),
        }
      })
      names.push(
        writeShard(
          jobs,
          name,
          kind,
          { 'RULES.md': prompt('roles'), 'input.json': input },
          { ids: part },
        ),
      )
      console.log(
        `${name}: ${part.length} template(s) rendered in ${Math.round((Date.now() - started) / 1000)} s`,
      )
    }
  }
  writeQueue(jobs, names)
}

function prepareTr(given, flags, size) {
  const root = resolve(
    flags.jobs ?? process.env.GLADOFFICE_TR_JOBS ?? join(here, '../../../../../tr-jobs'),
  )
  const tag = flags.tag ?? fail('prepare tr needs --tag <name>, e.g. d012')
  const brief = readFileSync(join(root, 'PROMPT-codex-bl.md'), 'utf8')
  // --stale: jobs of the stale items only, which `apply` merges (template-semantics.md,
  // Translations, Source hashes and stale translations); by default also every other
  // language whose metadata in a template's own `i18n` is stale
  const stale = !!flags.stale
  if (stale && flags.all) fail('prepare tr: --all or --stale, not both')
  const ids = stale && !given.length ? allIds(ROOT) : given
  const langs = flags.langs
    ? flags.langs.split(',')
    : stale
      ? [
          ...new Set([
            ...TR_LANGS,
            ...staleTranslations({ ids: given.length ? given : null }).map((s) => s.lang),
          ]),
        ]
      : TR_LANGS
  for (const lang of langs)
    if (!TR_TARGET[lang] && !LEXICON_NAMES[lang]) fail(`prepare tr: no language name for ${lang}`)
  const names = []
  for (const lang of langs) {
    const all = join(root, `${tag}-${lang}-all`)
    const jobs = extract({ ids, lang, out: all, all: !!flags.all, stale })
    const files = readdirSync(all)
      .filter((f) => f.endsWith('.json'))
      .sort()
    for (const [i, part] of shards(files, size).entries()) {
      const name = `${tag}-${lang}-${i + 1}`
      const dir = join(root, name)
      mkdirSync(dir, { recursive: true })
      for (const f of part) renameSync(join(all, f), join(dir, f))
      const { model, effort } = KINDS.tr
      const target = TR_TARGET[lang] ?? LEXICON_NAMES[lang]
      const text = brief.split('JOBDIR').join(dir).split('TARGET').join(target)
      writeJson(join(root, `${name}.job.json`), {
        kind: 'tr',
        model,
        effort,
        cwd: root,
        prompt: text,
        lang,
      })
      names.push(name)
    }
    rmSync(all, { recursive: true, force: true })
    console.log(
      `${lang}: ${jobs.length} job(s), ${jobs.reduce((n, j) => n + j.items.length, 0)} text(s)`,
    )
  }
  mkdirSync(join(root, 'logs'), { recursive: true })
  writeQueue(root, names, `queue-${tag}.txt`)
}

// ───────────────────────── outputs

const outputOf = (dir, file = 'output.json') => {
  const p = join(dir, file)
  if (!existsSync(p)) return { missing: true }
  try {
    return { value: readJson(p) }
  } catch (err) {
    return { error: `${file} is not JSON: ${/** @type {Error} */ (err).message}` }
  }
}

/** a --styles-only job's output without its looks: they stay as they are, so only styles are checked */
function stylesOnly(job, output) {
  if (!job.stylesOnly || !output || typeof output !== 'object') return output
  return Object.fromEntries(
    Object.entries(output).map(([id, e]) => [
      id,
      e && typeof e === 'object' ? { ...e, looks: [] } : e,
    ]),
  )
}

/** the problems of one shard's output (empty when it is complete and valid) */
function shardProblems(shard) {
  const { job, dir } = shard
  if (job.kind === 'tr') {
    let left = 0
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.json')))
      left += readJson(join(dir, f)).items.filter((it) => typeof it.translation !== 'string').length
    return left ? [`${left} item(s) without a translation`] : []
  }
  const out = outputOf(dir)
  if (out.missing) return ['no output.json']
  if (out.error) return [out.error]
  if (job.kind === 'styles-looks')
    return checkStylesLooks(stylesOnly(job, out.value), job.ids, styleVocab().vocab).problems
  if (job.kind === 'tags-en') {
    const lang = job.und?.length ? outputOf(dir, 'lang.json') : { value: {} }
    if (lang.missing) return ['no lang.json']
    if (lang.error) return [lang.error]
    const problems = checkTagsEn(out.value, job.ids, { lang: lang.value, und: job.und })
    for (const id of job.und ?? []) if (!lang.value[id]) problems.push(`${id}: no lang`)
    return problems
  }
  if (job.kind === 'tags-i18n') return checkTagsI18n(out.value, job.ids)
  if (job.kind === 'lexicon') return checkLexicon(out.value, job.concepts)
  if (job.kind === 'deco') return checkDeco(out.value, job.keys)
  if (job.kind === 'roles') return checkRoles(out.value, job.ids)
  return [`unknown kind ${job.kind}`]
}

function left(flags) {
  let n = 0
  for (const shard of shardsOf(flags.jobs)) {
    const problems = shardProblems(shard)
    if (problems.length) {
      n++
      console.log(shard.name)
      console.error(
        `  ${problems.slice(0, 3).join('\n  ')}${problems.length > 3 ? `\n  … ${problems.length - 3} more` : ''}`,
      )
    }
  }
  console.error(`# ${n} shard(s) left`)
}

// ───────────────────────── merge

function editTemplate(id, edit, expected, dry) {
  const p = templatePath(id)
  const text = readFileSync(p, 'utf8')
  const out = guardedEdit(text, edit, expected)
  if (!dry && out !== text) writeFileSync(p, out)
  return out !== text
}

function merge(kind, flags) {
  const dry = !!flags['dry-run']
  const all = shardsOf(flags.jobs).filter((s) => s.job.kind === kind)
  const problems = []
  let changed = 0
  const ready = []
  for (const shard of all) {
    const p = shardProblems(shard)
    if (p.length) problems.push(...p.map((x) => `${shard.name}: ${x}`))
    else ready.push(shard)
  }
  if (kind === 'styles-looks') {
    const { vocab } = styleVocab()
    for (const { job, dir, name } of ready) {
      const { result } = checkStylesLooks(stylesOnly(job, outputOf(dir).value), job.ids, vocab)
      for (const [id, { styles, looks }] of Object.entries(result)) {
        if (job.stylesOnly) {
          // a reclassification: the styles are replaced, the looks stay
          const had = 'styles' in readTemplate(id)
          if (
            editTemplate(
              id,
              (text) => setMember(text, [], 'styles', styles, { after: 'tags', like: 'tags' }),
              (t) => (had ? { ...t, styles } : insertAfter(t, 'tags', 'styles', styles)),
              dry,
            )
          )
            changed++
          continue
        }
        if (!styles.length && !looks.length) continue
        const t = readTemplate(id)
        if (t.styles?.length || t.looks?.length) {
          console.log(`· ${name}: ${id} has styles or looks already; kept`)
          continue
        }
        // styles after tags, looks after them
        const fields = /** @type {[string, string[]][]} */ ([
          ['styles', styles],
          ['looks', looks],
        ]).filter(([, list]) => list.length)
        if (
          editTemplate(
            id,
            (text) =>
              fields.reduce(
                (out, [key, list], i) =>
                  setMember(out, [], key, list, {
                    after: i ? fields[i - 1][0] : 'tags',
                    like: 'tags',
                  }),
                text,
              ),
            (t) =>
              fields.reduce(
                (out, [key, list], i) => insertAfter(out, i ? fields[i - 1][0] : 'tags', key, list),
                t,
              ),
            dry,
          )
        )
          changed++
      }
    }
  } else if (kind === 'tags-en') {
    for (const { job, dir } of ready) {
      const out = outputOf(dir).value
      const lang = job.und?.length ? outputOf(dir, 'lang.json').value : {}
      for (const id of job.ids) {
        const tags = out[id]
        if (
          editTemplate(
            id,
            (text) => setMember(text, [], 'tags', tags),
            (t) => ({ ...t, tags }),
            dry,
          )
        )
          changed++
        const code = lang[id]
        if (code && !readTemplate(id).lang)
          editTemplate(
            id,
            (text) => setMember(text, [], 'lang', code, { after: 'author' }),
            (t) => insertAfter(t, 'author', 'lang', code),
            dry,
          )
      }
    }
  } else if (kind === 'tags-i18n') {
    for (const { job, dir, name } of ready) {
      const out = outputOf(dir).value
      // the English tags each template had when the job was made
      const english = new Map(
        (outputOf(dir, 'input.json').value ?? []).map((input) => [input.id, input.tags]),
      )
      for (const id of job.ids) if (!english.has(id)) english.set(id, readTemplate(id).tags)
      for (const id of job.ids) {
        const t = readTemplate(id)
        let did = false
        for (const lang of ['zh', 'fr']) {
          if (!t.i18n?.[lang]) {
            problems.push(`${name}: ${id} has no i18n.${lang}; kept`)
            continue
          }
          const tags = out[id][lang]
          // the hash of the English tags the job was made from (template-semantics.md,
          // Translations, Source hashes)
          const source = {
            ...t.i18n[lang].source,
            tags: sourceHash((english.get(id) ?? []).join('\n')),
          }
          did =
            editTemplate(
              id,
              (text) =>
                setMember(
                  setMember(text, ['i18n', lang], 'tags', tags, { after: 'name' }),
                  ['i18n', lang],
                  'source',
                  source,
                ),
              (x) => {
                x.i18n[lang] = t.i18n[lang].tags
                  ? { ...x.i18n[lang], tags }
                  : insertAfter(x.i18n[lang], 'name', 'tags', tags)
                x.i18n[lang].source = source
                return x
              },
              dry,
            ) || did
        }
        if (did) changed++
      }
      // translated tags may clear a template's last `EN: ` string (template-semantics.md, Translations)
      if (!dry) prunePendingMeta(job.ids)
    }
  } else if (kind === 'lexicon') {
    const byLang = new Map()
    for (const { job, dir } of ready) {
      const add = byLang.get(job.lang) ?? {}
      Object.assign(add, outputOf(dir).value)
      byLang.set(job.lang, add)
    }
    for (const [lang, add] of byLang) {
      const p = join(ROOT, 'lexicon', `${lang}.json`)
      const own = readJson(p)
      let n = 0
      for (const [k, v] of Object.entries(add))
        if (!(k in own)) {
          own[k] = v
          n++
        }
      const text = `{\n${Object.entries(own)
        .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
        .join(',\n')}\n}\n`
      if (!dry) writeFileSync(p, text)
      changed += n
      console.log(`${lang}: ${n} concept(s) added`)
    }
    if (!dry && byLang.size) {
      const r = spawnSync('node', [join(ROOT, 'scripts', 'build-lexicon.mjs')], {
        cwd: ROOT,
        encoding: 'utf8',
      })
      console.log(r.stdout.trim().split('\n').slice(-3).join('\n'))
      if (r.status !== 0) problems.push(`build-lexicon failed: ${r.stderr.trim().slice(-500)}`)
    }
  } else if (kind === 'deco') {
    const decisions = {}
    const ids = new Set()
    for (const { job, dir } of ready) {
      Object.assign(decisions, outputOf(dir).value)
      for (const id of job.ids) ids.add(id)
    }
    const file = join(dirname(queueOf(flags.jobs)), 'decisions.json')
    writeJson(file, decisions, 2)
    if (ids.size) {
      const args = [
        join(ROOT, 'tools', 'infer-deco.mjs'),
        ...ids,
        '--decisions',
        file,
        ...(dry ? [] : ['--write']),
      ]
      const r = spawnSync('node', args, { cwd: ROOT, encoding: 'utf8' })
      console.log(r.stdout.trim().split('\n').slice(-3).join('\n'))
      if (r.status !== 0) problems.push(`infer-deco failed: ${r.stderr.trim().slice(-500)}`)
    }
    changed = Object.keys(decisions).length
    console.log(`${changed} decision(s) in ${file}${dry ? ' (dry run: not written)' : ''}`)
  } else if (kind === 'roles') {
    for (const { dir, name } of ready) {
      for (const c of outputOf(dir).value) {
        try {
          const t = readTemplate(c.template)
          const page = t.pages.find((p, i) => p.id === c.page || i + 1 === Number(c.page))
          const el = page && flatElements(page.elements).find((n) => n.el.id === c.element)?.el
          if (!el) throw new Error(`no element ${c.element} on page ${c.page}`)
          if (c.role && el.deco)
            throw new Error(
              `${c.element} carries deco "${el.deco}": set the role and drop deco by hand`,
            )
          const ok = editTemplate(
            c.template,
            (text) => setRole(text, c.page, c.element, c.role),
            (x) => {
              const p = x.pages.find((pp, i) => pp.id === c.page || i + 1 === Number(c.page))
              const e = /** @type {{ el: Record<string, unknown> }} */ (
                flatElements(p.elements).find((n) => n.el.id === c.element)
              ).el
              if (c.role === null) delete e.role
              else e.role = c.role
              return x
            },
            dry,
          )
          if (ok) {
            changed++
            console.log(
              `${c.template} ${c.page}/${c.element}: ${el.role ?? '-'} → ${c.role ?? '-'}`,
            )
          }
        } catch (err) {
          problems.push(`${name}: ${c.template}: ${/** @type {Error} */ (err).message}`)
        }
      }
    }
  } else if (kind === 'tr') {
    const logs = join(dirname(queueOf(flags.jobs)), 'checks')
    mkdirSync(logs, { recursive: true })
    for (const { dir, name } of ready) {
      if (dry) continue
      const r = spawnSync('node', [join(ROOT, 'tools', 'translations.mjs'), 'apply', dir], {
        cwd: ROOT,
        encoding: 'utf8',
      })
      writeFileSync(join(logs, `apply-${name}.log`), r.stdout + r.stderr)
      const last = r.stdout.trim().split('\n').pop()
      console.log(`${name}: ${last}`)
      if (r.status !== 0) problems.push(`${name}: ${last} (see ${join(logs, `apply-${name}.log`)})`)
      changed++
    }
    // a translated name and description may clear a template's last `EN: ` string
    // (template-semantics.md, Translations, Pending catalogue metadata)
    if (!dry && ready.length)
      prunePendingMeta([
        ...new Set(
          ready.flatMap(({ dir }) =>
            readdirSync(dir)
              .filter((f) => f.endsWith('.json'))
              .map((f) => f.replace(/\.[a-z]{2}(-[A-Z]{2})?\.json$/, '')),
          ),
        ),
      ])
  } else fail(`unknown kind ${kind}`)
  for (const p of problems) console.log(`! ${p}`)
  console.log(
    `${kind}: ${ready.length}/${all.length} shard(s) valid, ${changed} change(s)${dry ? ' (dry run: nothing written)' : ''}, ${problems.length} problem(s)`,
  )
  if (problems.length) process.exitCode = 1
}

/** `obj` with `key: value` placed right after member `after` (or last) */
function insertAfter(obj, after, key, value) {
  const out = {}
  let placed = false
  for (const [k, v] of Object.entries(obj)) {
    if (k === key) continue
    out[k] = v
    if (k === after) {
      out[key] = value
      placed = true
    }
  }
  if (!placed) out[key] = value
  return out
}

// ───────────────────────── size checks of applied translations

async function checkTr(flags) {
  const list = shardsOf(flags.jobs).filter((s) => s.job.kind === 'tr')
  const tag = basename(queueOf(flags.jobs)).replace(/^queue-|\.txt$/g, '')
  const root = dirname(queueOf(flags.jobs))
  const checks = join(root, 'checks')
  mkdirSync(checks, { recursive: true })
  const idsOf = (lang) => [
    ...new Set(
      list
        .filter((s) => s.job.lang === lang)
        .flatMap((s) =>
          readdirSync(s.dir)
            .filter((f) => f.endsWith('.json'))
            .map((f) => f.replace(/\.[a-z]{2}\.json$/, '')),
        ),
    ),
  ]
  const langs = [...new Set(list.map((s) => s.job.lang))]
  if (langs.includes('zh')) langs.push('zh-TW')
  const summary = join(checks, `${tag}-summary.txt`)
  const run = (lang) =>
    /** @type {Promise<void>} */ (
      new Promise((done) => {
        const ids = idsOf(lang === 'zh-TW' ? 'zh' : lang)
        const report = join(checks, `${tag}-${lang}.json`)
        const log = join(checks, `${tag}-${lang}.log`)
        const child = spawn(
          'node',
          [
            join(ROOT, 'tools', 'translations.mjs'),
            'check',
            ...ids,
            '--lang',
            lang,
            '--fix-sizes',
            '--report',
            report,
          ],
          {
            cwd: ROOT,
            env: { ...process.env, TMPDIR: RENDER_TMP },
          },
        )
        let out = ''
        child.stdout.on('data', (d) => (out += d))
        child.stderr.on('data', (d) => (out += d))
        child.on('close', (code) => {
          writeFileSync(log, out)
          const line = `${lang}: exit=${code} ${out.trim().split('\n').pop()}`
          writeFileSync(summary, `${line}\n`, { flag: 'a' })
          console.log(line)
          done()
        })
      })
    )
  mkdirSync(RENDER_TMP, { recursive: true })
  // translations.mjs: run at most two checks at once
  const queue = [...langs]
  await Promise.all(
    [0, 1].map(async () => {
      while (queue.length) await run(queue.shift())
    }),
  )
  writeFileSync(summary, 'CHECK DONE\n', { flag: 'a' })
}

const { command, kind, flags } = parseArgs(process.argv.slice(2))
if (command === 'prepare') prepare(kind, flags)
else if (command === 'left') left(flags)
else if (command === 'merge') merge(kind, flags)
else if (command === 'check-tr') await checkTr(flags)
else
  fail('usage: jobs.mjs prepare|left|merge|check-tr … (see the header of tools/delivery/jobs.mjs)')
