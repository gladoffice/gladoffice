// SPDX-License-Identifier: Apache-2.0
/**
 * The summary of a Sheets fidelity run (tools/sheets-fidelity/README.md): the results of
 * `results.jsonl` grouped by the manifest's feature flags, writing application and source,
 * the engine's gaps ranked by the files they hit, the number formats that show differently
 * from LibreOffice, the load errors and the worst files.
 *
 *   node tools/sheets-fidelity/report.mjs <run folder or name> [--worst 30]
 *
 * writes summary.json and summary.md into the run folder.
 */
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { failureClass, tally } from '../corpus/corpus.mjs'
import { runFolder } from '../docs-fidelity/paths.mjs'
import { readResults } from '../docs-fidelity/report.mjs'
import { quantile, round } from '../docs-fidelity/score.mjs'
import { univerFunctionNames } from './univer.mjs'

const sum = (values) => values.reduce((total, v) => total + (v ?? 0), 0)
const share = (part, whole) => (whole ? round(part / whole, 4) : null)
const present = (values) => values.filter((v) => typeof v === 'number')
const mean = (values) => (values.length ? sum(values) / values.length : null)

const shownRight = (f) => f.ok + (f.kept ?? 0) + (f.fallback ?? 0)

/** Statistics of one group of results. */
export function groupStats(results) {
  const withFormulas = results.filter((r) => r.formulas?.compared > 0)
  const withText = results.filter((r) => r.text?.cells > 0)
  const compared = sum(withFormulas.map((r) => r.formulas.compared))
  const cells = sum(withText.map((r) => r.text.cells))
  const exact = sum(withText.map((r) => r.text.exact))
  const cosmetic = sum(withText.map((r) => r.text.space + r.text.punct + (r.text.precision ?? 0)))
  const loOwn = sum(withText.map((r) => (r.text.epoch ?? 0) + (r.text.loError ?? 0)))
  const ms = present(results.map((r) => r.ms?.total))
  return {
    files: results.length,
    loadFailed: results.filter((r) => r.load && !r.load.ok).length,
    engineRefused: results.filter((r) => r.errors?.some((e) => e.stage === 'recalc')).length,
    formulaFiles: withFormulas.length,
    formulaCells: compared,
    // what the grid shows right: the engine's own values, and the file's where it keeps or falls back to them
    formulaOkShare: share(
      sum(withFormulas.map((r) => shownRight(r.formulas))),
      sum(withFormulas.map((r) => shownRight(r.formulas) + r.formulas.root)),
    ),
    // what the engine computes right itself
    formulaEngineOkShare: share(
      sum(withFormulas.map((r) => r.formulas.ok)),
      sum(withFormulas.map((r) => shownRight(r.formulas) + r.formulas.root)),
    ),
    formulaKept: sum(withFormulas.map((r) => r.formulas.kept)),
    formulaFallback: sum(withFormulas.map((r) => r.formulas.fallback)),
    formulaMasked: sum(withFormulas.map((r) => r.formulas.masked)),
    formulaCachedFiles: results.filter((r) => r.formulas?.mode === 'cached').length,
    formulaInherited: sum(withFormulas.map((r) => r.formulas.inherited)),
    formulaRootCells: sum(withFormulas.map((r) => r.formulas.root)),
    formulaCleanFiles: withFormulas.filter((r) => r.formulas.root === 0).length,
    textFiles: withText.length,
    textCells: cells,
    textExactShare: share(exact, cells),
    textCosmeticShare: share(cosmetic, cells),
    textLoShare: share(loOwn, cells),
    textDifferentShare: share(sum(withText.map((r) => r.text.different + r.text.missingLo)), cells),
    msMean: round(mean(ms), 0),
  }
}

const groupBy = (results, keys) => {
  const groups = new Map()
  for (const result of results)
    for (const key of keys(result)) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(result)
    }
  return Object.fromEntries(
    [...groups]
      .map(([key, members]) => [key, groupStats(members)])
      .sort((a, b) => b[1].files - a[1].files || a[0].localeCompare(b[0])),
  )
}

const mentions = (formula, name) => formula.toUpperCase().includes(`${name}(`)

/**
 * The engine's gaps, per function: `unsupported` (it answers `#NAME?`), files that call it,
 * and the root-cause mismatches of the formulas that call it. Two ranked lists: the functions
 * the engine lacks by files hit, and the supported ones whose results differ by files hit.
 */
export function functionGaps(results, limit = 40, univer = null) {
  const table = new Map()
  for (const r of results) {
    if (!r.formulas?.functions) continue
    const lacking = new Set(r.formulas.unsupported ?? [])
    for (const [name, [cells, mismatch, root]] of Object.entries(r.formulas.functions)) {
      const entry = table.get(name) ?? {
        name,
        files: 0,
        cells: 0,
        mismatchCells: 0,
        rootCells: 0,
        rootFiles: 0,
        maskedFiles: 0,
        maskedCells: 0,
        unsupported: false,
      }
      table.set(name, entry)
      entry.files++
      entry.cells += cells
      entry.mismatchCells += mismatch
      entry.rootCells += root
      if (root > 0) {
        entry.rootFiles++
        const example = entry.example
          ? null
          : (r.formulas.examples ?? []).find((e) => mentions(e.formula, name))
        if (example) entry.example = { path: r.path, ...example }
      }
      if (lacking.has(name)) entry.unsupported = true
    }
    for (const [name, cells] of Object.entries(r.formulas.maskedFunctions ?? {})) {
      const entry = table.get(name)
      if (!entry) continue
      entry.maskedFiles++
      entry.maskedCells += cells
      if (!entry.maskedExample) {
        const example = (r.formulas.examples ?? []).find(
          (e) => e.kind === 'fallback' && mentions(e.formula, name),
        )
        if (example) entry.maskedExample = { path: r.path, ...example }
      }
    }
  }
  const all = [...table.values()]
  const byFiles = (a, b) => b.files - a.files || b.cells - a.cells || a.name.localeCompare(b.name)
  const byRoot = (a, b) => b.rootFiles - a.rootFiles || b.rootCells - a.rootCells
  return {
    missing: all
      .filter((e) => e.unsupported)
      .map((e) => ({ ...e, univer: univer ? univer.has(e.name) : null }))
      .sort(byFiles)
      .slice(0, limit),
    mismatching: all
      .filter((e) => !e.unsupported && e.rootCells > 0)
      .sort(byRoot)
      .slice(0, limit),
    masked: all
      .filter((e) => e.maskedFiles > 0)
      .sort((a, b) => b.maskedFiles - a.maskedFiles || b.maskedCells - a.maskedCells)
      .slice(0, limit),
    functions: all.length,
  }
}

/** The number formats whose text differs from LibreOffice's, by cells, and the kinds of format. */
export function formatGaps(results, limit = 40) {
  const codes = new Map()
  const kinds = new Map()
  for (const r of results) {
    for (const f of r.text?.formats ?? []) {
      for (const [table, key] of [
        [codes, f.code],
        [kinds, f.kind],
      ]) {
        const entry = table.get(key) ?? {
          code: key,
          files: 0,
          cells: 0,
          exact: 0,
          cosmetic: 0,
          lo: 0,
          different: 0,
        }
        table.set(key, entry)
        entry.files++
        entry.cells += f.cells
        entry.exact += f.exact
        entry.cosmetic += f.space + f.punct + (f.precision ?? 0)
        entry.lo += (f.epoch ?? 0) + (f.loError ?? 0)
        entry.different += f.different + f.missingLo
        if (f.example && !entry.example && table === codes)
          entry.example = { path: r.path, ...f.example }
      }
    }
  }
  const worst = (a, b) => b.different - a.different || b.cells - a.cells
  return {
    codes: [...codes.values()]
      .filter((e) => e.different > 0)
      .sort(worst)
      .slice(0, limit),
    kinds: [...kinds.values()].sort(worst),
  }
}

/** The whole summary. */
export function summarize(allResults, worst = 30, univer = null) {
  // a run before run.mjs left out the text of a file whose engine was killed: the grid is part of a sheet
  const results = allResults.map((r) =>
    r.text && r.errors?.some((e) => e.stage === 'engine') ? { ...r, text: undefined } : r,
  )
  const errors = results.flatMap((r) => (r.errors ?? []).map((e) => ({ ...e, path: r.path })))
  const ms = present(results.map((r) => r.ms?.total))
  const fileMs = (key) => present(results.map((r) => r.ms?.[key]))
  const sumKinds = (path) => {
    const out = {}
    for (const r of results)
      for (const [kind, n] of Object.entries(r.formulas?.[path] ?? {}))
        out[kind] = (out[kind] ?? 0) + n
    return Object.fromEntries(Object.entries(out).sort((x, y) => y[1] - x[1]))
  }
  const rootFunctions = (r) =>
    Object.entries(r.formulas?.functions ?? {})
      .filter(([, v]) => v[2] > 0)
      .sort((a, b) => b[1][2] - a[1][2])
      .slice(0, 4)
      .map(([name]) => name)
  const engine = results.find((r) => r.formulas?.engine)?.formulas.engine ?? 'ironcalc'
  return {
    engine,
    overall: {
      ...groupStats(results),
      formulaModes: tally(results.filter((r) => r.formulas?.mode).map((r) => r.formulas.mode)),
      loadErrors: tally(
        errors
          .filter((e) => ['open', 'engine', 'timeout', 'run'].includes(e.stage))
          .map((e) => `${e.stage}: ${failureClass(e.message)}`),
      ),
      engineRefusals: tally(
        errors.filter((e) => e.stage === 'recalc').map((e) => failureClass(e.message)),
      ),
      loErrors: tally(errors.filter((e) => e.stage === 'lo').map((e) => failureClass(e.message))),
      errorsByStage: tally(errors.map((e) => e.stage)),
      formulaKinds: sumKinds('byKind'),
      formulaRootKinds: sumKinds('rootByKind'),
      formulaUnreadable: sumKinds('unreadable'),
      textClasses: {
        exact: sum(results.map((r) => r.text?.exact)),
        space: sum(results.map((r) => r.text?.space)),
        punct: sum(results.map((r) => r.text?.punct)),
        precision: sum(results.map((r) => r.text?.precision)),
        epoch: sum(results.map((r) => r.text?.epoch)),
        loError: sum(results.map((r) => r.text?.loError)),
        different: sum(results.map((r) => r.text?.different)),
        missingLo: sum(results.map((r) => r.text?.missingLo)),
        missingOurs: sum(results.map((r) => r.text?.missingOurs)),
        skipped: sum(results.map((r) => r.text?.skipped)),
      },
      sheetsWithoutLo: sum(results.map((r) => r.text?.sheetsMissing)),
      msMedian: quantile(ms, 0.5),
      msP90: quantile(ms, 0.9),
      msPerStage: Object.fromEntries(
        ['engine', 'lo', 'engine.read', 'engine.recalc', 'compare'].map((key) => [
          key,
          { median: quantile(fileMs(key), 0.5), p90: quantile(fileMs(key), 0.9) },
        ]),
      ),
    },
    gaps: functionGaps(results, 40, univer),
    formats: formatGaps(results),
    byFlag: groupBy(results, (r) => (r.flags?.length ? r.flags : ['(no flags)'])),
    byApplication: groupBy(results, (r) => [
      `${r.application ?? ''} ${r.appVersion ?? ''}`.trim() || '(none)',
    ]),
    bySource: groupBy(results, (r) => [r.source || '(none)']),
    worst: {
      formulas: results
        .filter((r) => r.formulas?.root > 0)
        .sort((a, b) => b.formulas.root - a.formulas.root || a.path.localeCompare(b.path))
        .slice(0, worst)
        .map((r) => ({
          path: r.path,
          root: r.formulas.root,
          compared: r.formulas.compared,
          kinds: r.formulas.rootByKind,
          functions: rootFunctions(r),
        })),
      text: results
        .filter((r) => r.text?.different > 0)
        .sort((a, b) => b.text.different - a.text.different || a.path.localeCompare(b.path))
        .slice(0, worst)
        .map((r) => ({
          path: r.path,
          different: r.text.different,
          cells: r.text.cells,
          formats: r.text.formats
            .filter((f) => f.different > 0)
            .slice(0, 3)
            .map((f) => f.code),
        })),
      slow: results
        .filter((r) => typeof r.ms?.total === 'number')
        .sort((a, b) => b.ms.total - a.ms.total)
        .slice(0, Math.min(worst, 10))
        .map((r) => ({ path: r.path, ms: r.ms.total, size: r.size })),
    },
  }
}

const pct = (value) =>
  value === null || value === undefined ? '-' : `${(value * 100).toFixed(1)} %`
const cell = (text) =>
  String(text ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, ' ')
const code = (text) => `\`${cell(text)}\``
const table = (head, rows) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n')
const counts = (object) =>
  Object.entries(object).length
    ? Object.entries(object)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ')
    : 'none'

/** The formulas section for a run of the CLI's engine (IronCalc). */
function ironcalcFormulaLines(s) {
  const o = s.overall
  return [
    '## Formulas (IronCalc against the value Excel cached in the file)',
    '',
    `${o.formulaFiles} files hold formulas (${o.formulaCleanFiles} with no root-cause mismatch); ${o.formulaCells} formula cells compared (volatile ones, cells without a cached value and the engine's skipped ones left out); ${pct(o.formulaOkShare)} of those that are not a consequence equal Excel's value; ${o.formulaRootCells} root-cause mismatches and ${o.formulaInherited} mismatches that only inherit one.`,
    `By kind (all cells): ${counts(o.formulaKinds)}`,
    `By kind (root causes only): ${counts(o.formulaRootKinds)}`,
    `Root causes no function explains (a formula the engine cannot read: another workbook, a table, a defined name, a spill): ${counts(o.formulaUnreadable)}`,
    '',
    '### Functions IronCalc lacks (it answers #NAME?), by files that call them',
    '',
    ...(s.gaps.missing.some((e) => e.univer !== null)
      ? [
          "The grid computes with Univer's engine, the CLI and the recalculation overlay with IronCalc: a function only IronCalc lacks is a gap of the CLI (`sheet read`, `sheet apply`) and of a file without cached values; one neither engine has shows the file's cached value until an input changes.",
          '',
          '**Neither engine has them**',
          '',
          table(
            ['function', 'files', 'cells'],
            s.gaps.missing
              .filter((e) => e.univer === false)
              .map((e) => [code(e.name), e.files, e.cells]),
          ),
          '',
          "**Only IronCalc lacks them (the editor's Univer engine has them)**",
          '',
          table(
            ['function', 'files', 'cells'],
            s.gaps.missing
              .filter((e) => e.univer !== false)
              .map((e) => [code(e.name), e.files, e.cells]),
          ),
        ]
      : [
          table(
            ['function', 'files', 'cells'],
            s.gaps.missing.map((e) => [code(e.name), e.files, e.cells]),
          ),
        ]),
    '',
    '### Supported functions whose results differ, by files with a root-cause mismatch',
    '',
    table(
      [
        'function',
        'files with a mismatch',
        'files using it',
        'root cells',
        'cells using it',
        'example (expected / ours)',
      ],
      s.gaps.mismatching.map((e) => [
        code(e.name),
        e.rootFiles,
        e.files,
        e.rootCells,
        e.cells,
        e.example
          ? `${code(e.example.formula)}: ${e.example.expected} / ${e.example.ours} (${e.example.kind}, ${e.example.path})`
          : '',
      ]),
    ),
    '',
    `A formula that calls several functions counts for each of them; a mismatch whose formula names another mismatching cell is a consequence and is left out. ${s.gaps.functions} distinct functions were seen.`,
    '',
  ]
}

/** The formulas section for a run of the editor's engine (Univer, with the editor's patches and fallbacks). */
function editorFormulaLines(s) {
  const o = s.overall
  const missing = s.gaps.missing.map((e) => [code(e.name), e.files, e.cells])
  return [
    '## Formulas (the editor: Univer recalculates on open; what the grid shows against the value Excel cached in the file)',
    '',
    `${o.formulaFiles} files hold formulas the editor recalculates (${o.formulaCleanFiles} with no root-cause mismatch); workbooks above ${50_000} grid cells are not recalculated on open, so their cached values show (${o.formulaCachedFiles} files, not compared). ${o.formulaCells} formula cells compared (volatile ones and cells without a cached value left out): the grid shows the right value in ${pct(o.formulaOkShare)} of those that are not a consequence of another mismatch, and Univer itself computes it in ${pct(o.formulaEngineOkShare)}.`,
    `The editor keeps the file's value for ${o.formulaKept} cells (a function Univer lacks, an array master with a cached value, a defined name) and falls back to it for ${o.formulaFallback} cells where Univer answers an error (${o.formulaMasked} of them root causes); ${o.formulaRootCells} root-cause mismatches show a wrong value; ${o.formulaInherited} more inherit one.`,
    `Run modes: ${counts(o.formulaModes)}`,
    `By kind (all cells): ${counts(o.formulaKinds)}`,
    `By kind (root causes only): ${counts(o.formulaRootKinds)}`,
    `Root causes no function explains: ${counts(o.formulaUnreadable)}`,
    '',
    "### Functions Univer lacks (the editor keeps the file's value, so the grid is right until an input changes), by files that call them",
    '',
    table(['function', 'files', 'cells'], missing),
    '',
    '### Functions whose results the editor shows wrongly, by files with a root-cause mismatch',
    '',
    table(
      [
        'function',
        'files with a mismatch',
        'files using it',
        'root cells',
        'cells using it',
        'example (expected / ours)',
      ],
      s.gaps.mismatching.map((e) => [
        code(e.name),
        e.rootFiles,
        e.files,
        e.rootCells,
        e.cells,
        e.example
          ? `${code(e.example.formula)}: ${e.example.expected} / ${e.example.ours} (${e.example.kind}, ${e.example.path})`
          : '',
      ]),
    ),
    '',
    "### Functions where Univer answers an error and the editor shows the file's value instead (a gap, masked), by files",
    '',
    table(
      ['function', 'files', 'cells', 'example (expected / Univer)'],
      s.gaps.masked.map((e) => [
        code(e.name),
        e.maskedFiles,
        e.maskedCells,
        e.maskedExample
          ? `${code(e.maskedExample.formula)}: ${e.maskedExample.expected} / ${e.maskedExample.ours} (${e.maskedExample.path})`
          : '',
      ]),
    ),
    '',
    `A formula that calls several functions counts for each of them; a mismatch whose formula names another mismatching cell is a consequence and is left out. ${s.gaps.functions} distinct functions were seen.`,
    '',
  ]
}

/** The summary as Markdown. */
export function summaryMarkdown(s) {
  const o = s.overall
  const groupRows = (groups, limit = 60) =>
    Object.entries(groups)
      .slice(0, limit)
      .map(([key, g]) => [
        key,
        g.files,
        g.loadFailed,
        g.engineRefused,
        `${g.formulaFiles} (${g.formulaCleanFiles} clean)`,
        g.formulaCells,
        pct(g.formulaOkShare),
        g.formulaRootCells,
        g.textCells,
        pct(g.textExactShare),
        pct(g.textCosmeticShare),
        pct(g.textLoShare),
        pct(g.textDifferentShare),
      ])
  const groupHead = [
    'group',
    'files',
    'load failed',
    'engine refused',
    'files with formulas',
    'formula cells',
    'formulas ok',
    'root mismatches',
    'text cells',
    'text exact',
    'cosmetic',
    'LibreOffice',
    'different',
  ]
  const lines = [
    '# Sheets fidelity',
    '',
    `${o.files} files. Load failed: ${o.loadFailed}. The formula engine refused the whole workbook: ${o.engineRefused}.`,
    `Time per file: median ${o.msMedian} ms, 90th percentile ${o.msP90} ms.`,
    '',
    ...(s.engine === 'univer' ? editorFormulaLines(s) : ironcalcFormulaLines(s)),
    "## Displayed text (the grid's text against LibreOffice's CSV export; LibreOffice is not Excel)",
    '',
    `${o.textFiles} files, ${o.textCells} cells: exact ${pct(o.textExactShare)}, cosmetic (whitespace, punctuation, leading zeros or General precision only) ${pct(o.textCosmeticShare)}, LibreOffice's own (an error it shows, a date before 1900-03-01) ${pct(o.textLoShare)}, different ${pct(o.textDifferentShare)}. Classes: ${counts(o.textClasses)}. Sheets LibreOffice did not export: ${o.sheetsWithoutLo}.`,
    '',
    '### By kind of number format',
    '',
    table(
      ['kind', 'files', 'cells', 'exact', 'cosmetic', 'LibreOffice', 'different'],
      s.formats.kinds.map((e) => [
        e.code,
        e.files,
        e.cells,
        pct(e.cells ? e.exact / e.cells : null),
        pct(e.cells ? e.cosmetic / e.cells : null),
        pct(e.cells ? e.lo / e.cells : null),
        pct(e.cells ? e.different / e.cells : null),
      ]),
    ),
    '',
    '### Number formats with the most different cells',
    '',
    table(
      ['format', 'files', 'cells', 'different', 'example (value: ours / LibreOffice)'],
      s.formats.codes.map((e) => [
        code(e.code),
        e.files,
        e.cells,
        e.different,
        e.example
          ? `${JSON.stringify(e.example.raw)}: ${code(e.example.ours)} / ${code(e.example.lo)} (${e.example.path})`
          : '',
      ]),
    ),
    '',
    '## Load errors',
    '',
    `Load and engine errors: ${counts(o.loadErrors)}`,
    '',
    `The formula engine refused the workbook (formulas then keep no recomputed value): ${counts(o.engineRefusals)}`,
    '',
    `LibreOffice errors: ${counts(o.loErrors)}`,
    '',
    '## By feature flag',
    '',
    table(groupHead, groupRows(s.byFlag)),
    '',
    '## By writing application',
    '',
    table(groupHead, groupRows(s.byApplication)),
    '',
    '## By source',
    '',
    table(groupHead, groupRows(s.bySource)),
    '',
    '## Worst files: formulas (most root-cause mismatches)',
    '',
    table(
      ['file', 'root', 'compared', 'kinds', 'functions'],
      s.worst.formulas.map((w) => [
        w.path,
        w.root,
        w.compared,
        counts(w.kinds),
        w.functions.join(', '),
      ]),
    ),
    '',
    '## Worst files: displayed text (most different cells)',
    '',
    table(
      ['file', 'different', 'cells', 'formats'],
      s.worst.text.map((w) => [w.path, w.different, w.cells, w.formats.map(code).join(' ')]),
    ),
    '',
    '## Slowest files',
    '',
    table(
      ['file', 'ms', 'bytes'],
      s.worst.slow.map((w) => [w.path, w.ms, w.size]),
    ),
    '',
    `Per stage, median and 90th percentile in ms: ${Object.entries(o.msPerStage)
      .map(([k, v]) => `${k} ${v.median ?? '-'} / ${v.p90 ?? '-'}`)
      .join('; ')}.`,
    '',
  ]
  return lines.join('\n')
}

/** Writes summary.json and summary.md of a run folder; returns the summary. */
export async function writeReport(dir, { worst = 30, univer } = {}) {
  const summary = summarize(
    readResults(dir),
    worst,
    univer === undefined ? await univerFunctionNames() : univer,
  )
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(dir, 'summary.md'), summaryMarkdown(summary))
  return summary
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { worst: { type: 'string', default: '30' } },
  })
  if (!positionals[0]) {
    console.error('usage: node tools/sheets-fidelity/report.mjs <run folder or name> [--worst 30]')
    process.exit(2)
  }
  const dir = runFolder(positionals[0], 'sheets-fidelity')
  const summary = await writeReport(dir, { worst: Number(values.worst) })
  console.log(`${summary.overall.files} files; wrote summary.json and summary.md in ${dir}`)
}
