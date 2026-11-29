// SPDX-License-Identifier: Apache-2.0
/**
 * The summary of a Docs fidelity run (tools/docs-fidelity/README.md): the results of
 * `results.jsonl` grouped by the manifest's feature flags (and by source and Office
 * version), plus the worst files with their side-by-side pictures.
 *
 *   node tools/docs-fidelity/report.mjs <run folder> [--worst 40]
 *
 * writes summary.json, summary.md and worst.html into the run folder.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { failureClass, tally } from '../corpus/corpus.mjs'
import { runFolder } from './paths.mjs'
import { quantile, round } from './score.mjs'

const mean = (values) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null
const median = (values) => quantile(values, 0.5)
const present = (values) => values.filter((v) => typeof v === 'number')

/** The results of a run folder, the last line of a file winning. */
export function readResults(dir) {
  const path = join(dir, 'results.jsonl')
  if (!existsSync(path)) throw new Error(`no ${path}`)
  const byPath = new Map()
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const result = JSON.parse(line)
      byPath.set(result.path, result)
    } catch {
      // a line cut off by a kill
    }
  }
  return [...byPath.values()]
}

/** How the page counts compare, over the files that have both. */
export function pageCounts(results) {
  const both = results.filter((r) => Number.isInteger(r.loPages) && Number.isInteger(r.ourPages))
  const delta = (r) => r.ourPages - r.loPages
  const count = (test) => both.filter((r) => test(delta(r))).length
  return {
    files: both.length,
    exact: count((d) => d === 0),
    offByOne: count((d) => Math.abs(d) === 1),
    oursMore: count((d) => d > 0),
    oursFewer: count((d) => d < 0),
    exactShare: both.length ? round(count((d) => d === 0) / both.length, 3) : null,
  }
}

/**
 * How both page counts compare with Word's own (`wordPages`: the pagination corpus's baseline,
 * or the file's page-turn markers, see docx.mjs), over the files that have all three counts.
 */
export function wordPageCounts(results) {
  const all = results.filter(
    (r) =>
      Number.isInteger(r.wordPages) && Number.isInteger(r.loPages) && Number.isInteger(r.ourPages),
  )
  const side = (pages) => {
    const exact = all.filter((r) => pages(r) === r.wordPages).length
    return {
      exact,
      offByOne: all.filter((r) => Math.abs(pages(r) - r.wordPages) === 1).length,
      exactShare: all.length ? round(exact / all.length, 3) : null,
    }
  }
  return {
    files: all.length,
    fromBaseline: all.filter((r) => r.wordSource === 'baseline').length,
    fromMarkers: all.filter((r) => r.wordSource === 'markers').length,
    ours: side((r) => r.ourPages),
    lo: side((r) => r.loPages),
  }
}

/** Statistics of one group of results. */
export function groupStats(results) {
  const scored = results.filter((r) => typeof r.score === 'number')
  const scores = scored.map((r) => r.score)
  const text = results.map((r) => r.text).filter(Boolean)
  const word = wordPageCounts(results)
  return {
    files: results.length,
    scored: scored.length,
    failed: results.filter((r) => r.errors?.length && typeof r.score !== 'number').length,
    pageCountExact: pageCounts(results).exactShare,
    wordFiles: word.files,
    oursWordExact: word.ours.exactShare,
    loWordExact: word.lo.exactShare,
    scoreMean: round(mean(scores)),
    scoreMedian: round(median(scores)),
    scoreP10: round(quantile(scores, 0.1)),
    ssimMean: round(mean(present(scored.map((r) => r.ssim)))),
    inkF1Mean: round(mean(present(scored.map((r) => r.inkF1)))),
    recallMedian: round(median(present(text.map((t) => t.recall)))),
    samePageMedian: round(median(present(text.map((t) => t.samePage)))),
    dxMedian: round(median(present(text.map((t) => t.dxMed))), 1),
    dyMedian: round(median(present(text.map((t) => t.dyMed))), 1),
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
      .sort((a, b) => (a[1].scoreMean ?? 2) - (b[1].scoreMean ?? 2)),
  )
}

/** The whole summary: overall numbers, error classes, and the groups by flag, source and Office version. */
export function summarize(results) {
  const errors = results.flatMap((r) => (r.errors ?? []).map((e) => ({ ...e, path: r.path })))
  const ms = present(results.map((r) => r.ms?.total))
  return {
    overall: {
      ...groupStats(results),
      fontHinting: tally(results.map((r) => r.fontHinting ?? 'unrecorded')),
      pageCounts: pageCounts(results),
      wordPageCounts: wordPageCounts(results),
      deletionsHidden: results.filter((r) => r.loDeletionsHidden).length,
      wordRef: results.filter((r) => r.ref === 'word').length,
      wordRefPrinted: results.filter((r) => r.refPrinted).length,
      loFonts: tally(results.flatMap((r) => r.loFonts ?? [])),
      errorsByStage: tally(errors.map((e) => e.stage)),
      errorClasses: tally(errors.map((e) => `${e.stage}: ${failureClass(e.message)}`)),
      unsettled: results.filter((r) => r.settled === false).length,
      msMean: round(mean(ms), 0),
      msP90: round(quantile(ms, 0.9), 0),
    },
    byFlag: groupBy(results, (r) => (r.flags?.length ? r.flags : ['(no flags)'])),
    bySource: groupBy(results, (r) => [r.source || '(none)']),
    byApplicationVersion: groupBy(results, (r) => [
      `${r.application ?? ''} ${r.appVersion ?? ''}`.trim() || '(none)',
    ]),
  }
}

/** The `n` scored files with the lowest score. */
export function worstFiles(results, n) {
  return results
    .filter((r) => typeof r.score === 'number')
    .sort((a, b) => a.score - b.score || a.path.localeCompare(b.path))
    .slice(0, n)
}

/** The `n` files whose page counts differ the most (LibreOffice's against ours). */
export function worstPageCounts(results, n) {
  return results
    .filter(
      (r) =>
        Number.isInteger(r.loPages) && Number.isInteger(r.ourPages) && r.loPages !== r.ourPages,
    )
    .sort(
      (a, b) =>
        Math.abs(b.ourPages - b.loPages) - Math.abs(a.ourPages - a.loPages) ||
        a.path.localeCompare(b.path),
    )
    .slice(0, n)
}

const pct = (v) => (v === null || v === undefined ? '' : `${(v * 100).toFixed(1)}%`)
const num = (v) => (v === null || v === undefined ? '' : String(v))

const groupTable = (title, groups) =>
  [
    `## ${title}`,
    '',
    '| group | files | scored | pages equal | Word pages | ours = Word | LO = Word | score | median | p10 | ssim | ink F1 | words found | same page | dx med | dy med |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...Object.entries(groups).map(
      ([key, g]) =>
        `| ${key} | ${g.files} | ${g.scored} | ${pct(g.pageCountExact)} | ${g.wordFiles} | ${pct(g.oursWordExact)} | ${pct(g.loWordExact)} | ${num(g.scoreMean)} | ${num(g.scoreMedian)} | ${num(g.scoreP10)} | ${num(g.ssimMean)} | ${num(g.inkF1Mean)} | ${pct(g.recallMedian)} | ${pct(g.samePageMedian)} | ${num(g.dxMedian)} | ${num(g.dyMedian)} |`,
    ),
    '',
  ].join('\n')

/** summary.md: the tables, lowest score first. */
export function summaryMarkdown(summary, worst) {
  const o = summary.overall
  const fontHinting = Object.entries(o.fontHinting)
    .map(([mode, count]) => `${mode} (${count})`)
    .join(', ')
  return [
    '# Docs fidelity summary',
    '',
    `Chromium font hinting: ${fontHinting || 'no results'}.`,
    '',
    `Files ${o.files}, scored ${o.scored}, failed ${o.failed}, layout not settled ${o.unsettled}. Score ${num(o.scoreMean)} mean, ${num(o.scoreMedian)} median, ${num(o.scoreP10)} p10 (mean layout score over the pages; a page one side lacks counts 0).`,
    '',
    `Page counts, ours against LibreOffice (${o.pageCounts.files} files with both): ${o.pageCounts.exact} equal (${pct(o.pageCounts.exactShare)}), ${o.pageCounts.offByOne} off by one, ${o.pageCounts.oursMore} ours more, ${o.pageCounts.oursFewer} ours fewer. Time per file ${num(o.msMean)} ms mean, ${num(o.msP90)} ms p90.`,
    '',
    `Page counts against Word's own (${o.wordPageCounts.files} files with all three counts: ${o.wordPageCounts.fromBaseline} from the pagination corpus's Word baseline, ${o.wordPageCounts.fromMarkers} from the file's page-turn markers, a lower bound): ours equal ${o.wordPageCounts.ours.exact} (${pct(o.wordPageCounts.ours.exactShare)}), off by one ${o.wordPageCounts.ours.offByOne}; LibreOffice equal ${o.wordPageCounts.lo.exact} (${pct(o.wordPageCounts.lo.exactShare)}), off by one ${o.wordPageCounts.lo.offByOne}.`,
    '',
    `Reference set-up: Word's own PDF for ${o.wordRef} files (${o.wordRefPrinted} of them printed, so their words are not compared; where Word's PDF is the reference, "LO" columns are Word's), LibreOffice for the rest. ${o.deletionsHidden} files with tracked deletions were converted from a copy that hides them (the editor's Simple Markup). Fonts in LibreOffice's PDFs (files): ${
      Object.entries(o.loFonts)
        .slice(0, 12)
        .map(([name, n]) => `${name} ${n}`)
        .join(', ') || 'not recorded'
    }.`,
    '',
    '## Errors',
    '',
    ...(Object.keys(o.errorClasses).length
      ? Object.entries(o.errorClasses).map(([cls, n]) => `- ${n} × ${cls}`)
      : ['none']),
    '',
    groupTable('By feature flag', summary.byFlag),
    groupTable('By source', summary.bySource),
    groupTable('By Office version', summary.byApplicationVersion),
    '## Worst files',
    '',
    '| score | path | pages LO / ours / Word | flags |',
    '| ---: | --- | ---: | --- |',
    ...worst.map(
      (r) =>
        `| ${r.score} | ${r.path} | ${r.loPages ?? ''} / ${r.ourPages ?? ''} / ${r.wordPages ?? ''} | ${(r.flags ?? []).join(', ')} |`,
    ),
    '',
  ].join('\n')
}

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  )

/** worst.html: the worst files with the LibreOffice page, ours and the difference side by side. */
export function worstHtml(worst, pageCountWorst) {
  const card = (r) => `<article>
<h3>${esc(r.score ?? '')} <span>${esc(r.path)}</span></h3>
<p>pages LO ${esc(r.loPages)} / ours ${esc(r.ourPages)}${r.wordPages ? ` / Word ${esc(r.wordPages)}${r.wordSource ? ` (${esc(r.wordSource)})` : ''}` : ''}; worst page ${esc(r.worstPage ?? '')}; ssim ${esc(r.ssim ?? '')}, ink F1 ${esc(r.inkF1 ?? '')}${r.text ? `; words found ${esc(pct(r.text.recall))}, same page ${esc(pct(r.text.samePage))}, dy ${esc(r.text.dyMed)} px` : ''}</p>
<p class="flags">${esc((r.flags ?? []).join(', '))}</p>
${r.image ? `<img src="${esc(r.image)}" alt="LibreOffice, ours, difference: ${esc(r.path)}" loading="lazy">` : '<p class="none">no picture (a side has no such page)</p>'}
</article>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Docs fidelity: worst files</title>
<style>
:root { --bg: #fff; --fg: #1d1d1f; --muted: #6b6b70; --line: #d8d8dc; }
@media (prefers-color-scheme: dark) { :root { --bg: #17171a; --fg: #ececf0; --muted: #9a9aa3; --line: #35353b; } }
body { background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, sans-serif; margin: 0 auto; max-width: 1500px; padding: 16px; }
article { border-top: 1px solid var(--line); padding: 12px 0 20px; }
h1, h2 { font-weight: 600; }
h3 { font-size: 15px; margin: 0 0 4px; }
h3 span { font-weight: 400; color: var(--muted); word-break: break-all; }
p { margin: 2px 0; }
.flags { color: var(--muted); }
img { max-width: 100%; height: auto; margin-top: 8px; }
</style></head><body>
<h1>Docs fidelity: worst files</h1>
<p>Each picture: LibreOffice, ours, and the difference, for the page with the lowest score.</p>
<h2>Lowest score</h2>
${worst.map(card).join('\n')}
<h2>Page count differs most</h2>
${pageCountWorst.map(card).join('\n')}
</body></html>
`
}

/** Writes summary.json, summary.md and worst.html into `dir`; resolves with the summary. */
export function writeReport(dir, { worst = 40 } = {}) {
  const results = readResults(dir)
  const summary = summarize(results)
  const worstList = worstFiles(results, worst)
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(dir, 'summary.md'), summaryMarkdown(summary, worstList))
  writeFileSync(
    join(dir, 'worst.html'),
    worstHtml(worstList, worstPageCounts(results, Math.min(worst, 20))),
  )
  return summary
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { worst: { type: 'string', default: '40' } },
  })
  if (!positionals[0]) {
    console.error('usage: node tools/docs-fidelity/report.mjs <run folder or name> [--worst 40]')
    process.exit(2)
  }
  const dir = runFolder(positionals[0])
  const summary = writeReport(dir, { worst: Number(values.worst) })
  console.log(
    `${summary.overall.files} files; wrote summary.json, summary.md and worst.html in ${dir}`,
  )
}
