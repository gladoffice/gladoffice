#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Imports Dot's template deliveries (packages/templates/IMPORT.md): the mechanical steps,
 * in order, stopping at the first hard failure. Every step records itself in the work
 * folder's state.json, so a rerun skips the steps already done.
 *
 *   node tools/import-delivery.mjs <zip|part|folder…> [--work <dir>] [--ledger <delivered.json>]
 *        [--redo <step>] [--from <step>] [--until <step>] [--skip-collisions] [--tests]
 *   node tools/import-delivery.mjs --work <dir> --status
 *   node tools/import-delivery.mjs --work <dir> --rollback
 *
 * Inputs are delivery zips (gladoffice-templates-delta-<label>-*.zip, the label NNN or a
 * series label A01, B01, C01, D01, E01, G01, N01), their .partNNN files with the merge note (see MERGE_NOTE in
 * import-delivery-core.mjs), or folders holding them; several deliveries are imported
 * together, in delivery order. The work folder (default ../dot-import/d<first>-<last> next
 * to the repository) holds the unpacked deliveries, state.json, new-ids.txt,
 * model-work.json and REPORT.md.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { serializeExclusions } from '../scripts/picture-records.mjs'
import { navStateProblems } from '../scripts/validate-rules.mjs'
import { addMarks, decorationPictureMarks, serializeMarks } from '../scripts/partly-restylable.mjs'
import { completePaletteText, setI18nMembers } from './delivery/jobs-core.mjs'
import { carryCreated } from './lib/created.mjs'
import { fileURLToPath } from 'node:url'
import {
  DELIVER_JSON,
  bakedHints,
  combineFragments,
  decoGaps,
  deliveredI18nSources,
  deliveredTranslation,
  finalVersions,
  groupDeliveryFiles,
  hasSubject,
  insertEntries,
  mergeFragment,
  mergeRelayout,
  normalizeAuthor,
  parseMergeNote,
  isReportFile,
  parseReportSections,
  pathLines,
  planCopy,
  relayoutProblems,
  rewriteAuthor,
  rolesSample,
  templateAssets,
  uniqueElementIds,
  summaryNamesDelivery,
  verifyEntries,
  verifyKeys,
  verifyRelayout,
  verifyTranslations,
} from './import-delivery-core.mjs'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = resolve(PKG, '..', '..')
const TEMPLATES = join(PKG, 'templates')
const MANIFEST = join(PKG, 'assets', 'manifest.json')
const MARKS = 'packages/templates/partly-restylable.json'
/** The relayout list of package A (template → the page ids Dot may change), IMPORT.md */
const RELAYOUT_LIST = join(PKG, 'tools', 'relayout-list.json')
/** Relaid templates imported so far: Dot's version and ours after the import (IMPORT.md) */
const RELAYOUT_RECORD = 'packages/templates/tools/relayout-imported.json'
const T_PREFIX = 'packages/templates/templates/'

/**
 * Keeps the file as it was before this import, once, so that --rollback restores it (or
 * removes it when it did not exist). Files the import created are removed by the rollback
 * anyway.
 */
function backupOnce(state, rel) {
  if (rel in state.backups || (state.created ?? []).includes(rel)) return
  const abs = join(REPO, rel)
  const backup = join(state.work, 'backup', rel.split('/').join('__'))
  mkdirSync(dirname(backup), { recursive: true })
  if (existsSync(abs)) copyFileSync(abs, backup)
  state.backups[rel] = existsSync(abs) ? backup : null
}

/**
 * Adds `entries` (`[id, reason]`) to the partly restylable marks (template-semantics.md,
 * Visual styles), a reason already there kept; the file is backed up once so that
 * --rollback restores it. Returns how many were added.
 */
function markPartlyRestylable(state, entries) {
  const abs = join(REPO, MARKS)
  backupOnce(state, MARKS)
  const { marks, added } = addMarks(existsSync(abs) ? readJson(abs) : {}, entries)
  if (added) writeFileSync(abs, serializeMarks(marks))
  return added
}

const STEPS = [
  ['unpack', 'join parts, check the merge notes, unzip each delivery'],
  ['verify', 'every file against summary.json (and Dot’s ledger) by SHA-256'],
  [
    'copy',
    'new templates, pictures, sources, translations, manifest/remakes entries; no overwrite',
  ],
  ['relayout', 'relaid templates: overwrite or three-way merge per page; conflicts reported'],
  ['dates', 'creation times: a relaid template keeps ours, a new one is dated now'],
  ['author', 'old author spellings to <model> <effort>'],
  ['looks', 'looks out of styles, old ids to their ids (stylepick template-id-map)'],
  ['ids', 'element ids unique within each page (later repeats renamed <id>-2 …)'],
  ['winding', 'joined shapes whose pieces cancel repaired (tools/fix-winding.ts --write)'],
  ['palette', 'colours of fills, strokes and text added to the palette'],
  ['nav', 'nav states on website topbar links (tools/nav-states.mjs)'],
  ['validate', 'the validator on the new templates'],
  ['roles', 'infer-roles --write on the new templates'],
  ['deco', 'infer-deco --write, unsure kinds to deco-unsure.jsonl'],
  ['schemes', 'both colour schemes stored in website and app templates (store-schemes.ts)'],
  ['revalidate', 'the validator on the annotated templates'],
  ['lang', 'language detection; und listed for a model'],
  [
    'translations',
    'Dot’s translations: fonts completed; files we do not ship held back; i18n source hashes',
  ],
  ['restyle', 'old-standard checks: path lines, deco gaps, subjects, report lists'],
  ['sizes', 'translation sizes of relaid and translated templates (--fix-sizes), zh-tw.mjs'],
  ['library', 'picture library records (scripts/build-library.mjs)'],
  ['index', 'build-index: catalogue, search, lexicon check'],
  ['check', 'the whole validator (and the template tests with --tests)'],
  ['report', 'REPORT.md and model-work.json'],
]
const STEP_NAMES = STEPS.map(([name]) => name)

// ---------------------------------------------------------------- arguments and state

const argv = process.argv.slice(2)
const flag = (k) => {
  const i = argv.indexOf(k)
  return i >= 0 ? !!argv.splice(i, 1) : false
}
const opt = (k) => {
  const i = argv.indexOf(k)
  return i >= 0 ? argv.splice(i, 2)[1] : undefined
}
const opts = {
  work: opt('--work'),
  ledger: opt('--ledger'),
  redo: opt('--redo'),
  from: opt('--from'),
  until: opt('--until'),
  skipCollisions: flag('--skip-collisions'),
  tests: flag('--tests'),
  status: flag('--status'),
  rollback: flag('--rollback'),
}
const inputs = argv

class Stop extends Error {}
/** A hard failure: the step is marked failed and the run stops with this message. @type {(message: string) => never} */
const stop = (message) => {
  throw new Stop(message)
}

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const writeJson = (path, value, indent = 1) =>
  writeFileSync(path, JSON.stringify(value, null, indent) + '\n')
const ms = (t) => Math.round(performance.now() - t)

const gitShow = (commit, rel) => {
  try {
    return execFileSync('git', ['-C', REPO, 'show', `${commit}:${rel}`], {
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
}
const sha256Of = (buf) => createHash('sha256').update(buf).digest('hex')

/** repository path → SHA-256 of every file below `root` (a delivery's files/, relayout/files/…) */
function hashTree(root) {
  const entries = {}
  const visit = (dir) => {
    for (const name of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
      const abs = join(dir, name.name)
      if (name.isDirectory()) visit(abs)
      else entries[relative(root, abs).split('\\').join('/')] = sha256File(abs)
    }
  }
  visit(root)
  return entries
}

function deliveryFiles(paths) {
  const files = []
  for (const p of paths) {
    const abs = resolve(p)
    if (!existsSync(abs)) stop(`no such file or folder: ${p}`)
    if (statSync(abs).isDirectory()) for (const f of readdirSync(abs)) files.push(join(abs, f))
    else files.push(abs)
  }
  const byName = new Map(files.map((f) => [basename(f), f]))
  const groups = groupDeliveryFiles([...byName.keys()])
  if (!groups.length) stop('no delivery zip, part or merge note among the inputs')
  return groups.map((g) => ({
    label: g.label,
    series: g.series,
    seq: g.seq,
    zip: g.zip,
    whole: g.whole ? byName.get(g.zip) : null,
    parts: g.parts.map((n) => byName.get(n)),
    note: g.note ? byName.get(g.note) : null,
  }))
}

function loadState(work) {
  const path = join(work, 'state.json')
  if (!existsSync(path)) return null
  const state = readJson(path)
  // work folders of imports before the series labels name deliveries by number only
  for (const d of state.deliveries)
    d.label ??= d.zip.match(/^gladoffice-templates-delta-([A-EGNO]?\d+)-/)[1]
  return state
}
function saveState(work, state) {
  writeJson(join(work, 'state.json'), state)
}

// ---------------------------------------------------------------- helpers

/** Runs a Node tool of the package; its output goes to the work folder's log. */
function tool(state, args, { allowFail = false } = {}) {
  const res = spawnSync(process.execPath, args, {
    cwd: PKG,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: {
      ...process.env,
      TMPDIR: process.env.TMPDIR ?? join(process.env.HOME ?? '', '.cache', 'gladoffice-e2e-tmp'),
    },
  })
  const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
  writeFileSync(join(state.work, 'tools.log'), `\n$ node ${args.join(' ').slice(0, 400)}\n${out}`, {
    flag: 'a',
  })
  if (res.status !== 0 && !allowFail)
    stop(`node ${args.slice(0, 2).join(' ')} … failed (exit ${res.status}):\n${tail(out, 40)}`)
  return { code: res.status, out }
}
const tail = (text, n) => text.trim().split('\n').slice(-n).join('\n')

const newIds = (state) => state.newIds ?? []
/** relaid templates that were written (or already equal Dot's version) */
const relaidIds = (state) => Object.keys(state.relaid ?? {}).sort()
/** templates the per-template steps run on: the new ones and the relaid ones */
const processedIds = (state) => [...new Set([...newIds(state), ...relaidIds(state)])]
const templatePath = (id) => join(TEMPLATES, `${id}.json`)
const templateFiles = (state) => processedIds(state).map((id) => `templates/${id}.json`)

// ---------------------------------------------------------------- steps

const steps = {
  async unpack(state) {
    const out = []
    for (const d of state.deliveries) {
      const dir = join(state.work, 'unpacked', d.label)
      let zip = d.whole
      if (!zip) {
        if (!d.note) stop(`delivery ${d.label}: parts without their merge note (${d.zip})`)
        const note = parseMergeNote(readFileSync(d.note, 'utf8'))
        if (note.parts.length !== d.parts.length)
          stop(
            `delivery ${d.label}: the merge note lists ${note.parts.length} parts, ${d.parts.length} are here`,
          )
        for (const [i, part] of d.parts.entries()) {
          const want = note.parts[i]
          if (basename(part) !== want.name)
            stop(
              `delivery ${d.label}: part ${i + 1} is ${basename(part)}, the note says ${want.name}`,
            )
          if (statSync(part).size !== want.size || sha256File(part) !== want.sha256)
            stop(
              `delivery ${d.label}: ${want.name} differs from its merge note (size or SHA-256); download it again`,
            )
        }
        zip = join(state.work, 'joined', d.zip)
        mkdirSync(dirname(zip), { recursive: true })
        const outStream = createWriteStream(zip)
        for (const part of d.parts)
          await new Promise((done, fail) => {
            const rs = createReadStream(part)
            rs.on('error', fail).on('end', () => done(undefined))
            rs.pipe(outStream, { end: false })
          })
        outStream.end()
        await /** @type {Promise<void>} */ (new Promise((r) => outStream.on('close', r)))
        if (statSync(zip).size !== note.size || sha256File(zip) !== note.sha256)
          stop(`delivery ${d.label}: the joined zip differs from its merge note`)
      } else if (d.note) {
        const note = parseMergeNote(readFileSync(d.note, 'utf8'))
        if (note.sha256 && sha256File(zip) !== note.sha256)
          stop(`delivery ${d.label}: ${d.zip} differs from the SHA-256 in its merge note`)
      }
      const test = spawnSync('unzip', ['-tqq', zip], { encoding: 'utf8' })
      if (test.status !== 0)
        stop(
          `delivery ${d.label}: ${basename(zip)} is damaged:\n${tail(test.stdout + test.stderr, 10)}`,
        )
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      execFileSync('unzip', ['-qq', '-o', zip, '-d', dir])
      out.push(`${d.label}: ${basename(zip)}`)
      d.dir = dir
    }
    return out.join('; ')
  },

  verify(state) {
    const ledgerDoc = opts.ledger ? readJson(opts.ledger) : null
    if (ledgerDoc) {
      state.ledgerFiles = ledgerDoc.files
      state.ledgerKeys = ledgerDoc.keys ?? null
    }
    const ledger = state.ledgerFiles
    // the deliveries are ordered increments: a file a later one replaces is checked against
    // its own summary.json, the last version against the ledger
    const entriesOf = state.deliveries.map((d) => ({
      label: d.label,
      files: hashTree(join(d.dir, 'files')),
      relayout: hashTree(join(d.dir, 'relayout', 'files')),
      translations: hashTree(join(d.dir, 'translations', 'files')),
    }))
    const { replaced, later } = finalVersions(
      entriesOf.map((e) => ({
        label: e.label,
        entries: { ...e.files, ...e.relayout, ...e.translations },
      })),
    )
    const combined = combineFragments(
      state.deliveries.map((d) => readJson(join(d.dir, 'json-additions.json'))),
    )
    // relaid templates: the relayout list, and the manifest with the delivered cut-outs
    const anyRelayout = entriesOf.some((e) => Object.keys(e.relayout).length)
    if (anyRelayout && !existsSync(RELAYOUT_LIST))
      stop(`relaid templates delivered, but ${relative(REPO, RELAYOUT_LIST)} is missing`)
    const list = new Map(
      anyRelayout ? readJson(RELAYOUT_LIST).map((r) => [r.template, r.pages]) : [],
    )
    const manifest = anyRelayout
      ? {
          ...readJson(MANIFEST).assets,
          ...(combined['packages/templates/assets/manifest.json']?.entries ?? {}),
        }
      : {}
    const batchTemplates = new Set(
      entriesOf.flatMap((e) =>
        Object.keys(e.files)
          .filter((r) => r.startsWith(T_PREFIX) && r.endsWith('.json'))
          .map((r) => basename(r, '.json')),
      ),
    )
    const lines = (path) =>
      existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : null
    let files = 0
    for (const [i, d] of state.deliveries.entries()) {
      const summary = readJson(join(d.dir, 'summary.json'))
      if (!summaryNamesDelivery(summary, d.label))
        stop(
          `delivery ${d.label}: summary.json says delivery ${summary.delivery}${summary.series ? ` of series ${summary.series}` : ''}`,
        )
      const { files: entries, relayout: relaid, translations } = entriesOf[i]
      const problems = verifyEntries(entries, summary, ledger, later[d.label])
      const ids = lines(join(d.dir, 'notes', 'template-ids.txt'))
      if (ids && ids.sort().join() !== [...(summary.templates ?? [])].sort().join())
        problems.push('notes/template-ids.txt and summary.json list different templates')
      if (d.series === 'A' && summary.templates?.length)
        problems.push(
          `series A relays out existing templates; it delivers ${summary.templates.length} new one(s)`,
        )
      const relayoutPath = join(d.dir, 'relayout', 'relayout.json')
      const relayout = existsSync(relayoutPath) ? readJson(relayoutPath) : {}
      if (Object.keys(relaid).length || Object.keys(relayout).length) {
        problems.push(
          ...verifyRelayout(
            relaid,
            relayout,
            summary,
            lines(join(d.dir, 'notes', 'relayout-ids.txt')),
            list,
            ledger,
            later[d.label],
          ),
        )
        // Dot's rules, checked again against the base the delivery names
        for (const [rel, info] of Object.entries(relayout)) {
          if (!(rel in relaid)) continue
          const base = summary.baseCommit && gitShow(summary.baseCommit, rel)
          if (!base) {
            problems.push(`${rel}: no base version at ${summary.baseCommit ?? '(no baseCommit)'}`)
            continue
          }
          if (sha256Of(base) !== info.baseSha256)
            problems.push(
              `${rel}: the base version at ${summary.baseCommit} differs from baseSha256`,
            )
          const theirs = readJson(join(d.dir, 'relayout', 'files', rel))
          const r = relayoutProblems(
            JSON.parse(base.toString('utf8')),
            theirs,
            list.get(info.template) ?? [],
            manifest,
          )
          problems.push(...r.problems.map((p) => `${rel}: ${p}`))
          if (r.changed.join() !== (info.pagesChanged ?? []).join())
            problems.push(
              `${rel}: pages ${r.changed.join(', ') || 'none'} changed, relayout.json says ${(info.pagesChanged ?? []).join(', ')}`,
            )
        }
      }
      problems.push(
        ...verifyTranslations(translations, summary, batchTemplates, ledger, later[d.label]),
      )
      if (problems.length)
        stop(
          `delivery ${d.label}: ${problems.length} problem(s):\n  ${problems.slice(0, 30).join('\n  ')}`,
        )
      d.entries = entries
      d.relayoutEntries = relaid
      d.relayout = relayout
      d.translationEntries = translations
      d.replaces = (replaced[d.label] ?? []).filter((r) => r.startsWith(T_PREFIX))
      d.baseCommit = summary.baseCommit
      files +=
        Object.keys(entries).length + Object.keys(relaid).length + Object.keys(translations).length
    }
    let keys = 0
    if (state.ledgerKeys) {
      const problems = verifyKeys(combined, state.ledgerKeys)
      if (problems.length)
        stop(
          `json-additions: ${problems.length} problem(s):\n  ${problems.slice(0, 30).join('\n  ')}`,
        )
      keys = Object.values(combined).reduce((n, f) => n + Object.keys(f.entries).length, 0)
    }
    const nReplaced = state.deliveries.reduce((n, d) => n + d.replaces.length, 0)
    const nRelaid = new Set(state.deliveries.flatMap((d) => Object.keys(d.relayoutEntries))).size
    const nTr = state.deliveries.reduce((n, d) => n + Object.keys(d.translationEntries).length, 0)
    return `${files} files match their SHA-256${ledger ? ' and Dot’s ledger' : ''}${keys ? `; ${keys} manifest/remakes keys match the ledger` : ''}; ${nRelaid} relaid template(s) keep Dot’s rules; ${nTr} translation file(s); ${nReplaced} template(s) replaced by a later delivery of the batch`
  },

  copy(state) {
    // later deliveries replace what earlier ones of the batch delivered (Dot's corrections)
    const incoming = /** @type {Record<string, string>} */ ({})
    const from = /** @type {Record<string, string>} */ ({})
    for (const d of state.deliveries) {
      for (const [rel, sha] of Object.entries(d.entries)) {
        incoming[rel] = sha
        from[rel] = join(d.dir, 'files', rel)
      }
      // translations of the new templates (package B), under the same rule
      for (const [rel, sha] of Object.entries(d.translationEntries ?? {})) {
        incoming[rel] = sha
        from[rel] = join(d.dir, 'translations', 'files', rel)
      }
    }
    const plan = planCopy(incoming, (rel) => {
      const abs = join(REPO, rel)
      return existsSync(abs) ? sha256File(abs) : null
    })
    // a template id may also collide through another category prefix: ids are unique
    const combined = combineFragments(
      state.deliveries.map((d) => readJson(join(d.dir, 'json-additions.json'))),
    )
    const jsonCollisions = []
    const added = new Map()
    for (const [rel, fragment] of Object.entries(combined)) {
      if (
        !DELIVER_JSON.some((p) => rel === p || (p.endsWith('/') && rel.startsWith(p))) ||
        rel.includes('..')
      )
        stop(`json-additions.json writes ${rel}, which a delivery may not change`)
      const abs = join(REPO, rel)
      const r = mergeFragment(existsSync(abs) ? readJson(abs) : {}, fragment)
      jsonCollisions.push(...r.collisions.map((k) => `${rel}#${k}`))
      added.set(rel, r.added)
      state.counts[rel] = r.added.length
    }
    state.collisions = [...plan.collision, ...jsonCollisions]
    if (state.collisions.length && !opts.skipCollisions)
      stop(
        `${state.collisions.length} collision(s): files or keys already in the repository with other contents. Nothing was copied.\n  ${state.collisions.slice(0, 30).join('\n  ')}\nRerun with --skip-collisions to import the rest and list these in the report.`,
      )
    // a template whose own file collides is not imported, nor are its translations; its new
    // pictures are still copied (pictures are shared names)
    const skipped = new Set(plan.collision)
    const skippedIds = new Set(
      plan.collision.filter((r) => r.startsWith(T_PREFIX)).map((r) => basename(r, '.json')),
    )
    const isTranslation = (rel) => rel.startsWith('packages/templates/translations/')
    for (const rel of plan.new)
      if (isTranslation(rel) && skippedIds.has(basename(rel, '.json'))) skipped.add(rel)
    state.created = state.created ?? []
    for (const rel of added.keys()) backupOnce(state, rel)
    for (const rel of plan.new) {
      if (skipped.has(rel)) continue
      const abs = join(REPO, rel)
      mkdirSync(dirname(abs), { recursive: true })
      copyFileSync(from[rel], abs)
      if (!state.created.includes(rel)) state.created.push(rel)
    }
    // the new keys only, written into the file's text: a cut-out record right after its
    // original's (IMAGES.md §13), any other at the end; no other line changes
    for (const [rel, keys] of added) {
      if (!keys.length) continue
      const abs = join(REPO, rel)
      const { field, entries } = combined[rel]
      const add = Object.fromEntries(keys.map((k) => [k, entries[k]]))
      if (existsSync(abs)) writeFileSync(abs, insertEntries(readFileSync(abs, 'utf8'), field, add))
      else writeJson(abs, field ? { [field]: add } : add, 2)
    }
    // templates this import wrote (a rerun finds its own earlier copies identical); an
    // identical template that was already in the repository is not new
    const ours = new Set(state.created)
    const mine = [...plan.new, ...plan.same.filter((r) => ours.has(r))].filter(
      (r) => !skipped.has(r),
    )
    const ids = mine
      .filter((r) => r.startsWith(T_PREFIX) && r.endsWith('.json'))
      .map((r) => basename(r, '.json'))
      .sort()
    state.newIds = ids
    // translations Dot delivered (`<lang>/<id>.json`): no translation job for them
    state.deliveredTranslations = mine
      .filter(isTranslation)
      .map((r) => r.slice('packages/templates/translations/'.length, -5))
      .sort()
    writeFileSync(join(state.work, 'new-ids.txt'), ids.join('\n') + '\n')
    const pics = plan.new.filter((r) => r.includes('/assets/img/')).length
    const srcs = plan.new.filter((r) => r.includes('/assets/src/')).length
    return `${ids.length} templates, ${pics} pictures, ${srcs} sources, ${state.deliveredTranslations.length} translations new; ${plan.same.length} identical files skipped; ${state.collisions.length} collision(s); manifest entries +${state.counts['packages/templates/assets/manifest.json'] ?? 0}`
  },

  relayout(state) {
    // the last version of each relaid template in the batch; the earlier ones are Dot's too
    const last = new Map()
    const earlier = new Map()
    for (const d of state.deliveries)
      for (const [rel, sha] of Object.entries(d.relayoutEntries ?? {})) {
        if (last.has(rel))
          (earlier.get(rel) ?? earlier.set(rel, []).get(rel)).push(last.get(rel).sha)
        last.set(rel, { sha, d, info: d.relayout[rel] })
      }
    state.relaid = {}
    state.relayoutConflicts = []
    if (!last.size) return { skipped: 'no relaid templates' }
    const recordAbs = join(REPO, RELAYOUT_RECORD)
    const record = existsSync(recordAbs) ? readJson(recordAbs) : {}
    const counts = { overwritten: 0, merged: 0, same: 0 }
    for (const [rel, { sha, d, info }] of [...last].sort(([a], [b]) => a.localeCompare(b))) {
      const id = basename(rel, '.json')
      const abs = join(REPO, rel)
      const theirsPath = join(d.dir, 'relayout', 'files', rel)
      // ours is the file as it was before this import (a rerun starts from the backup)
      const oursPath = state.backups[rel] ?? (existsSync(abs) ? abs : null)
      if (!oursPath) {
        state.relayoutConflicts.push({
          id,
          delivery: d.label,
          conflicts: ['no longer in the repository'],
        })
        continue
      }
      const oursSha = sha256File(oursPath)
      // Dot's base, a version Dot delivered before, or ours after an earlier import of Dot's
      const replaceable = new Set(
        [
          info.baseSha256,
          ...(earlier.get(rel) ?? []),
          record[id]?.sha256,
          record[id]?.imported,
        ].filter(Boolean),
      )
      let how
      let took = []
      if (oursSha === sha) {
        how = 'same'
        if (oursPath !== abs) copyFileSync(theirsPath, abs)
      } else if (replaceable.has(oursSha)) {
        how = 'overwritten'
        backupOnce(state, rel)
        copyFileSync(theirsPath, abs)
      } else {
        const base = gitShow(d.baseCommit, rel)
        const m = mergeRelayout({
          baseText: /** @type {Buffer} */ (base).toString('utf8'),
          theirsText: readFileSync(theirsPath, 'utf8'),
          oursText: readFileSync(oursPath, 'utf8'),
          pagesChanged: info.pagesChanged,
        })
        if (m.conflicts.length) {
          state.relayoutConflicts.push({ id, delivery: d.label, conflicts: m.conflicts })
          continue
        }
        how = 'merged'
        took = m.took
        backupOnce(state, rel)
        writeFileSync(abs, /** @type {string} */ (m.text))
      }
      counts[how]++
      state.relaid[id] = {
        delivery: d.label,
        how,
        pagesChanged: info.pagesChanged,
        sha256: sha,
        took,
      }
    }
    return `${relaidIds(state).length} relaid template(s): ${counts.overwritten} overwritten, ${counts.merged} merged per page, ${counts.same} already Dot's; ${state.relayoutConflicts.length} conflict(s), not written`
  },

  dates(state) {
    // template-semantics.md, Creation time: set once, when the file is first written
    const now = new Date()
    let kept = 0
    let dated = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const text = readFileSync(path, 'utf8')
      const backup = state.backups[`${T_PREFIX}${id}.json`]
      const previous = backup && existsSync(backup) ? readFileSync(backup, 'utf8') : null
      const out = carryCreated(text, previous, now)
      if (out === text) continue
      writeFileSync(path, out)
      if (previous && JSON.parse(previous).created) kept++
      else dated++
    }
    return `${kept} relaid template(s) kept their creation time, ${dated} dated now`
  },

  async author(state) {
    const { authorProblem } = await import('../scripts/validate-core.mjs')
    const changed = {}
    const bad = []
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const text = readFileSync(path, 'utf8')
      const t = JSON.parse(text)
      if (typeof t.author !== 'string') continue
      const next = normalizeAuthor(t.author)
      if (next !== t.author) {
        writeFileSync(path, rewriteAuthor(text, next))
        changed[`${t.author} → ${next}`] = (changed[`${t.author} → ${next}`] ?? 0) + 1
        state.authorFixed.push(id)
      }
      const problem = authorProblem(next)
      if (problem) bad.push(`${id}: "${next}": ${problem}`)
    }
    if (bad.length)
      stop(
        `${bad.length} author(s) still not in the <model> <effort> format; fix by hand:\n  ${bad.slice(0, 20).join('\n  ')}`,
      )
    const summary = Object.entries(changed).map(([k, v]) => `${k} ×${v}`)
    return summary.length ? summary.join('; ') : 'all authors already in the format'
  },

  async looks(state) {
    const { splitRules } = await import('../scripts/style-names.mjs')
    const { splitTemplateText } = await import('./split-looks-core.mjs')
    const { map, aliases } = splitRules()
    let changed = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const text = readFileSync(path, 'utf8')
      const out = splitTemplateText(text, map, aliases)
      if (out === text) continue
      writeFileSync(path, out)
      changed++
    }
    return `${changed} template(s) had looks or old ids in styles`
  },

  ids(state) {
    let templates = 0
    let elements = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const r = uniqueElementIds(readFileSync(path, 'utf8'))
      if (!r.renamed) continue
      writeFileSync(path, r.text)
      templates++
      elements += r.renamed
    }
    return `${elements} element(s) renamed in ${templates} template(s)`
  },

  palette(state) {
    // AUTHORING.md, Restylable templates rule 4: every colour a fill, stroke or text uses
    // is in the palette, however many that is
    let fixed = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const out = completePaletteText(readFileSync(path, 'utf8'))
      if (!out) continue
      writeFileSync(path, out)
      fixed++
    }
    return `${fixed} palette(s) completed`
  },

  async nav(state) {
    // websites made before the nav-state rule (docs/spec/motion.md, 9.30): their topbar
    // links get nav states and lose the drawn active markers, as tools/nav-states.mjs did
    // for the catalogue; a website the rule already accepts is left alone
    const { applyNavStates, readRaw } = await import('./nav-states.mjs')
    let sites = 0
    let markers = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const raw = readFileSync(path, 'utf8')
      const t = JSON.parse(raw)
      if (!navStateProblems(t).length) continue
      const out = readRaw(raw)
      const r = applyNavStates(t, out)
      if (!r) continue
      const indent = /\n( +)"/.exec(raw)?.[1].length ?? 2
      writeFileSync(path, `${JSON.stringify(out, null, indent)}\n`)
      sites++
      markers += r.markers
    }
    return `${sites} website(s) given nav states, ${markers} active marker(s) removed`
  },

  validate(state) {
    if (!processedIds(state).length) return 'no new or relaid templates'
    const r = tool(state, ['scripts/validate.mjs', ...templateFiles(state)], { allowFail: true })
    // a page without roles is filled by the roles step, a missing colour scheme by the
    // schemes step; anything else stops the import
    const errors = r.out.split('\n').filter((l) => l.startsWith('  - '))
    const others = errors.filter(
      (l) =>
        !/no element has a text or media role|needs role "section"|colorScheme missing/.test(l),
    )
    if (r.code !== 0 && (others.length || !errors.length))
      stop(
        `the validator rejects ${others.length} thing(s) in the new templates:\n${others.slice(0, 40).join('\n') || tail(r.out, 40)}`,
      )
    return r.code === 0
      ? tail(r.out, 1)
      : 'only missing roles or schemes; the roles and schemes steps add them'
  },

  roles(state) {
    if (!processedIds(state).length) return 'no new or relaid templates'
    return (
      tail(tool(state, ['tools/infer-roles.mjs', ...processedIds(state), '--write']).out, 1) ||
      'done'
    )
  },

  deco(state) {
    if (!processedIds(state).length) return 'no new or relaid templates'
    // kinds Dot set are kept; sure kinds are written; unsure ones go to the review job
    for (const id of processedIds(state)) {
      const t = readJson(templatePath(id))
      state.decoBefore[id] = countDeco(t)
    }
    const unsure = join(state.work, 'deco-unsure.jsonl')
    const r = tool(state, [
      'tools/infer-deco.mjs',
      ...processedIds(state),
      '--write',
      '--unsure',
      unsure,
    ])
    return r.out.trim().split('\n').slice(-2).join('; ')
  },

  winding(state) {
    // svg-asset-library.md, 13: a generator that joins shapes of one colour into one path
    // leaves holes where opposite pieces overlap; the validator rejects them, so repair first
    const ids = processedIds(state)
    if (!ids.length) return 'no new or relaid templates'
    const res = spawnSync('bun', ['tools/fix-winding.ts', '--write', ...ids], {
      cwd: PKG,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
    writeFileSync(join(state.work, 'tools.log'), `\n$ bun tools/fix-winding.ts --write …\n${out}`, {
      flag: 'a',
    })
    if (res.status !== 0)
      stop(`bun tools/fix-winding.ts failed (exit ${res.status}):\n${tail(out, 40)}`)
    return tail(out, 1)
  },

  schemes(state) {
    // template-semantics.md, Light and dark: after roles and deco, which decide the map
    const ids = processedIds(state)
    if (!ids.length) return 'no new or relaid templates'
    const res = spawnSync('bun', ['tools/store-schemes.ts', ...ids], {
      cwd: PKG,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    const out = `${res.stdout ?? ''}${res.stderr ?? ''}`
    writeFileSync(join(state.work, 'tools.log'), `\n$ bun tools/store-schemes.ts …\n${out}`, {
      flag: 'a',
    })
    if (res.status !== 0)
      stop(`bun tools/store-schemes.ts failed (exit ${res.status}):\n${tail(out, 40)}`)
    return tail(out, 1)
  },

  revalidate(state) {
    if (!processedIds(state).length) return 'no new or relaid templates'
    const r = tool(state, ['scripts/validate.mjs', ...templateFiles(state)], { allowFail: true })
    if (r.code !== 0) stop(`the validator rejects annotated templates:\n${tail(r.out, 40)}`)
    return tail(r.out, 1)
  },

  async lang(state) {
    const { detectTemplateLanguage } = await import('../scripts/detect-lang.mjs')
    const { readFamilies } = await import('../scripts/build-translations.mjs')
    const families = readFamilies()
    const counts = {}
    state.langs = {}
    for (const id of newIds(state)) {
      const lang = detectTemplateLanguage(readJson(templatePath(id)), families)
      state.langs[id] = lang
      counts[lang] = (counts[lang] ?? 0) + 1
    }
    const und = Object.keys(state.langs).filter((id) => state.langs[id] === 'und')
    if (!newIds(state).length) return 'no new templates'
    return `${Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}; ${und.length} und (a model names their language)`
  },

  async translations(state) {
    // Dot's translations of new templates (package B): fonts completed as apply sets them,
    // source hashes recorded from the delivered template's text where Dot brings none
    // (template-semantics.md, Translations, Source hashes); a file we do not ship (no
    // texts, or the template's own language) is removed and listed in held-translations.tsv
    const { readFamilies } = await import('../scripts/build-translations.mjs')
    const families = readFamilies()
    const held = []
    let fixed = 0
    for (const rel of state.deliveredTranslations ?? []) {
      const [lang, id] = rel.split('/')
      const path = join(PKG, 'translations', lang, `${id}.json`)
      if (!existsSync(path)) continue
      const tr = readJson(path)
      const r = deliveredTranslation(
        readJson(templatePath(id)),
        tr,
        lang,
        state.langs?.[id],
        families,
      )
      if (r?.hold) {
        unlinkSync(path)
        held.push([rel, r.hold])
      } else if (r) {
        writeJson(path, r.translation, 2)
        fixed++
      }
    }
    // the metadata in each template's own i18n records its source as well: Dot's hashes,
    // else the delivered English (a relaid template keeps ours where Dot left the value)
    let entries = 0
    for (const id of processedIds(state)) {
      const path = templatePath(id)
      const text = readFileSync(path, 'utf8')
      const backup = state.backups?.[relative(REPO, path)]
      const ours = backup && existsSync(backup) ? readJson(backup) : null
      const sources = deliveredI18nSources(JSON.parse(text), ours)
      const langs = Object.keys(sources)
      if (!langs.length) continue
      writeFileSync(
        path,
        setI18nMembers(text, Object.fromEntries(langs.map((l) => [l, { source: sources[l] }]))),
      )
      entries += langs.length
    }
    const gone = new Set(held.map(([rel]) => rel))
    state.deliveredTranslations = state.deliveredTranslations.filter((rel) => !gone.has(rel))
    state.heldTranslations = [...(state.heldTranslations ?? []), ...held]
    writeFileSync(
      join(state.work, 'held-translations.tsv'),
      state.heldTranslations.map((r) => r.join('\t')).join('\n') + '\n',
    )
    return `${fixed} translation(s) given fonts that draw their texts; ${held.length} held back (held-translations.tsv); ${entries} i18n entr(ies) given source hashes`
  },

  restyle(state) {
    const manifest = readJson(MANIFEST).assets
    const ids = new Set(processedIds(state))
    const fresh = new Set(newIds(state))
    const reportText = state.deliveries
      .flatMap((d) =>
        (existsSync(join(d.dir, 'notes')) ? readdirSync(join(d.dir, 'notes')) : [])
          .filter(isReportFile)
          .map((f) => readFileSync(join(d.dir, 'notes', f), 'utf8')),
      )
      .join('\n')
    const assetsOf = new Map(
      processedIds(state).map((id) => [id, templateAssets(readJson(templatePath(id)))]),
    )
    const allAssets = new Set([...assetsOf.values()].flat())
    // a conflicting relaid template is not imported, but Dot's cut-out lines for it still count
    const conflicting = (state.relayoutConflicts ?? []).map((c) => c.id)
    const listed = parseReportSections(reportText, {
      ids: new Set([...ids, ...conflicting]),
      assets: allAssets,
    })
    listed.notRestylable = listed.notRestylable.filter(([id]) => ids.has(id))
    const rows = {}
    const add = (id, why) => (rows[id] ??= []).push(why)
    for (const [id, why] of listed.notRestylable) add(id, `Dot: ${why}`)
    const noSubject = []
    const lines = {}
    for (const id of processedIds(state)) {
      const t = readJson(templatePath(id))
      const p = pathLines(t)
      if (p.length) {
        lines[id] = p
        add(id, `${p.length} hand-drawn line(s) drawn as paths (no native strokeKind)`)
      }
      const gaps = decoGaps(t)
      if (gaps.length)
        add(id, `${gaps.length} decoration element(s) without a deco kind after inference`)
      // subjects and prompt hints concern the new pictures: relaid templates keep theirs
      if (!fresh.has(id)) continue
      const hints = new Set()
      for (const name of /** @type {string[]} */ (assetsOf.get(id))) {
        const a = manifest[name]
        if (!a) continue
        if (a.method === 'native' && !hasSubject(a.prompt)) noSubject.push(name)
        for (const h of bakedHints(a.prompt)) hints.add(h)
      }
      if (hints.size) state.bakedHints[id] = [...hints]
    }
    const subjects = new Map(listed.subjects)
    const owed = [...new Set(noSubject)].filter((n) => !subjects.has(n))
    state.restyle = {
      notRestylable: rows,
      pathLines: lines,
      subjects: listed.subjects,
      noSubject: [...new Set(noSubject)],
      noSubjectUnlisted: owed,
      cutouts: listed.cutouts,
    }
    writeJson(join(state.work, 'not-restylable.json'), rows)
    writeFileSync(
      join(state.work, 'picture-subjects.tsv'),
      listed.subjects.map((r) => r.join('\t')).join('\n') + '\n',
    )
    // pictures of templates Dot lists as not restylable: candidates for library-exclude.json
    const exclude = {}
    for (const [id, why] of listed.notRestylable)
      for (const name of assetsOf.get(id) ?? []) exclude[name] = `${id}: ${why}`
    writeJson(join(state.work, 'library-exclude.pending.json'), exclude)
    // Dot's list joins the tracked marks; path lines and deco gaps stay in the report
    const marked = markPartlyRestylable(
      state,
      listed.notRestylable.map(([id, why]) => [id, `Dot: ${why}`]),
    )
    return `${marked} added to partly-restylable.json; ${Object.keys(rows).length} partly restylable (${listed.notRestylable.length} listed by Dot, ${Object.keys(lines).length} with path lines); ${listed.subjects.length} picture subjects from the report; ${owed.length} generated picture(s) without Subject: and not in the report; ${Object.keys(state.bakedHints).length} template(s) with baked-decoration hints in prompts; ${listed.cutouts.length} cut-out(s) left for Tom`
  },

  sizes(state) {
    // relaid templates keep their translations, whose texts may no longer fit the new
    // layout; Dot's translations of new templates are measured again here (Chromium)
    const translated = [...new Set((state.deliveredTranslations ?? []).map((r) => r.split('/')[1]))]
    const ids = [...new Set([...relaidIds(state), ...translated])].sort()
    if (!ids.length) return { skipped: 'no relaid or translated templates' }
    const langs = ['en', 'fr', 'es', 'ja', 'ko', 'zh', 'zh-TW']
    state.sizes = {}
    const overflow = []
    for (const lang of langs) {
      for (const id of ids) backupOnce(state, `packages/templates/translations/${lang}/${id}.json`)
      const r = tool(
        state,
        ['tools/translations.mjs', 'check', ...ids, '--lang', lang, '--fix-sizes'],
        { allowFail: true },
      )
      const m = r.out.match(
        /(\d+) template\(s\): (\d+) size\(s\) set, (\d+) text\(s\) still overflow/,
      )
      if (!m)
        stop(`translations.mjs check --lang ${lang} failed (exit ${r.code}):\n${tail(r.out, 20)}`)
      state.sizes[lang] = { templates: Number(m[1]), set: Number(m[2]), overflow: Number(m[3]) }
      for (const line of r.out.split('\n'))
        if (line.startsWith('⚠')) overflow.push(line.replace(/^⚠\s*/, '').trim())
    }
    state.sizesOverflow = overflow
    // Traditional Chinese is generated (tools/zh-tw.mjs, docs/spec/i18n.md)
    if (translated.length) tool(state, ['../../tools/zh-tw.mjs'])
    return langs
      .map(
        (l) =>
          `${l} ${state.sizes[l].templates}/${state.sizes[l].set} set/${state.sizes[l].overflow} over`,
      )
      .join(', ')
  },

  library(state) {
    // pictures of templates Dot lists as not restylable join the exclusion list (IMAGES.md
    // §12), a reason already there kept; then the records of every new picture
    const pending = join(state.work, 'library-exclude.pending.json')
    const listed = join(PKG, 'assets', 'library-exclude.json')
    // both are restored by --rollback
    backupOnce(state, 'packages/templates/assets/library-exclude.json')
    backupOnce(state, 'packages/templates/assets/library.json')
    let added = 0
    if (existsSync(pending)) {
      const current = existsSync(listed) ? readJson(listed) : {}
      for (const [name, why] of Object.entries(readJson(pending)))
        if (!(name in current)) {
          current[name] = why
          added++
        }
      if (added) writeFileSync(listed, serializeExclusions(current))
    }
    // new templates with a picture left out as a frame, texture or ornament are partly
    // restylable (the validator requires the mark)
    const marked = markPartlyRestylable(
      state,
      Object.entries(
        decorationPictureMarks(
          processedIds(state).map((id) => readJson(templatePath(id))),
          readJson(listed),
        ),
      ),
    )
    const out = tail(tool(state, ['scripts/build-library.mjs']).out, 3)
    return `${added} picture(s) added to library-exclude.json, ${marked} template(s) to partly-restylable.json; ${out}`
  },

  index(state) {
    return tail(tool(state, ['scripts/build-index.mjs']).out, 2)
  },

  check(state) {
    const r = tool(state, ['scripts/validate.mjs'], { allowFail: true })
    if (r.code !== 0) stop(`the validator fails on the whole catalogue:\n${tail(r.out, 40)}`)
    let tests = ''
    if (opts.tests) {
      const t = spawnSync('bunx', ['vitest', 'run', '--testTimeout', '120000'], {
        cwd: PKG,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      })
      writeFileSync(join(state.work, 'tests.log'), `${t.stdout}${t.stderr}`)
      if (t.status !== 0) stop(`template tests fail; see ${join(state.work, 'tests.log')}`)
      tests = `; ${
        tail(t.stdout, 4)
          .split('\n')
          .find((l) => /Tests/.test(l)) ?? 'tests pass'
      }`
    }
    return `${tail(r.out, 1)}${tests}`
  },

  async report(state) {
    const { TRANSLATED_LANGS } = await import('../scripts/translations-core.mjs')
    const ids = newIds(state)
    const templates = ids.map((id) => readJson(templatePath(id)))
    const base = (l) => String(l).split('-')[0]
    // Dot's translations (package B) need no job; prepare tr skips them as well
    const delivered = new Set(state.deliveredTranslations ?? [])
    const translations = {}
    for (const lang of TRANSLATED_LANGS)
      translations[lang] = ids.filter(
        (id) => base(state.langs?.[id] ?? 'und') !== lang && !delivered.has(`${lang}/${id}`),
      )
    const work = {
      styles: templates.filter((t) => !t.styles?.length && !t.looks?.length).map((t) => t.id),
      tags: ids,
      lang: ids.filter((id) => state.langs?.[id] === 'und'),
      decoUnsure: join(state.work, 'deco-unsure.jsonl'),
      rolesSample: rolesSample(templates),
      translations,
    }
    writeJson(join(state.work, 'model-work.json'), work)
    // the same lists as plain id files, as tools/delivery/jobs.mjs takes them
    const idFile = (name, list) =>
      writeFileSync(join(state.work, name), list.length ? list.join('\n') + '\n' : '')
    idFile('ids-styles.txt', work.styles)
    idFile('ids-und.txt', work.lang)
    idFile('ids-roles-sample.txt', work.rolesSample)
    const unsureCount = existsSync(work.decoUnsure)
      ? readFileSync(work.decoUnsure, 'utf8').split('\n').filter(Boolean).length
      : 0
    // relaid templates as imported: a later delivery that redoes one may overwrite it while
    // ours still equals this version (IMPORT.md, Relaid templates)
    if (relaidIds(state).length) {
      backupOnce(state, RELAYOUT_RECORD)
      const abs = join(REPO, RELAYOUT_RECORD)
      const record = existsSync(abs) ? readJson(abs) : {}
      for (const [id, r] of Object.entries(state.relaid))
        record[id] = {
          delivery: r.delivery,
          sha256: r.sha256,
          imported: sha256File(templatePath(id)),
        }
      const sorted = Object.fromEntries(
        Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
      )
      writeJson(abs, sorted, 2)
    }
    writeFileSync(
      join(state.work, 'REPORT.md'),
      reportMarkdown(state, work, unsureCount, templates),
    )
    return `REPORT.md and model-work.json in ${state.work}`
  },
}

function countDeco(t) {
  let n = 0
  const visit = (els) => {
    for (const el of els ?? []) {
      if (el.deco) n++
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of t.pages) visit(p.elements)
  return n
}

function reportMarkdown(state, work, unsureCount, templates) {
  const ids = newIds(state)
  const byCat = {}
  for (const t of templates) byCat[t.category] = (byCat[t.category] ?? 0) + 1
  const lines = []
  const L = (s = '') => lines.push(s)
  L(`# Import of Dot's deliveries ${state.deliveries.map((d) => d.label).join(', ')}`)
  L()
  L(
    `Base commit reported by Dot: ${[...new Set(state.deliveries.map((d) => d.baseCommit))].join(', ')}`,
  )
  L()
  L('## Steps')
  L()
  L('| step | status | time | result |')
  L('| --- | --- | ---: | --- |')
  for (const name of STEP_NAMES.filter((n) => n !== 'report')) {
    const s = state.steps[name]
    L(
      `| ${name} | ${s?.status ?? 'not run'} | ${s?.ms !== undefined ? `${(s.ms / 1000).toFixed(1)} s` : ''} | ${(s?.note ?? '').replace(/\n/g, ' ').replace(/\|/g, '/')} |`,
    )
  }
  L()
  L(`## Templates: ${ids.length}`)
  L()
  L(
    Object.entries(byCat)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', '),
  )
  L()
  if (state.collisions?.length) {
    L(`## Collisions (not imported): ${state.collisions.length}`)
    L()
    for (const c of state.collisions) L(`- ${c}`)
    L()
  }
  const relaid = Object.entries(state.relaid ?? {})
  const conflicts = state.relayoutConflicts ?? []
  if (relaid.length || conflicts.length) {
    L(`## Relaid templates: ${relaid.length}`)
    L()
    L(
      "Dot's new layout of the listed pages. `overwritten`: ours was the base or a version Dot delivered; `merged`: Dot's pages taken where ours still equalled the base; `same`: ours was Dot's already.",
    )
    L()
    L('| template | delivery | how | pages changed |')
    L('| --- | --- | --- | --- |')
    for (const [id, r] of relaid.sort(([a], [b]) => a.localeCompare(b)))
      L(`| ${id} | ${r.delivery} | ${r.how} | ${r.pagesChanged.join(', ')} |`)
    L()
    L(`Pages relaid: ${relaid.reduce((n, [, r]) => n + r.pagesChanged.length, 0)}`)
    L()
    if (conflicts.length) {
      L(`### Conflicts (not written): ${conflicts.length}`)
      L()
      L(
        'Ours changed what Dot relaid since the base; merge by hand (base: the base commit, theirs: the unpacked delivery, ours: the repository).',
      )
      L()
      for (const c of conflicts) L(`- ${c.id} (${c.delivery}): ${c.conflicts.join('; ')}`)
      L()
    }
    if (state.sizes) {
      L('### Translation sizes (`translations.mjs check --fix-sizes`, Chromium)')
      L()
      for (const [lang, r] of Object.entries(state.sizes))
        L(
          `- ${lang}: ${r.templates} template(s), ${r.set} size(s) set, ${r.overflow} text(s) still overflow`,
        )
      for (const line of state.sizesOverflow ?? []) L(`  - ${line}`)
      L()
    }
  }
  const cutouts = state.restyle?.cutouts ?? []
  if (cutouts.length) {
    L(`## Cut-outs for us to make: ${cutouts.length}`)
    L()
    L(
      "Dot's report section 需要 Tom 抠图: the template already places the picture where its cut-out goes (IMAGES.md §13). Cut it out (`tools/images/cutout.mjs <picture> --place <template>:<element>:<page number>`), then point the element at the cut-out.",
    )
    L()
    L('| template | page | element | picture | Dot wrote |')
    L('| --- | --- | --- | --- | --- |')
    for (const c of cutouts)
      L(
        `| ${c.template} | ${c.page ?? ''} | ${c.element ?? ''} | ${c.picture ?? ''} | ${c.line.replace(/\s*[|\t]\s*/g, ' / ')} |`,
      )
    L()
  }
  const replacing = state.deliveries.filter((d) => d.replaces?.length)
  if (replacing.length) {
    L('## Corrections: templates a later delivery of the batch replaces')
    L()
    L('Applied in delivery order; the last version is imported and matches the ledger.')
    L()
    for (const d of replacing)
      L(
        `- ${d.label}: ${d.replaces.length}: ${d.replaces.map((r) => basename(r, '.json')).join(', ')}`,
      )
    L()
  }
  const old = ids.filter((id) => state.authorFixed.includes(id) || !state.decoBefore[id])
  L('## Old and new standard')
  L()
  L(`- Author rewritten to the <model> <effort> format: ${state.authorFixed.length}`)
  L(
    `- Delivered without any deco kind (deco inferred here): ${ids.filter((id) => !state.decoBefore[id]).length}`,
  )
  L(`- Old standard by either sign: ${old.length}`)
  L(`- Unsure deco kinds for the review job: ${unsureCount} (deco-unsure.jsonl)`)
  L()
  const rows = state.restyle?.notRestylable ?? {}
  L(`## Partly restylable: ${Object.keys(rows).length}`)
  L()
  L(
    "Recorded in not-restylable.json (template → reasons); Dot's list also joins partly-restylable.json.",
  )
  L(
    'Pictures of the templates Dot listed are in library-exclude.pending.json for the picture library.',
  )
  L()
  for (const [id, why] of Object.entries(rows).sort()) L(`- ${id}: ${why.join('; ')}`)
  L()
  const hints = state.bakedHints ?? {}
  L(`## Prompts that mention a frame, border, ornament or texture: ${Object.keys(hints).length}`)
  L()
  L('A hint for review only (words in non-negated prompt sentences), not a verdict.')
  L()
  for (const [id, words] of Object.entries(hints).sort()) L(`- ${id}: ${words.join(', ')}`)
  L()
  const r = state.restyle ?? {}
  L('## Picture subjects')
  L()
  L(`- From the report's 配图主题 section: ${r.subjects?.length ?? 0} (picture-subjects.tsv)`)
  L(
    `- Generated pictures without a Subject: sentence: ${r.noSubject?.length ?? 0}, of which not in the report: ${r.noSubjectUnlisted?.length ?? 0}`,
  )
  for (const n of (r.noSubjectUnlisted ?? []).slice(0, 200)) L(`  - ${n}`)
  L()
  L('## Model work still to do (model-work.json)')
  L()
  L(`- styles and looks (neither field): ${work.styles.length}`)
  L(`- tags en, then zh and fr: ${work.tags.length}`)
  if (state.deliveredTranslations?.length)
    L(`- translations Dot delivered (no job): ${state.deliveredTranslations.length} file(s)`)
  L(`- language unknown (und): ${work.lang.length}`)
  L(`- deco unsure: ${unsureCount}`)
  L(`- roles render review sample: ${work.rolesSample.length}`)
  L(
    `- translations: ${Object.entries(work.translations)
      .map(([k, v]) => `${k} ${v.length}`)
      .join(', ')}`,
  )
  L(
    '- lexicon: run scripts/lexicon-concepts.mjs after the tags merge; new concepts need terms in every lexicon language',
  )
  L()
  return lines.join('\n') + '\n'
}

// ---------------------------------------------------------------- rollback and status

function rollback(state) {
  let removed = 0
  for (const rel of state.created ?? []) {
    const abs = join(REPO, rel)
    if (existsSync(abs)) {
      unlinkSync(abs)
      removed++
    }
  }
  for (const [rel, backup] of Object.entries(state.backups ?? {})) {
    const abs = join(REPO, rel)
    if (backup) copyFileSync(backup, abs)
    else if (existsSync(abs)) unlinkSync(abs)
  }
  console.log(
    `rollback: ${removed} imported file(s) removed, ${Object.keys(state.backups ?? {}).length} file(s) restored (maps, relaid templates, translations); rebuilding the index…`,
  )
  tool(state, ['scripts/build-index.mjs'])
  state.steps = {}
  state.created = []
  state.newIds = []
  state.relaid = {}
  state.backups = {}
  saveState(state.work, state)
  console.log('rollback done; relaid templates and their translations are as before the import')
}

function printStatus(state) {
  for (const [name, what] of STEPS) {
    const s = state.steps[name]
    const time = s?.ms !== undefined ? `${(s.ms / 1000).toFixed(1)} s` : ''
    console.log(
      `${(s?.status ?? '-').padEnd(8)} ${name.padEnd(11)} ${time.padStart(8)}  ${s?.note ?? what}`,
    )
  }
}

// ---------------------------------------------------------------- main

async function main() {
  let state
  if (opts.work && existsSync(join(resolve(opts.work), 'state.json'))) {
    state = loadState(resolve(opts.work))
    if (inputs.length) {
      const now = deliveryFiles(inputs)
        .map((d) => d.zip)
        .join()
      if (now !== state.deliveries.map((d) => d.zip).join())
        stop(
          `${opts.work} belongs to other deliveries (${state.deliveries.map((d) => d.zip).join(', ')})`,
        )
    }
  } else {
    if (opts.status || opts.rollback)
      stop('--status and --rollback need --work <dir> with a state.json')
    if (!inputs.length) stop('usage: import-delivery.mjs <zip|part|folder…> [--work <dir>]')
    const deliveries = deliveryFiles(inputs)
    const label = `d${deliveries[0].label}${deliveries.length > 1 ? `-${/** @type {typeof deliveries[number]} */ (deliveries.at(-1)).label}` : ''}`
    const work = resolve(opts.work ?? join(REPO, '..', 'dot-import', label))
    mkdirSync(work, { recursive: true })
    state = loadState(work) ?? {
      work,
      deliveries,
      steps: {},
      counts: {},
      backups: {},
      authorFixed: [],
      decoBefore: {},
      bakedHints: {},
    }
    state.work = work
  }
  if (opts.status) return printStatus(state)
  if (opts.rollback) return rollback(state)
  for (const k of ['redo', 'from', 'until'])
    if (opts[k] && !STEP_NAMES.includes(opts[k]))
      stop(`--${k} takes one of: ${STEP_NAMES.join(', ')}`)
  const fromIndex = opts.from ? STEP_NAMES.indexOf(opts.from) : Infinity
  const untilIndex = opts.until ? STEP_NAMES.indexOf(opts.until) : STEP_NAMES.length - 1
  console.log(`work folder: ${state.work}`)
  for (const [i, [name, what]] of STEPS.entries()) {
    if (i > untilIndex) break
    const prev = state.steps[name]
    const again = opts.redo === name || i >= fromIndex
    if (prev?.status === 'done' && !again) {
      console.log(`skip   ${name.padEnd(11)} (done) ${prev.note ?? ''}`)
      continue
    }
    process.stdout.write(`run    ${name.padEnd(11)} ${what}… `)
    const t = performance.now()
    try {
      const result = await steps[name](state)
      const skipped = typeof result === 'object' && result?.skipped
      state.steps[name] = {
        status: skipped ? 'skipped' : 'done',
        ms: ms(t),
        at: new Date().toISOString(),
        note: skipped ? result.skipped : result,
      }
      console.log(
        `${skipped ? 'SKIPPED' : 'ok'} (${(ms(t) / 1000).toFixed(1)} s)\n       ${state.steps[name].note}`,
      )
      saveState(state.work, state)
    } catch (err) {
      state.steps[name] = {
        status: 'failed',
        ms: ms(t),
        at: new Date().toISOString(),
        note: /** @type {Error} */ (err).message.split('\n')[0],
      }
      saveState(state.work, state)
      console.log('FAILED')
      console.error(`\n${name}: ${err instanceof Stop ? err.message : err.stack}`)
      console.error(
        `\nFix the cause, then rerun the same command (done steps are skipped). See IMPORT.md › ${name}.`,
      )
      process.exit(1)
    }
  }
  console.log(`\nreport: ${join(state.work, 'REPORT.md')}`)
}

main().catch((err) => {
  console.error(err instanceof Stop ? err.message : err.stack)
  process.exit(1)
})
