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
import { strFromU8, unzipSync } from 'fflate'
import {
  routeConnectors,
  type CanvasElement,
  type ImageElement,
  type Page,
} from '@gladoffice/artboard/model'
import { importPptx, savePptxOnto } from '../src/index'
import { digest } from './helpers/corpus-digest'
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

  it(
    'pptx corpus keeps every embedded object of a slide that was shown, moved, resized, duplicated or undone',
    { timeout: 0 },
    async () => {
      const lost: string[] = []
      let objects = 0
      for (const file of dirs.flatMap(decks)) {
        const bytes = new Uint8Array(readFileSync(file))
        const opened = await importPptx(bytes).catch(() => null)
        if (!opened) continue
        const { doc, source } = opened
        const was = embedded(bytes)
        objects += was.frames.length
        // the page draws metafiles, which Node cannot: any picture stands for them
        for (const page of doc.pages)
          eachElement(page.elements, (el) => {
            if (el.type === 'image' && !el.src) el.src = PIXEL
          })
        const snapshot = structuredClone(doc)
        for (const page of doc.pages) {
          show(page)
          page.notes = `${page.notes ?? ''} a note`
        }
        const save = async (step: string, edit?: (shown: typeof doc) => void) => {
          const shown = structuredClone(doc)
          edit?.(shown)
          const saved = await savePptxOnto(shown, { bytes, source, snapshot })
          const now = embedded(saved.bytes)
          const say = (what: string) => lost.push(`${file}: ${step}: ${what}`)
          for (const [name, part] of was.parts) if (now.parts.get(name) !== part) say(name)
          const named = saved.notice.filter((n) => n.kind === 'ole').length
          return { now, named, say }
        }
        const pictures = (shown: typeof doc, change: (el: ImageElement) => void) =>
          shown.pages.forEach((page) =>
            page.elements.forEach((el) => el.type === 'image' && !el.master && change(el)),
          )

        const shown = await save('shown')
        for (const [name, xml] of was.slides)
          if (shown.now.slides.get(name) !== xml) shown.say(name)
        if (shown.named) shown.say('a notice')

        const undone = await save('undone', (d) => {
          pictures(d, (el) => (el.x += 5))
          pictures(d, (el) => (el.x -= 5))
        })
        if (undone.now.frames.join() !== was.frames.join()) undone.say('frames')

        const moved = await save('moved and resized', (d) =>
          pictures(d, (el) => {
            el.x += 10
            el.width *= 1.25
            el.height *= 1.25
          }),
        )
        if (moved.now.frames.join() !== was.frames.join()) moved.say('frames')
        if (moved.named) moved.say('a notice')

        const copied = await save('copied', (d) =>
          d.pages.forEach((page) =>
            page.elements.push(
              ...page.elements
                .filter((el) => el.type === 'image' && !el.master)
                .map((el) => ({ ...structuredClone(el), id: `${el.id}-copy`, x: el.x + 20 })),
            ),
          ),
        )
        if (copied.now.frames.join() !== was.frames.join()) copied.say('frames')
        if (copied.named < was.single) copied.say('no notice')

        const twice = await save('slides duplicated', (d) => {
          d.pages = d.pages.flatMap((page) => {
            const ids = new Set([page.id])
            eachElement(page.elements, (el) => ids.add(el.id))
            const copy = JSON.stringify(page, (_key, v) => (ids.has(v) ? `${v}-copy` : v))
            return [page, JSON.parse(copy) as typeof page]
          })
        })
        if (twice.now.frames.length !== 2 * was.frames.length) twice.say('frames')
      }
      if (process.env.CORPUS_OBJECT_REPORT)
        writeFileSync(process.env.CORPUS_OBJECT_REPORT, JSON.stringify({ objects, lost }, null, 2))
      expect(lost).toEqual([])
    },
  )
})

const PIXEL = `data:image/png;base64,${readFileSync(join(import.meta.dirname, '../../../apps/web/public/icon-192.png')).toString('base64')}`

function eachElement(els: CanvasElement[], fn: (el: CanvasElement) => void) {
  for (const el of els) {
    fn(el)
    if (el.type === 'group') eachElement(el.children, fn)
  }
}

/** the canvas shows `page`: it stores the aspects and heights it measures */
function show(page: Page) {
  eachElement(page.elements, (el) => {
    if (el.type === 'image') el.naturalAspect = 1
    if (el.type === 'text' && el.autoHeight !== false) el.height += 3
  })
  routeConnectors(page)
}

/** a deck's slides, its embedded parts, and the frames of its embedded and linked objects,
 * without what a move writes to a frame; `single`: those in no group */
function embedded(bytes: Uint8Array) {
  const zip = unzipSync(bytes)
  const pick = (pattern: RegExp) =>
    new Map(
      Object.entries(zip)
        .filter(([name]) => pattern.test(name))
        .map(([name, data]) => [name, strFromU8(data, true)]),
    )
  const slides = pick(/^ppt\/slides\/[^/]+\.xml$/)
  const objects = (xml: string) =>
    [...xml.matchAll(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/g)]
      .map(([frame]) => frame)
      .filter((frame) => frame.includes('<p:oleObj'))
  const still = (frame: string) =>
    frame
      .replace(/<p:xfrm\b[\s\S]*?<\/p:xfrm>/, '')
      .replace(/<p:cNvPr\b[\s\S]*?<p:cNvGraphicFramePr/, '<p:cNvGraphicFramePr')
  return {
    slides,
    parts: pick(/^ppt\/embeddings\/./),
    frames: [...slides.values()].flatMap(objects).map(still),
    single: [...slides.values()].flatMap((xml) =>
      objects(xml.replace(/<p:grpSp>[\s\S]*<\/p:grpSp>/g, '')),
    ).length,
  }
}
