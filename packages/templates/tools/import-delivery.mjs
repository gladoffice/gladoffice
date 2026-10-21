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
 * Inputs are delivery zips (gladoffice-templates-delta-NNN-*.zip), their .partNNN files
 * with the merge note (see MERGE_NOTE in import-delivery-core.mjs), or folders holding them; several deliveries are
 * imported together, in delivery order. The work folder (default
 * ../dot-import/d<first>-<last> next to the repository) holds the unpacked deliveries,
 * state.json, new-ids.txt, model-work.json and REPORT.md.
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
import { addMarks, decorationPictureMarks, serializeMarks } from '../scripts/partly-restylable.mjs'
import { guardedEdit, setMember } from './delivery/jobs-core.mjs'
import { fileURLToPath } from 'node:url'
import {
  DELIVER_JSON,
  bakedHints,
  combineFragments,
  decoGaps,
  finalVersions,
  groupDeliveryFiles,
  hasSubject,
  mergeFragment,
  normalizeAuthor,
  completedPalette,
  parseMergeNote,
  parseReportSections,
  pathLines,
  planCopy,
  rewriteAuthor,
  rolesSample,
  templateAssets,
  uniqueElementIds,
  verifyEntries,
  verifyKeys,
} from './import-delivery-core.mjs'

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = resolve(PKG, '..', '..')
const TEMPLATES = join(PKG, 'templates')
const MANIFEST = join(PKG, 'assets', 'manifest.json')
const MARKS = 'packages/templates/partly-restylable.json'

/**
 * Adds `entries` (`[id, reason]`) to the partly restylable marks (template-semantics.md,
 * Visual styles), a reason already there kept; the file is backed up once so that
 * --rollback restores it. Returns how many were added.
 */
function markPartlyRestylable(state, entries) {
  const abs = join(REPO, MARKS)
  const backup = join(state.work, 'backup', MARKS.split('/').join('__'))
  if (!(MARKS in state.backups)) {
    mkdirSync(dirname(backup), { recursive: true })
    if (existsSync(abs)) copyFileSync(abs, backup)
    state.backups[MARKS] = existsSync(abs) ? backup : null
  }
  const { marks, added } = addMarks(existsSync(abs) ? readJson(abs) : {}, entries)
  if (added) writeFileSync(abs, serializeMarks(marks))
  return added
}

const STEPS = [
  ['unpack', 'join parts, check the merge notes, unzip each delivery'],
  ['verify', 'every file against summary.json (and Dot’s ledger) by SHA-256'],
  ['copy', 'new templates, pictures, sources and manifest/remakes entries; no overwrite'],
  ['author', 'old author spellings to <model> <effort>'],
  ['looks', 'looks out of styles, old ids to their ids (stylepick template-id-map)'],
  ['ids', 'element ids unique within each page (later repeats renamed <id>-2 …)'],
  ['palette', 'colours of fills, strokes and text added to the palette'],
  ['validate', 'the validator on the new templates'],
  ['roles', 'infer-roles --write on the new templates'],
  ['deco', 'infer-deco --write, unsure kinds to deco-unsure.jsonl'],
  ['revalidate', 'the validator on the annotated templates'],
  ['lang', 'language detection; und listed for a model'],
  ['restyle', 'old-standard checks: path lines, deco gaps, subjects, report lists'],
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
/** A hard failure: the step is marked failed and the run stops with this message. */
const stop = (message) => {
  throw new Stop(message)
}

const sha256File = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const writeJson = (path, value, indent = 1) =>
  writeFileSync(path, JSON.stringify(value, null, indent) + '\n')
const ms = (t) => Math.round(performance.now() - t)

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
    seq: g.seq,
    zip: g.zip,
    whole: g.whole ? byName.get(g.zip) : null,
    parts: g.parts.map((n) => byName.get(n)),
    note: g.note ? byName.get(g.note) : null,
  }))
}

function loadState(work) {
  const path = join(work, 'state.json')
  return existsSync(path) ? readJson(path) : null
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
const templatePath = (id) => join(TEMPLATES, `${id}.json`)
const templateFiles = (state) => newIds(state).map((id) => `templates/${id}.json`)

// ---------------------------------------------------------------- steps

const steps = {
  async unpack(state) {
    const out = []
    for (const d of state.deliveries) {
      const dir = join(state.work, 'unpacked', String(d.seq).padStart(3, '0'))
      let zip = d.whole
      if (!zip) {
        if (!d.note) stop(`delivery ${d.seq}: parts without their merge note (${d.zip})`)
        const note = parseMergeNote(readFileSync(d.note, 'utf8'))
        if (note.parts.length !== d.parts.length)
          stop(
            `delivery ${d.seq}: the merge note lists ${note.parts.length} parts, ${d.parts.length} are here`,
          )
        for (const [i, part] of d.parts.entries()) {
          const want = note.parts[i]
          if (basename(part) !== want.name)
            stop(
              `delivery ${d.seq}: part ${i + 1} is ${basename(part)}, the note says ${want.name}`,
            )
          if (statSync(part).size !== want.size || sha256File(part) !== want.sha256)
            stop(
              `delivery ${d.seq}: ${want.name} differs from its merge note (size or SHA-256); download it again`,
            )
        }
        zip = join(state.work, 'joined', d.zip)
        mkdirSync(dirname(zip), { recursive: true })
        const outStream = createWriteStream(zip)
        for (const part of d.parts)
          await new Promise((done, fail) => {
            const rs = createReadStream(part)
            rs.on('error', fail).on('end', done)
            rs.pipe(outStream, { end: false })
          })
        outStream.end()
        await new Promise((r) => outStream.on('close', r))
        if (statSync(zip).size !== note.size || sha256File(zip) !== note.sha256)
          stop(`delivery ${d.seq}: the joined zip differs from its merge note`)
      } else if (d.note) {
        const note = parseMergeNote(readFileSync(d.note, 'utf8'))
        if (note.sha256 && sha256File(zip) !== note.sha256)
          stop(`delivery ${d.seq}: ${d.zip} differs from the SHA-256 in its merge note`)
      }
      const test = spawnSync('unzip', ['-tqq', zip], { encoding: 'utf8' })
      if (test.status !== 0)
        stop(
          `delivery ${d.seq}: ${basename(zip)} is damaged:\n${tail(test.stdout + test.stderr, 10)}`,
        )
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      execFileSync('unzip', ['-qq', '-o', zip, '-d', dir])
      out.push(`${d.seq}: ${basename(zip)}`)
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
    const entriesOf = state.deliveries.map((d) => {
      const entries = {}
      const root = join(d.dir, 'files')
      const visit = (dir) => {
        for (const name of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
          const abs = join(dir, name.name)
          if (name.isDirectory()) visit(abs)
          else entries[relative(root, abs).split('\\').join('/')] = sha256File(abs)
        }
      }
      visit(root)
      return { seq: d.seq, entries }
    })
    const { replaced, later } = finalVersions(entriesOf)
    let files = 0
    for (const [i, d] of state.deliveries.entries()) {
      const summary = readJson(join(d.dir, 'summary.json'))
      if (summary.delivery !== undefined && Number(summary.delivery) !== d.seq)
        stop(`delivery ${d.seq}: summary.json says delivery ${summary.delivery}`)
      const { entries } = entriesOf[i]
      const problems = verifyEntries(entries, summary, ledger, later[d.seq])
      const ids = existsSync(join(d.dir, 'notes', 'template-ids.txt'))
        ? readFileSync(join(d.dir, 'notes', 'template-ids.txt'), 'utf8')
            .split('\n')
            .filter(Boolean)
        : null
      if (ids && ids.sort().join() !== [...(summary.templates ?? [])].sort().join())
        problems.push('notes/template-ids.txt and summary.json list different templates')
      if (problems.length)
        stop(
          `delivery ${d.seq}: ${problems.length} problem(s):\n  ${problems.slice(0, 30).join('\n  ')}`,
        )
      d.entries = entries
      d.replaces = (replaced[d.seq] ?? []).filter((r) =>
        r.startsWith('packages/templates/templates/'),
      )
      d.baseCommit = summary.baseCommit
      files += Object.keys(entries).length
    }
    let keys = 0
    if (state.ledgerKeys) {
      const combined = combineFragments(
        state.deliveries.map((d) => readJson(join(d.dir, 'json-additions.json'))),
      )
      const problems = verifyKeys(combined, state.ledgerKeys)
      if (problems.length)
        stop(
          `json-additions: ${problems.length} problem(s):\n  ${problems.slice(0, 30).join('\n  ')}`,
        )
      keys = Object.values(combined).reduce((n, f) => n + Object.keys(f.entries).length, 0)
    }
    const nReplaced = state.deliveries.reduce((n, d) => n + d.replaces.length, 0)
    return `${files} files match their SHA-256${ledger ? ' and Dot’s ledger' : ''}${keys ? `; ${keys} manifest/remakes keys match the ledger` : ''}; ${nReplaced} template(s) replaced by a later delivery of the batch`
  },

  copy(state) {
    // later deliveries replace what earlier ones of the batch delivered (Dot's corrections)
    const incoming = {}
    const from = {}
    for (const d of state.deliveries)
      for (const [rel, sha] of Object.entries(d.entries)) {
        incoming[rel] = sha
        from[rel] = join(d.dir, 'files', rel)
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
    const docs = new Map()
    for (const [rel, fragment] of Object.entries(combined)) {
      if (
        !DELIVER_JSON.some((p) => rel === p || (p.endsWith('/') && rel.startsWith(p))) ||
        rel.includes('..')
      )
        stop(`json-additions.json writes ${rel}, which a delivery may not change`)
      const abs = join(REPO, rel)
      if (!docs.has(rel)) docs.set(rel, existsSync(abs) ? readJson(abs) : {})
      const r = mergeFragment(docs.get(rel), fragment)
      jsonCollisions.push(...r.collisions.map((k) => `${rel}#${k}`))
      state.counts[rel] = r.added.length
    }
    state.collisions = [...plan.collision, ...jsonCollisions]
    if (state.collisions.length && !opts.skipCollisions)
      stop(
        `${state.collisions.length} collision(s): files or keys already in the repository with other contents. Nothing was copied.\n  ${state.collisions.slice(0, 30).join('\n  ')}\nRerun with --skip-collisions to import the rest and list these in the report.`,
      )
    const skipped = new Set(plan.collision)
    state.created = state.created ?? []
    // templates whose own file collides keep none of their pictures out either: pictures are
    // shared names, so a colliding template is simply not imported
    const backups = join(state.work, 'backup')
    mkdirSync(backups, { recursive: true })
    for (const rel of docs.keys()) {
      const abs = join(REPO, rel)
      const backup = join(backups, rel.split('/').join('__'))
      if (existsSync(abs) && !existsSync(backup)) copyFileSync(abs, backup)
      state.backups[rel] = existsSync(abs) ? backup : null
    }
    for (const rel of plan.new) {
      if (skipped.has(rel)) continue
      const abs = join(REPO, rel)
      mkdirSync(dirname(abs), { recursive: true })
      copyFileSync(from[rel], abs)
      if (!state.created.includes(rel)) state.created.push(rel)
    }
    for (const [rel, doc] of docs) {
      // the manifest and remakes keep two-space JSON with a final newline
      writeJson(join(REPO, rel), doc, 2)
    }
    // templates this import wrote (a rerun finds its own earlier copies identical); an
    // identical template that was already in the repository is not new
    const ours = new Set(state.created)
    const ids = [...plan.new, ...plan.same.filter((r) => ours.has(r))]
      .filter((r) => r.startsWith('packages/templates/templates/') && r.endsWith('.json'))
      .filter((r) => !skipped.has(r))
      .map((r) => basename(r, '.json'))
      .sort()
    state.newIds = ids
    writeFileSync(join(state.work, 'new-ids.txt'), ids.join('\n') + '\n')
    const pics = plan.new.filter((r) => r.includes('/assets/img/')).length
    const srcs = plan.new.filter((r) => r.includes('/assets/src/')).length
    return `${ids.length} templates, ${pics} pictures, ${srcs} sources new; ${plan.same.length} identical files skipped; ${state.collisions.length} collision(s); manifest entries +${state.counts['packages/templates/assets/manifest.json'] ?? 0}`
  },

  async author(state) {
    const { authorProblem } = await import('../scripts/validate-core.mjs')
    const changed = {}
    const bad = []
    for (const id of newIds(state)) {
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
    for (const id of newIds(state)) {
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
    for (const id of newIds(state)) {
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
    for (const id of newIds(state)) {
      const path = templatePath(id)
      const text = readFileSync(path, 'utf8')
      const palette = completedPalette(JSON.parse(text))
      if (!palette) continue
      writeFileSync(
        path,
        guardedEdit(
          text,
          (s) => setMember(s, [], 'palette', palette),
          (x) => ({ ...x, palette }),
        ),
      )
      fixed++
    }
    return `${fixed} palette(s) completed`
  },

  validate(state) {
    if (!newIds(state).length) return 'no new templates'
    const r = tool(state, ['scripts/validate.mjs', ...templateFiles(state)], { allowFail: true })
    // a page without roles is filled by the next step; anything else stops the import
    const errors = r.out.split('\n').filter((l) => l.startsWith('  - '))
    const others = errors.filter(
      (l) => !/no element has a text or media role|needs role "section"/.test(l),
    )
    if (r.code !== 0 && (others.length || !errors.length))
      stop(
        `the validator rejects ${others.length} thing(s) in the new templates:\n${others.slice(0, 40).join('\n') || tail(r.out, 40)}`,
      )
    return r.code === 0 ? tail(r.out, 1) : 'only missing roles; the roles step adds them'
  },

  roles(state) {
    if (!newIds(state).length) return 'no new templates'
    return (
      tail(tool(state, ['tools/infer-roles.mjs', ...newIds(state), '--write']).out, 1) || 'done'
    )
  },

  deco(state) {
    if (!newIds(state).length) return 'no new templates'
    // kinds Dot set are kept; sure kinds are written; unsure ones go to the review job
    for (const id of newIds(state)) {
      const t = readJson(templatePath(id))
      state.decoBefore[id] = countDeco(t)
    }
    const unsure = join(state.work, 'deco-unsure.jsonl')
    const r = tool(state, ['tools/infer-deco.mjs', ...newIds(state), '--write', '--unsure', unsure])
    return r.out.trim().split('\n').slice(-2).join('; ')
  },

  revalidate(state) {
    if (!newIds(state).length) return 'no new templates'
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
    return `${Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}; ${und.length} und (a model names their language)`
  },

  restyle(state) {
    const manifest = readJson(MANIFEST).assets
    const ids = new Set(newIds(state))
    const reportText = state.deliveries
      .flatMap((d) =>
        (existsSync(join(d.dir, 'notes')) ? readdirSync(join(d.dir, 'notes')) : [])
          .filter((f) => f.startsWith('交付报告') && f.endsWith('.txt'))
          .map((f) => readFileSync(join(d.dir, 'notes', f), 'utf8')),
      )
      .join('\n')
    const assetsOf = new Map(
      newIds(state).map((id) => [id, templateAssets(readJson(templatePath(id)))]),
    )
    const allAssets = new Set([...assetsOf.values()].flat())
    const listed = parseReportSections(reportText, { ids, assets: allAssets })
    const rows = {}
    const add = (id, why) => (rows[id] ??= []).push(why)
    for (const [id, why] of listed.notRestylable) add(id, `Dot: ${why}`)
    const noSubject = []
    const lines = {}
    for (const id of newIds(state)) {
      const t = readJson(templatePath(id))
      const p = pathLines(t)
      if (p.length) {
        lines[id] = p
        add(id, `${p.length} hand-drawn line(s) drawn as paths (no native strokeKind)`)
      }
      const gaps = decoGaps(t)
      if (gaps.length)
        add(id, `${gaps.length} decoration element(s) without a deco kind after inference`)
      const hints = new Set()
      for (const name of assetsOf.get(id)) {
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
    return `${marked} added to partly-restylable.json; ${Object.keys(rows).length} partly restylable (${listed.notRestylable.length} listed by Dot, ${Object.keys(lines).length} with path lines); ${listed.subjects.length} picture subjects from the report; ${owed.length} generated picture(s) without Subject: and not in the report; ${Object.keys(state.bakedHints).length} template(s) with baked-decoration hints in prompts`
  },

  library(state) {
    // pictures of templates Dot lists as not restylable join the exclusion list (IMAGES.md
    // §12), a reason already there kept; then the records of every new picture
    const pending = join(state.work, 'library-exclude.pending.json')
    const listed = join(PKG, 'assets', 'library-exclude.json')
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
          newIds(state).map((id) => readJson(templatePath(id))),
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
    const translations = {}
    for (const lang of TRANSLATED_LANGS)
      translations[lang] = ids.filter((id) => base(state.langs?.[id] ?? 'und') !== lang)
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
  L(`# Import of Dot's deliveries ${state.deliveries.map((d) => d.seq).join(', ')}`)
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
  const replacing = state.deliveries.filter((d) => d.replaces?.length)
  if (replacing.length) {
    L('## Corrections: templates a later delivery of the batch replaces')
    L()
    L('Applied in delivery order; the last version is imported and matches the ledger.')
    L()
    for (const d of replacing)
      L(
        `- ${d.seq}: ${d.replaces.length}: ${d.replaces.map((r) => basename(r, '.json')).join(', ')}`,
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
    `rollback: ${removed} imported file(s) removed, ${Object.keys(state.backups ?? {}).length} JSON map(s) restored; rebuilding the index…`,
  )
  tool(state, ['scripts/build-index.mjs'])
  state.steps = {}
  state.created = []
  state.newIds = []
  saveState(state.work, state)
  console.log('rollback done; translations, roles and kinds lived only in the removed templates')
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
    const label = `d${String(deliveries[0].seq).padStart(3, '0')}${deliveries.length > 1 ? `-${String(deliveries.at(-1).seq).padStart(3, '0')}` : ''}`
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
        note: err.message.split('\n')[0],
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
