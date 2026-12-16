// SPDX-License-Identifier: Apache-2.0
/**
 * The summary of a round-trip run (tools/roundtrip/README.md): counts by outcome, by
 * failure kind and class, the worst examples with their files, and timings. Reads the
 * run folder's results.*.jsonl and run.json; writes summary.json and summary.md.
 *
 *   node tools/roundtrip/report.mjs <run folder>
 *   node tools/roundtrip/report.mjs <run folder> --against <base run folder>
 *
 * The second form compares two runs over the same files (another branch against its
 * base) and writes compare.json: the problem classes each file gained and lost.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tally } from '../corpus/corpus.mjs'
import { problemClass, problemKind, severityRank } from './checks.mjs'

export function readRecords(out) {
  const byFile = new Map()
  for (const name of readdirSync(out).sort()) {
    if (!/^results(\.\d+)?\.jsonl$/.test(name)) continue
    for (const line of readFileSync(join(out, name), 'utf8').split('\n')) {
      if (!line) continue
      try {
        const record = JSON.parse(line)
        byFile.set(record.file, record)
      } catch {
        // a line cut short by a killed worker
      }
    }
  }
  return [...byFile.values()]
}

/** Every problem of a record as { phase, problem }; a failed run is one problem of its status. */
export function problemsOf(record) {
  if (['crash', 'timeout', 'oom'].includes(record.status))
    return [{ phase: 'run', problem: `${record.status}: ${record.error ?? ''}` }]
  if (record.status !== 'opened') return []
  const out = (record.unchanged ?? []).map((problem) => ({ phase: 'unedited', problem }))
  for (const [phase, problems] of Object.entries(record.edits ?? {}))
    for (const problem of problems ?? []) out.push({ phase: `edit ${phase}`, problem })
  return out
}

const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0

export function summarize(records, meta = {}, expected = []) {
  const statuses = tally(records.map((r) => r.status))
  const opened = records.filter((r) => r.status === 'opened')
  const phases = {}
  const phase = (name) => (phases[name] ??= { ran: 0, ok: 0, withProblems: 0, notApplicable: 0 })
  for (const r of opened) {
    const p = phase('unedited')
    p.ran++
    if ((r.unchanged ?? []).length) p.withProblems++
    else p.ok++
    for (const [name, problems] of Object.entries(r.edits ?? {})) {
      const e = phase(`edit ${name}`)
      if (problems === null) e.notApplicable++
      else {
        e.ran++
        if (problems.length) e.withProblems++
        else e.ok++
      }
    }
  }
  const kinds = new Map()
  const classes = new Map()
  for (const r of records)
    for (const { phase: where, problem } of problemsOf(r)) {
      const kind = problemKind(problem)
      const k = kinds.get(kind) ?? { files: new Set(), phases: {} }
      k.files.add(r.file)
      k.phases[where] = (k.phases[where] ?? 0) + 1
      kinds.set(kind, k)
      const key = `${where} | ${problemClass(problem)}`
      const c = classes.get(key) ?? { kind, files: [] }
      if (c.files.at(-1) !== r.file) c.files.push(r.file)
      classes.set(key, c)
    }
  const kindRows = [...kinds]
    .map(([kind, k]) => ({ kind, files: k.files.size, phases: k.phases }))
    .sort((a, b) => severityRank(a.kind) - severityRank(b.kind) || b.files - a.files)
  const classRows = [...classes]
    .map(([key, c]) => ({ class: key, kind: c.kind, files: c.files.length, example: c.files[0] }))
    .sort((a, b) => b.files - a.files)
  // the worst classes first, one example each and each file once; within a kind the
  // commoner class first
  const shown = new Set()
  const examples = [...classRows]
    .sort((a, b) => severityRank(a.kind) - severityRank(b.kind) || b.files - a.files)
    .filter((row) => !shown.has(row.example) && shown.add(row.example))
    .slice(0, 20)
    .map((row) => {
      const record = records.find((r) => r.file === row.example)
      return { ...row, problems: problemsOf(record).map((p) => `${p.phase}: ${p.problem}`) }
    })
  const ms = records.map((r) => r.ms ?? 0).sort((a, b) => a - b)
  const recorded = new Set(records.map((r) => r.file))
  return {
    run: meta,
    files: expected.length || records.length,
    recorded: records.length,
    missing: expected.filter((f) => !recorded.has(f)).length,
    statuses,
    phases,
    refusedReasons: tally(
      records.filter((r) => r.status === 'refused').map((r) => problemClass(r.reason ?? '')),
    ),
    kinds: kindRows,
    classes: classRows.slice(0, 60),
    examples,
    timing: {
      wallMinutes: meta.wallMs ? Math.round(meta.wallMs / 6000) / 10 : null,
      fileMsTotal: ms.reduce((a, b) => a + b, 0),
      p50: percentile(ms, 0.5),
      p95: percentile(ms, 0.95),
      max: ms.at(-1) ?? 0,
      slowest: [...records]
        .sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0))
        .slice(0, 5)
        .map((r) => ({ file: r.file, ms: r.ms })),
    },
  }
}

export function markdown(s) {
  const lines = []
  const r = s.run ?? {}
  lines.push(
    `# Round trip: ${r.format ?? ''} on ${r.branch ?? ''} ${String(r.sha ?? '').slice(0, 10)}`,
  )
  lines.push('')
  lines.push(
    `${s.recorded} of ${s.files} files recorded${s.missing ? `, ${s.missing} missing` : ''}; ` +
      `wall time ${s.timing.wallMinutes ?? '?'} min, per file p50 ${s.timing.p50} ms, p95 ${s.timing.p95} ms, max ${s.timing.max} ms.`,
  )
  lines.push('')
  lines.push('| Outcome | Files |', '| --- | ---: |')
  for (const [k, n] of Object.entries(s.statuses)) lines.push(`| ${k} | ${n} |`)
  lines.push(
    '',
    '| Phase | Ran | OK | With problems | Not applicable |',
    '| --- | ---: | ---: | ---: | ---: |',
  )
  for (const [k, p] of Object.entries(s.phases))
    lines.push(`| ${k} | ${p.ran} | ${p.ok} | ${p.withProblems} | ${p.notApplicable} |`)
  lines.push(
    '',
    '## Failure kinds (files)',
    '',
    '| Kind | Files | By phase |',
    '| --- | ---: | --- |',
  )
  for (const k of s.kinds)
    lines.push(
      `| ${k.kind} | ${k.files} | ${Object.entries(k.phases)
        .map(([p, n]) => `${p} ${n}`)
        .join(', ')} |`,
    )
  if (Object.keys(s.refusedReasons).length) {
    lines.push('', '## Refused on open', '', '| Reason | Files |', '| --- | ---: |')
    for (const [k, n] of Object.entries(s.refusedReasons))
      lines.push(`| ${k.replace(/\|/g, '\\|')} | ${n} |`)
  }
  lines.push('', '## Top classes', '', '| Class | Files | Example |', '| --- | ---: | --- |')
  for (const c of s.classes.slice(0, 30))
    lines.push(`| ${c.class.replace(/\|/g, '\\|')} | ${c.files} | ${c.example} |`)
  lines.push('', '## Worst examples', '')
  for (const [i, e] of s.examples.entries()) {
    lines.push(`${i + 1}. \`${e.example}\` (${e.kind}; ${e.files} file(s) in its class)`)
    for (const p of e.problems.slice(0, 8)) lines.push(`   - ${p.slice(0, 300)}`)
  }
  return `${lines.join('\n')}\n`
}

export function writeSummary(out, expected = []) {
  const metaFile = join(out, 'run.json')
  const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : {}
  const summary = summarize(readRecords(out), meta, expected)
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(out, 'summary.md'), markdown(summary))
  const bad = summary.kinds.reduce((n, k) => Math.max(n, k.files), 0)
  return {
    summary,
    markdown: `${summary.recorded} files, ${JSON.stringify(summary.statuses)}, ${summary.kinds.length} failure kinds (largest ${bad} files); see ${join(out, 'summary.md')}`,
  }
}

/**
 * Two runs over the same files (two branches): per file, the problem classes only the
 * second run has (new) and only the first has (fixed), counted by kind, with examples.
 */
export function compareRuns(before, after) {
  const classes = (record) => {
    const out = new Set(problemsOf(record).map((p) => `${p.phase} | ${problemClass(p.problem)}`))
    if (record.status === 'refused')
      out.add(`status | refused: ${problemClass(record.reason ?? '')}`)
    return out
  }
  const old = new Map(before.map((r) => [r.file, r]))
  const added = new Map()
  const fixed = new Map()
  const note = (map, cls, file) => {
    const entry = map.get(cls) ?? []
    entry.push(file)
    map.set(cls, entry)
  }
  let both = 0
  for (const record of after) {
    const was = old.get(record.file)
    if (!was) continue
    both++
    const a = classes(was)
    const b = classes(record)
    for (const cls of b) if (!a.has(cls)) note(added, cls, record.file)
    // a file the branch no longer opens and saves has not fixed what the base found in it
    if (record.status !== 'opened' && was.status === 'opened') continue
    for (const cls of a) if (!b.has(cls)) note(fixed, cls, record.file)
  }
  const rows = (map) =>
    [...map]
      .map(([cls, files]) => ({ class: cls, files: files.length, examples: files.slice(0, 3) }))
      .sort((x, y) => y.files - x.files)
  return { files: both, added: rows(added), fixed: rows(fixed) }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [out, flag, other] = process.argv.slice(2)
  if (!out || (flag && flag !== '--against')) {
    console.error(
      'usage: node tools/roundtrip/report.mjs <run folder> [--against <base run folder>]',
    )
    process.exit(2)
  }
  if (flag) {
    const diff = compareRuns(readRecords(resolve(other)), readRecords(resolve(out)))
    writeFileSync(join(resolve(out), `compare.json`), JSON.stringify(diff, null, 2))
    console.log(`${diff.files} files in both runs`)
    for (const [title, rows] of [
      ['only in this run', diff.added],
      ['only in the base run', diff.fixed],
    ]) {
      console.log(`\n${title}:`)
      for (const row of rows) console.log(`  ${row.files}  ${row.class}  e.g. ${row.examples[0]}`)
    }
  } else console.log(writeSummary(resolve(out)).markdown)
}
