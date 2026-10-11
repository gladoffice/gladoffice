// SPDX-License-Identifier: Apache-2.0
// Opt-in sweep over local decks (docs/spec/pptx-mapping.md, step 4): CORPUS_DIRS is a
// list of directories, separated by the platform's path delimiter. Every .pptx in
// them must import without throwing; the summary (counts and report codes, never
// content) goes to CORPUS_REPORT when set. A second case edits every deck (each element
// moved by 1 px), saves onto the original and schema-checks the result against the
// original's own problems; the saved deck must also reimport with the same slides, the
// same elements per slide and the same text. Decks that do not import (the case above
// reports those) or whose original the checker cannot read are skipped. Its summary
// goes to CORPUS_EDIT_REPORT when set.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import type { CanvasElement, Page } from '@gladoffice/artboard/model'
import { importPptx, savePptxOnto } from '../src/index'
import {
  newProblems,
  validatePptx,
  xmllintAvailable,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'

const dirs = (process.env.CORPUS_DIRS ?? '').split(delimiter).filter(Boolean)

function decks(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    let stat: ReturnType<typeof statSync> | undefined
    try {
      stat = statSync(path, { throwIfNoEntry: false })
    } catch {
      continue // a symlink loop (a build tree's unpacked tarballs), or unreadable
    }
    if (stat?.isDirectory()) out.push(...decks(path))
    else if (/\.pptx$/i.test(name) && stat && stat.size > 0) out.push(path)
  }
  return out
}

/**
 * What a slide holds, positions aside: its elements in order with their text. Groups are
 * flattened (a shape with text saves as two shapes, decision 6, and a moved group as its
 * members), and a field box counts as its field (a date box shows today's date).
 */
function digest(page: Page): string {
  const walk = (el: CanvasElement): string[] => {
    if (el.type === 'group') return el.children.flatMap(walk)
    if (el.type === 'table')
      return [`table[${el.rows.map((r) => r.cells.map((c) => c.text).join('|')).join('/')}]`]
    if (el.type === 'text') return [el.field ? `field[${el.field}]` : `text[${el.text}]`]
    return [el.type]
  }
  return page.elements.flatMap(walk).join(';')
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

  it.skipIf(!xmllintAvailable())(
    'pptx corpus stays schema-valid after every element moves by 1 px',
    { timeout: 0 },
    async () => {
      const files = dirs.flatMap(decks)
      const failures: string[] = []
      const skipped: string[] = []
      const invalid: string[] = []
      const changedContent: string[] = []
      const messages = new Map<string, number>()
      let problems = 0
      for (const file of files) {
        const bytes = new Uint8Array(readFileSync(file))
        let opened: Awaited<ReturnType<typeof importPptx>>
        let before: Awaited<ReturnType<typeof validatePptx>>
        try {
          opened = await importPptx(bytes)
          before = await validatePptx(bytes)
        } catch (error) {
          skipped.push(`${file}: ${(error as Error).message}`)
          continue
        }
        try {
          const { doc, source } = opened
          const snapshot = structuredClone(doc)
          for (const page of doc.pages)
            for (const el of page.elements) {
              // a moved SVG picture is written as PNG, which the page draws; Node cannot
              if (el.type === 'image' && el.src.startsWith('data:image/svg')) continue
              if (el.type === 'shape' && el.fillImage?.src.startsWith('data:image/svg')) continue
              el.x += 1
              el.y += 1
            }
          const saved = await savePptxOnto(doc, { bytes, source, snapshot })
          const again = (await importPptx(saved.bytes)).doc
          const lost = doc.pages.flatMap((page, i) =>
            again.pages[i] && digest(again.pages[i]) === digest(page) ? [] : [i + 1],
          )
          if (lost.length || again.pages.length !== doc.pages.length)
            changedContent.push(`${file}: slides ${lost.join(',')}`)
          const found = newProblems(before, await validatePptx(saved.bytes))
          if (!found.length) continue
          invalid.push(`${file}: ${found.length}`)
          problems += found.length
          for (const p of found) {
            const key = p.message.replace(/'[^']*'/g, "'…'").slice(0, 160)
            messages.set(key, (messages.get(key) ?? 0) + 1)
          }
        } catch (error) {
          failures.push(`${file}: ${(error as Error).message}`)
        }
      }
      if (process.env.CORPUS_EDIT_REPORT)
        writeFileSync(
          process.env.CORPUS_EDIT_REPORT,
          JSON.stringify(
            {
              decks: files.length,
              invalidDecks: invalid.length,
              problems,
              skipped,
              failures,
              invalid,
              changedContent,
              messages: Object.fromEntries([...messages].sort((a, b) => b[1] - a[1])),
            },
            null,
            2,
          ),
        )
      expect(failures).toEqual([])
      expect(invalid).toEqual([])
      expect(changedContent).toEqual([])
    },
  )
})
