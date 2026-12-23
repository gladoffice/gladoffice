#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Imports one of Dot's template deliveries of packages T1 (new templates, `-t001` …) and T2
 * (redos of the `-oNNN` templates) into this checkout (packages/templates/IMPORT.md,
 * Package T). A delivered file is data: it is hashed, parsed and checked, never run.
 *
 *   node tools/dot-templates/import.mjs <delivery zip|.part001> [--out <dir>] [--dry-run]
 *        [--no-render] [--no-index]
 *
 * 1. verify: the zip against `<label>-SHA256.txt` beside it (when there), every file against
 *    SHA256SUMS and summary.json; unpacked into `<out>/<label>/unpacked`.
 * 2. gate: the package's rules, then the repository's validator (strict), audit and critic
 *    on each delivered template; a template that fails is refused, the others go on.
 * 3. slots: each picture slot gets the best library picture (`picture_search`'s ranking),
 *    never twice in a template; an AI-brief slot gets one as a stand-in, and its brief goes
 *    to `<out>/ai-picture-queue.jsonl` and the stand-in to tools/dot-templates/ai-stand-ins.json.
 * 4. T2: the old and the new version side by side (signals and contact sheets), the
 *    decision in `<out>/<label>/decisions.json`; a redo replaces the old file (same id,
 *    same `created`) only when it is equal or better, or a reviewer's override says so.
 * 5. write: the templates with `created`, their ids in translations/pending-meta.json,
 *    `store-schemes` for websites and apps, the validator on them, the image library's
 *    records and the catalogue index.
 * 6. report: `<out>/<label>/REPORT.md`, `report.json` and `sheets/`.
 *
 * `--dry-run` does 1-4 and the report and writes nothing into the checkout. `<out>` is
 * `../tmp/dot-templates` next to the checkout. Exit code 1 when the delivery or a template
 * was refused or the final validation failed.
 */
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  addPending,
  prunePendingMeta,
  readPendingMeta,
  writePendingMeta,
} from '../../packages/templates/scripts/pending-meta.mjs'
import { carryCreated } from '../../packages/templates/tools/lib/created.mjs'
import { requireEditable } from '../packs/snapshots.mjs'
import { writeComparison } from './compare.mjs'
import { decideRedo, decisionFile, signalsOf, subjectKept } from './lib/decide.mjs'
import { pictureFrames, readDelivery, readZip, sha256 } from './lib/delivery.mjs'
import {
  PKG,
  REPO,
  TEMPLATES,
  auditOne,
  blocking,
  critique,
  loadRepo,
  searchSlots,
  validateOne,
} from './lib/gates.mjs'
import { reportMarkdown } from './lib/report.mjs'
import { mergeQueue, slotQuery, wireSlots, withStandIns } from './lib/slots.mjs'

export const STAND_INS = join(REPO, 'tools', 'dot-templates', 'ai-stand-ins.json')
const SCHEME_CATEGORIES = new Set(['website', 'mobile-app'])
const readJson = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback)
const writeJson = (p, v) => {
  mkdirSync(dirname(p), { recursive: true })
  writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`)
}

/**
 * Runs the import; returns the report object. `options`: `out` (the work root), `dryRun`,
 * `render` (contact sheets), `index` (rebuild the catalogue index), `now`.
 */
export async function importDelivery(zipPath, options = {}) {
  const out = resolve(options.out ?? join(REPO, '..', 'tmp', 'dot-templates'))
  const now = options.now ?? new Date()
  const unpacked = await readZip(zipPath, out)
  let d
  let dir
  try {
    d = readDelivery(unpacked.files)
    dir = join(out, d.label || 'unlabelled')
    mkdirSync(dir, { recursive: true })
    rmSync(join(dir, 'unpacked'), { recursive: true, force: true })
    renameSync(unpacked.unpacked, join(dir, 'unpacked'))
  } finally {
    rmSync(unpacked.temp, { recursive: true, force: true })
  }
  const label = d.label || 'unlabelled'
  const problems = [...unpacked.problems, ...d.problems]
  const r = {
    label,
    series: d.series,
    zip: resolve(zipPath),
    dryRun: !!options.dryRun,
    problems,
    rows: [],
    fills: [],
    sheets: [],
    steps: [],
    removedTranslations: [],
    final: [],
    dotReport: d.report,
  }
  const finish = () => {
    writeJson(join(dir, 'report.json'), r)
    writeFileSync(join(dir, 'REPORT.md'), reportMarkdown(r))
    return r
  }
  if (problems.length) return finish()
  r.steps.push('verified')

  // ── gate: the package's rules and the repository's validator, audit and critic
  const repo = loadRepo()
  const ledgerPath = join(out, 'imported.json')
  const ledger = readJson(ledgerPath, {})
  const ours = (id) => {
    const p = join(TEMPLATES, `${id}.json`)
    return existsSync(p) && ledger[id]?.sha === sha256(readFileSync(p))
  }
  const extra = {
    manifest: d.additions,
    files: new Map(
      Object.keys(d.additions).map((n) => [
        n,
        {
          bytes: unpacked.files[`files/assets/img/${n}`]?.size ?? 0,
          path: join(dir, 'unpacked', 'files', 'assets', 'img', n),
        },
      ]),
    ),
  }
  const delivered = d.templates.map((x) => ({
    ...x,
    path: join(dir, 'unpacked', 'files', 'templates', `${x.id}.json`),
  }))
  const criticIn = critique(delivered.map((x) => ({ key: x.id, path: x.path })))
  for (const x of delivered) {
    const refused = [...x.own]
    const exists = existsSync(join(TEMPLATES, `${x.id}.json`))
    if (d.redo && !exists) refused.push('a redo of a template the catalogue does not have')
    if (!d.redo && exists && !ours(x.id))
      refused.push('the id is taken by a catalogue template this import did not write')
    refused.push(...validateOne(x.template, repo.catalog, extra).map((m) => `validate: ${m}`))
    const others = delivered.filter((y) => y.id !== x.id).map((y) => y.template)
    refused.push(
      ...auditOne(x.template, repo, { others, replacing: x.id }).map((m) => `audit: ${m}`),
    )
    const crit = blocking(criticIn[x.id], x.check?.critic?.accepted ?? [])
    refused.push(...crit.blocking.map((m) => `critic: ${m}`))
    r.rows.push({ id: x.id, refused, accepted: crit.accepted, written: false })
  }
  r.steps.push('gated')

  // ── slots: library pictures, stand-ins and the AI-picture queue
  const passing = delivered.filter((x) => !r.rows.find((y) => y.id === x.id).refused.length)
  const queries = passing.flatMap((x) => x.slots.map((s) => slotQuery(`${x.id}/${s.asset}`, s)))
  const hits = searchSlots(queries)
  const manifest = repo.catalog.ASSETS.manifest
  const size = (name) =>
    manifest[name] ? { width: manifest[name].width, height: manifest[name].height } : undefined
  const inBatch = new Set()
  const wired = new Map()
  const queue = []
  for (const x of passing) {
    const w = wireSlots(x, hits, { size, inBatch, batch: label, now })
    wired.set(x.id, w.template)
    r.fills.push(...w.fills)
    queue.push(...w.queue)
    writeJson(join(dir, 'new', `${x.id}.json`), w.template)
    const row = r.rows.find((y) => y.id === x.id)
    row.refused.push(
      ...validateOne(w.template, repo.catalog).map((m) => `validate after the picture fill: ${m}`),
    )
  }
  writeFileSync(join(dir, 'ai-picture-queue.jsonl'), mergeQueue('', queue))
  r.steps.push('slots filled')

  // ── T2: old against new
  const decisionsPath = join(dir, 'decisions.json')
  const previous = readJson(decisionsPath, null)
  const wiredCritic = critique(
    [...wired.keys()].map((id) => ({ key: id, path: join(dir, 'new', `${id}.json`) })),
  )
  if (d.redo) {
    mkdirSync(join(dir, 'old'), { recursive: true })
    const olds = new Map()
    for (const id of wired.keys()) {
      // the catalogue's version, unless it is a redo an earlier run of this batch wrote
      const saved = join(dir, 'old', `${id}.json`)
      if (!(ours(id) && existsSync(saved))) copyFileSync(join(TEMPLATES, `${id}.json`), saved)
      olds.set(id, readJson(saved))
    }
    const oldCritic = critique(
      [...olds.keys()].map((id) => ({ key: id, path: join(dir, 'old', `${id}.json`) })),
    )
    for (const [id, w] of wired) {
      const row = r.rows.find((y) => y.id === id)
      const old = olds.get(id)
      const oldS = signalsOf({
        valid: validateOne(old, repo.catalog),
        audit: auditOne(old, repo, { others: [], replacing: id }),
        blocking: blocking(oldCritic[id]).blocking,
        issues: oldCritic[id],
        frames: pictureFrames(old).length,
      })
      const newS = signalsOf({
        valid: [],
        audit: auditOne(w, repo, {
          others: [...wired.values()].filter((t) => t.id !== id),
          replacing: id,
        }),
        blocking: blocking(
          wiredCritic[id],
          delivered.find((x) => x.id === id).check?.critic?.accepted ?? [],
        ).blocking,
        issues: wiredCritic[id],
        frames: pictureFrames(w).length,
        fills: r.fills.filter((f) => f.template === id),
        subject: subjectKept(old, w),
      })
      Object.assign(row, {
        old: oldS,
        new: newS,
        decision: decideRedo(oldS, newS, {
          gate: row.refused,
          override: previous?.templates?.[id]?.override,
        }),
      })
    }
  }

  // ── contact sheets
  if (options.render !== false && wired.size) {
    const rows = [...wired].map(([id, w]) => {
      const row = r.rows.find((y) => y.id === id)
      const fills = r.fills.filter((f) => f.template === id)
      return {
        id,
        label: `${row.decision ? `decision ${row.decision.decision} (auto ${row.decision.auto}) · ` : ''}${fills.length} slot(s), ${fills.filter((f) => f.weak).length} weak, ${fills.filter((f) => f.standIn).length} stand-in(s)`,
        columns: [
          ...(d.redo ? [{ title: 'old', template: readJson(join(dir, 'old', `${id}.json`)) }] : []),
          { title: 'new', template: w },
        ],
      }
    })
    const cells = await writeComparison(dir, rows)
    for (const c of cells) {
      r.sheets.push({ id: c.id, sheet: c.sheet, cell: c.cell, rendered: c.rendered })
      const row = r.rows.find((y) => y.id === c.id)
      row.sheet = `${c.sheet} #${c.cell}`
    }
    r.steps.push('sheets rendered')
  }
  if (d.redo)
    writeJson(
      decisionsPath,
      decisionFile(
        previous,
        label,
        r.rows
          .filter((x) => x.decision)
          .map((x) => ({ id: x.id, ...x.decision, old: x.old, new: x.new, sheet: x.sheet })),
        now,
      ),
    )

  // ── write into the catalogue
  if (!options.dryRun)
    apply(r, {
      d,
      dir,
      wired,
      queue,
      ledger,
      ledgerPath,
      out,
      now,
      ours,
      index: options.index !== false,
    })
  return finish()
}

/** Writes the accepted templates and their side files into the checkout (step 5). */
function apply(r, { d, dir, wired, queue, ledger, ledgerPath, out, now, ours, index }) {
  requireEditable(TEMPLATES)
  const write = []
  const restore = []
  for (const row of r.rows) {
    if (row.refused.length || !wired.has(row.id)) continue
    if (d.redo && row.decision?.decision !== 'new') {
      // a redo decided "old" that an earlier run had written: the old file comes back
      if (ours(row.id)) restore.push(row.id)
      continue
    }
    write.push(row.id)
  }
  for (const id of restore) {
    copyFileSync(join(dir, 'old', `${id}.json`), join(TEMPLATES, `${id}.json`))
    for (const b of ledger[id]?.translations ?? []) copyFileSync(b.backup, join(PKG, b.path))
    delete ledger[id]
  }
  for (const id of write) {
    const target = join(TEMPLATES, `${id}.json`)
    const previous = existsSync(target) ? readFileSync(target, 'utf8') : null
    const before = ledger[id]
    const text = carryCreated(`${JSON.stringify(wired.get(id), null, 2)}\n`, previous, now)
    const translations = before?.translations ?? []
    if (d.redo && !before) {
      // the old version's translations no longer fit the new texts: kept in the work folder, removed here
      for (const lang of readdirSync(join(PKG, 'translations'))) {
        const rel = join('translations', lang, `${id}.json`)
        if (!existsSync(join(PKG, rel))) continue
        const backup = join(dir, 'backup', lang, `${id}.json`)
        mkdirSync(dirname(backup), { recursive: true })
        copyFileSync(join(PKG, rel), backup)
        rmSync(join(PKG, rel))
        translations.push({ path: rel, backup })
      }
    }
    r.removedTranslations.push(...translations.map((t) => `packages/templates/${t.path}`))
    writeFileSync(target, text)
    ledger[id] = { sha: sha256(Buffer.from(text)), label: r.label, translations }
    r.rows.find((x) => x.id === id).written = true
  }
  writeJson(ledgerPath, ledger)
  if (write.length) writePendingMeta(addPending(readPendingMeta(), write))
  if (restore.length) prunePendingMeta(restore)
  // the stand-ins of the written templates (tracked) and their briefs in the shared queue
  const kept = queue.filter((q) => write.includes(q.template))
  const queuePath = join(out, 'ai-picture-queue.jsonl')
  writeFileSync(
    queuePath,
    mergeQueue(existsSync(queuePath) ? readFileSync(queuePath, 'utf8') : '', kept),
  )
  const standIns = withStandIns(readJson(STAND_INS, {}), kept, [...write, ...restore])
  writeJson(STAND_INS, standIns)
  r.steps.push(
    `${write.length} written, ${restore.length} restored, ${kept.length} brief(s) queued`,
  )
  const schemes = write.filter((id) => SCHEME_CATEGORIES.has(wired.get(id).category))
  if (schemes.length) {
    const res = spawnSync('bun', ['tools/store-schemes.ts', ...schemes], {
      cwd: PKG,
      encoding: 'utf8',
    })
    r.final.push(
      `$ bun tools/store-schemes.ts (${schemes.length})`,
      ...`${res.stdout}${res.stderr}`.trim().split('\n').slice(-6),
    )
    // it rewrote the files: `ours` knows a template by the hash of what is in the catalogue
    for (const id of schemes) ledger[id].sha = sha256(readFileSync(join(TEMPLATES, `${id}.json`)))
    writeJson(ledgerPath, ledger)
    if (res.status !== 0) r.problems.push(`store-schemes failed (exit ${res.status})`)
    else r.steps.push(`schemes stored for ${schemes.length}`)
  }
  if (write.length || restore.length) {
    const res = spawnSync('node', ['scripts/validate.mjs', '--strict', ...write, ...restore], {
      cwd: PKG,
      encoding: 'utf8',
    })
    r.final.push(
      `$ node scripts/validate.mjs --strict (${write.length + restore.length})`,
      ...`${res.stdout}${res.stderr}`.trim().split('\n').slice(-20),
    )
    if (res.status !== 0) r.problems.push('the final validation failed (see Final validation)')
    else r.steps.push('validated')
    // the image library's records (which templates use a picture, their styles), then the catalogue
    if (index)
      for (const script of ['scripts/build-library.mjs', 'scripts/build-index.mjs']) {
        const ix = spawnSync('node', [script], { cwd: PKG, encoding: 'utf8' })
        if (ix.status === 0) r.steps.push(`${script} done`)
        else {
          r.problems.push(
            `${script} failed: ${`${ix.stdout}${ix.stderr}`.trim().split('\n').slice(-5).join(' / ')}`,
          )
          break
        }
      }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const opt = (k) => {
    const i = args.indexOf(k)
    return i >= 0 ? args.splice(i, 2)[1] : undefined
  }
  const flag = (k) => {
    const i = args.indexOf(k)
    return i >= 0 && !!args.splice(i, 1)
  }
  const outDir = opt('--out')
  const dryRun = flag('--dry-run')
  const render = !flag('--no-render')
  const index = !flag('--no-index')
  if (args.length !== 1 || args[0].startsWith('--')) {
    console.error(
      'usage: node tools/dot-templates/import.mjs <delivery zip|.part001> [--out <dir>] [--dry-run] [--no-render] [--no-index]',
    )
    process.exit(2)
  }
  const r = await importDelivery(args[0], { out: outDir, dryRun, render, index })
  const dir = join(resolve(outDir ?? join(REPO, '..', 'tmp', 'dot-templates')), r.label)
  console.log(
    `${r.label}: ${r.rows.length} template(s), ${r.rows.filter((x) => x.written).length} written, ${r.rows.filter((x) => x.refused.length).length} refused; ${r.fills.length} slot(s)`,
  )
  for (const p of r.problems) console.log(`✗ ${p}`)
  for (const x of r.rows.filter((y) => y.refused.length))
    console.log(`✗ ${x.id}: ${x.refused.length} problem(s)`)
  console.log(`report: ${join(dir, 'REPORT.md')}`)
  process.exit(r.problems.length || r.rows.some((x) => x.refused.length) ? 1 : 0)
}
