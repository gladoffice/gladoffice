// SPDX-License-Identifier: MIT
// Random edits on real templates, then five other templates in turn and back, saved and opened
// again after each: what the person made is there once, on one page more at most
// (docs/spec/template-semantics.md, Keeping content, Samples, Nothing is lost).
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { mulberry32 } from '@gladoffice/artboard/animation/random'
import { parseGladOfficeFile, serializeDoc } from '@gladoffice/artboard/export/gladoffice-file'
import { keepContent } from '@gladoffice/artboard/keep/apply'
import { estimateMeasurer } from '@gladoffice/artboard/keep/fit'
import type { ArtboardDocument, CanvasElement, Page, Template } from '@gladoffice/artboard/types'
import * as make from '@gladoffice/artboard/utils/factory'
import { createTable } from '@gladoffice/artboard/utils/table'
import { keepInTemplate } from '@gladoffice/artboard/utils/take-template'
import { resolveStyle, restyle } from '@gladoffice/stylepick/engine/resolve'
import { applyTranslation } from '../scripts/translations-core.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const names = readdirSync(join(root, 'templates'))
  .filter((n) => n.endsWith('.json'))
  .map((n) => n.slice(0, -5))
  .sort()
const read = (...path: string[]) => JSON.parse(readFileSync(join(root, ...path), 'utf8'))
const picture = (name: string) => `data:image/webp;base64,${Buffer.from(name).toString('base64')}`

function each(pages: Page[], fn: (el: CanvasElement) => void) {
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      fn(el)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of pages) walk(page.elements)
}

/** the template in the language, its pictures named and in the document, as the app loads it */
function load(id: string, lang: string): Template {
  let t = read('templates', `${id}.json`) as Template
  if (lang !== 'en' && existsSync(join(root, 'translations', lang, `${id}.json`)))
    t = (applyTranslation(t, read('translations', lang, `${id}.json`), lang) ?? t) as Template
  t.pages = t.pages.slice(0, 4)
  each(t.pages, (el) => {
    if (el.type === 'image' && el.src.startsWith('asset:')) {
      el.picture = el.pictureOrigin = el.src.slice(6)
      el.src = picture(el.picture)
    }
    if (el.type === 'shape' && el.fillImage) el.fillImage.src = picture('fill')
  })
  for (const page of t.pages) delete page.backgroundImage
  return t
}

const STYLES = ['risograph', 'bauhaus', 'art-deco', 'swiss', 'memphis']

const reopen = (d: ArtboardDocument) => parseGladOfficeFile(serializeDoc(d))
function apply(d: ArtboardDocument, t: Template): ArtboardDocument {
  const spill = d.kind !== 'deck'
  const { pages } = keepContent(d, t, { measurer: estimateMeasurer, spill })
  const next = structuredClone(d)
  keepInTemplate(next, pages, t.id)
  return reopen(next)
}

/** a mark of its own on links, fields, cells, charts and videos: the template's and new ones */
function mark(d: ArtboardDocument, random: () => number): string[] {
  const marks: string[] = []
  const next = () => `R${marks.push(`R${marks.length}r`) - 1}r`
  const s = Math.min(d.width, d.height)
  const at = () => ({ x: random() * s * 0.6, y: random() * s * 0.6 })
  const { children: _, ...plain } = make.createGroup({ width: s * 0.3, height: s * 0.2 })
  const media = { type: 'media', kind: 'video', mimeType: 'video/mp4' } as const
  const video = () => ({ ...plain, ...media, id: `v${next()}`, src: 'data:video/mp4;base64,AA==' })
  const visit = (els: CanvasElement[]) => {
    for (const [i, el] of els.entries()) {
      if (el.hidden) continue
      if (el.type === 'group') visit(el.children)
      if (random() < 0.7) continue
      if (el.type === 'text' && el.role && !el.footer && /^\S+ [^\n]+$/.test(el.text)) {
        const [first, ...rest] = el.text.split(' ')
        const link = { text: rest.join(' '), href: `https://x.example/${next()}` }
        el.paragraphs = [{ runs: [{ text: `${first} ` }, link] }]
      } else if (el.type === 'form') el.placeholder = next()
      else if (el.type === 'table') el.rows[0]!.cells[0] = { text: next() }
      else if (el.type === 'chart') el.chart.categories[0] = next()
      else if (el.type === 'image' && el.role === 'picture' && !el.src.includes('bWluZ')) {
        const { x, y, width, height } = el
        els[i] = { ...video(), role: 'picture', x, y, width, height }
      }
    }
  }
  for (const page of d.pages) {
    visit(page.elements)
    const table = createTable({ rows: 2, cols: 2, ...at(), width: s * 0.3, height: s * 0.1 })
    const series = [{ name: 'S', values: [1, 2] }]
    const chart = { type: 'column', legend: 'none', series } as const
    const extra: (() => CanvasElement)[] = [
      () => ({ ...video(), ...at() }),
      () => ({ ...table, rows: [{ ...table.rows[0]!, cells: [{ text: next() }, { text: '' }] }] }),
      () => ({
        ...plain,
        ...at(),
        id: `c${next()}`,
        type: 'chart',
        chart: { ...chart, categories: [next(), 'B'] },
      }),
      () => make.createFormControl('text', { ...at(), label: next() }),
    ]
    for (const add of extra) if (random() < 0.15) page.elements.push(add())
  }
  return marks
}

/** changes about half of the texts, some pictures, and draws on the pages */
function edit(d: ArtboardDocument, random: () => number) {
  const own = { words: [] as string[], drawings: [] as string[], pictures: [] as string[] }
  const word = () => `Q${own.words.push(`Q${own.words.length}q`) - 1}q`
  each(d.pages, (el) => {
    if (el.hidden || random() < 0.5) return
    if (el.type === 'text' && el.role && el.role !== 'blank' && !el.footer && el.text.trim()) {
      el.text = `${word()} ${el.text}`
      delete el.paragraphs
    } else if (el.type === 'image' && el.role === 'picture' && !el.generated && random() < 0.3) {
      own.pictures.push((el.src = picture(`mine ${own.pictures.length}`)))
      delete el.picture
      delete el.pictureOrigin
    }
  })
  for (const page of d.pages) {
    const s = Math.min(d.width, d.height)
    const at = () => ({ x: random() * s * 0.6, y: random() * s * 0.6 })
    const box = make.createShape({ ...at(), width: s * 0.3, height: s * 0.1, fill: '#224466' })
    const label = { x: box.x + 9, y: box.y + 9, width: box.width - 18, height: 30, fontSize: 20 }
    const line = make.createLine({ ...at(), width: s * 0.2, height: 4 })
    const group = make.createGroup({
      ...at(),
      width: s * 0.2,
      height: s * 0.1,
      rotation: 12,
      children: [make.createShape({ x: 0, y: 0, width: s * 0.2, height: s * 0.1 })],
    })
    const drawn = [box, line, group].filter(() => random() < 0.4)
    own.drawings.push(...drawn.map((el) => el.id))
    page.elements.push(...drawn)
    if (drawn.includes(box)) page.elements.push(make.createText({ ...label, text: word() }))
    if (random() < 0.3)
      page.elements.push(make.createText({ ...at(), width: s * 0.3, text: `${word()} my note` }))
  }
  return own
}

const CATEGORIES = ['poster', 'presentation', 'website', 'mobile-app', 'resume']

describe('the person’s own through real templates', () => {
  it.each(
    CATEGORIES.flatMap((category, i) =>
      ['en', 'fr', 'zh'].map((lang, j) => ({ category, lang, seed: 10 * i + j + 1 })),
    ),
  )(
    '$category in $lang: nothing is lost, doubled or spread over pages',
    (run) => {
      const random = mulberry32(run.seed)
      const all = names.filter((n) => n.startsWith(`${run.category}-`))
      const pick = () => all[Math.floor(random() * all.length)]!
      const first = pick()
      let d = make.docFromTemplate(load(first, run.lang))
      // left alone, the document is the next template
      const next = load(pick(), run.lang)
      const fresh = reopen(make.docFromTemplate(next))
      const taken = apply(reopen(d), { ...next, width: d.width, height: d.height })
      expect(taken.pages.map((p) => p.elements.length)).toEqual(
        fresh.pages.map((p) => p.elements.length),
      )

      const own = edit(d, random)
      const marks = mark(d, random)
      d = reopen(d)
      const pages = d.pages.length
      for (const id of [pick(), pick(), pick(), pick(), pick(), first]) {
        const style = STYLES[Math.floor(random() * 2 * STYLES.length)]
        if (style) d = reopen(restyle(d, resolveStyle(style)).doc)
        d = apply(d, load(id, run.lang))
        const where = `${first} in ${id}`
        const texts: string[] = []
        const ids = new Map<string, number>()
        const pictures: string[] = []
        each(d.pages, (el) => {
          ids.set(el.id, (ids.get(el.id) ?? 0) + 1)
          if (el.type === 'text') texts.push(el.text)
          if (el.type === 'image') pictures.push(el.src)
        })
        // a design's shadow of a title says the same words
        const said = [...new Set(texts)].join('\n')
        for (const w of own.words) expect(said.split(w), `${w}: ${where}`).toHaveLength(2)
        for (const el of own.drawings) expect(ids.get(el), `drawing: ${where}`).toBe(1)
        for (const src of own.pictures)
          expect(
            pictures.filter((s) => s === src),
            `picture: ${where}`,
          ).toHaveLength(1)
        const all = JSON.stringify(d.pages)
        expect(
          marks.filter((m) => !all.includes(m)),
          `links, fields, cells, charts, videos: ${where}`,
        ).toEqual([])
        expect(Math.max(...ids.values()), `ids once: ${where}`).toBe(1)
        expect(d.pages.length, where).toBeLessThanOrEqual(2 * pages)
        expect(d.pages.map((p) => p.notes ?? '').join(), where).not.toMatch(/Q\d+q/)
      }
    },
    60_000,
  )
})
