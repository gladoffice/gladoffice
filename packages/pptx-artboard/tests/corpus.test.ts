// SPDX-License-Identifier: Apache-2.0
// Opt-in sweep over local decks (docs/spec/pptx-mapping.md, step 4): CORPUS_DIRS is a
// list of directories, separated by the platform's path delimiter. Every .pptx in
// them must import without throwing; the summary (counts and report codes, never
// content) goes to CORPUS_REPORT when set.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { importPptx, savePptxOnto } from '../src/index'

const dirs = (process.env.CORPUS_DIRS ?? '').split(delimiter).filter(Boolean)

function decks(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const stat = statSync(path, { throwIfNoEntry: false })
    if (stat?.isDirectory()) out.push(...decks(path))
    else if (/\.pptx$/i.test(name) && stat && stat.size > 0) out.push(path)
  }
  return out
}

describe.skipIf(!dirs.length)('pptx corpus', () => {
  it('pptx corpus imports with a report and no crash', { timeout: 600_000 }, async () => {
    const files = dirs.flatMap(decks)
    const failures: string[] = []
    const changedParts: string[] = []
    const codes = new Map<string, number>()
    const compat = new Map<string, number>()
    let slides = 0
    let compatDecks = 0
    const times: Array<{ ms: number; slides: number; mb: number }> = []
    let slowest = 0
    for (const file of files) {
      const start = performance.now()
      try {
        const bytes = new Uint8Array(readFileSync(file))
        const { doc, report, source } = await importPptx(bytes)
        // saving with no edit onto the original keeps every slide, layout, master and theme
        const saved = await savePptxOnto(doc, { bytes, source, snapshot: structuredClone(doc) })
        const was = unzipSync(bytes)
        const now = unzipSync(saved.bytes)
        for (const name of Object.keys(was)) {
          if (!/^ppt\/(slides|slideLayouts|slideMasters|theme)\/[^/]+\.xml$/.test(name)) continue
          const a = was[name]!
          const b = now[name]
          if (!b || a.length !== b.length || a.some((v, i) => v !== b[i]))
            changedParts.push(`${file}: ${name}`)
        }
        slides += doc.pages.length
        if (report.compat.length) compatDecks += 1
        times.push({
          ms: Math.round(performance.now() - start),
          slides: doc.pages.length,
          mb: Math.round(bytes.length / 1e5) / 10,
        })
        for (const item of report.items) codes.set(item.code, (codes.get(item.code) ?? 0) + 1)
        for (const r of new Set(report.compat.map((c) => c.code)))
          compat.set(r, (compat.get(r) ?? 0) + 1)
      } catch (error) {
        failures.push(`${file}: ${(error as Error).message}`)
      }
      slowest = Math.max(slowest, performance.now() - start)
    }
    if (process.env.CORPUS_REPORT)
      writeFileSync(
        process.env.CORPUS_REPORT,
        JSON.stringify(
          {
            decks: files.length,
            slides,
            compatDecks,
            slowest: times.sort((a, b) => b.ms - a.ms).slice(0, 5),
            slowestMs: Math.round(slowest),
            failures,
            changedParts,
            compat: Object.fromEntries(compat),
            codes: Object.fromEntries([...codes].sort((a, b) => b[1] - a[1])),
          },
          null,
          2,
        ),
      )
    expect(failures).toEqual([])
    expect(changedParts).toEqual([])
  })
})
