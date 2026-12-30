// SPDX-License-Identifier: Apache-2.0
// Handouts (Word) from the Slides Export dialog (docs/spec/conversions.md, 7. Slides and Design).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { createDocument } from '../utils/factory'
import { exportHandouts } from './handouts'

// each wait for a painted frame, in order with the slides drawn
const steps = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/platform/yield-to-main', async (original) => ({
  ...(await original<object>()),
  nextPaint: async () => void steps.push('paint'),
}))

/** a 1 × 1 PNG */
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

describe('handouts', () => {
  it('handouts leave out a hidden slide and its notes, and the others keep their numbers', async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = [0, 1, 2].map((i) => ({
      ...structuredClone(doc.pages[0]!),
      id: `p${i}`,
      notes: `Notes ${i + 1}`,
      hidden: i === 1,
    }))
    const progress: [number, number][] = []
    const table = async (pages?: number[]) => {
      const blob = await exportHandouts(doc, {
        label: (n) => `Slide ${n}`,
        render: async () => new Blob([PNG], { type: 'image/png' }),
        onProgress: (done, total) => progress.push([done, total]),
        pages,
      })
      return strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['word/document.xml']!)
    }
    const xml = await table()
    expect(xml).toContain('Slide 3')
    expect(xml).toContain('Notes 3')
    expect(xml).not.toMatch(/Slide 2|Notes 2/)
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ])
    expect(await table([0, 1, 2])).toContain('Notes 2')
  }, 60_000)

  it('handouts hold one table row per slide with its picture and notes', async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.name = 'Quarterly review'
    doc.pages = [0, 1, 2].map((i) => ({ ...structuredClone(doc.pages[0]!), id: `p${i}` }))
    doc.pages[0]!.notes = 'Welcome everyone.\nIntroduce the team.'
    doc.pages[2]!.notes = 'Questions & <answers>'
    const rendered: { width: number; scale: number }[] = []
    const progress: number[] = []
    const blob = await exportHandouts(doc, {
      label: (n) => `Slide ${n}`,
      render: async (_page, width, _height, scale) => {
        rendered.push({ width, scale })
        return new Blob([PNG], { type: 'image/png' })
      },
      onProgress: (done) => progress.push(done),
    })
    expect(blob.type).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    // each thumbnail is 960 px wide
    expect(rendered).toEqual(Array(3).fill({ width: 1920, scale: 0.5 }))
    expect(progress).toEqual([1, 2, 3])
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const xml = strFromU8(files['word/document.xml']!)
    const table = xml.slice(xml.indexOf('<w:tbl>'), xml.lastIndexOf('</w:tbl>'))
    expect(table.match(/<w:tr[ >]/g)).toHaveLength(3)
    // two columns, the picture on the left
    expect(table.match(/<w:gridCol /g)).toHaveLength(2)
    expect(table.match(/<w:drawing>/g)).toHaveLength(3)
    expect(table.match(/<a:blip r:embed="rId\d+"/g)).toHaveLength(3)
    // each shows a picture the file holds (the same one three times is stored once)
    const rels = strFromU8(files['word/_rels/document.xml.rels']!)
    for (const [, id] of table.matchAll(/<a:blip r:embed="(rId\d+)"/g)) {
      const rel = rels.match(/<Relationship [^>]*>/g)!.find((tag) => tag.includes(`Id="${id}"`))
      const [, target] = /Target="([^"]+)"/.exec(rel ?? '') ?? []
      expect(files[`word/${target}`]).toEqual(PNG)
    }
    for (const text of [
      'Slide 1',
      'Slide 2',
      'Slide 3',
      'Welcome everyone.',
      'Introduce the team.',
    ])
      expect(table).toContain(text)
    expect(table).toContain('Questions &amp; &lt;answers&gt;')
    // the slide number sits above its picture, in the left cell
    const firstRow = table.slice(0, table.indexOf('</w:tr>'))
    const [left] = firstRow.split('</w:tc>')
    expect(left!.indexOf('Slide 1')).toBeLessThan(left!.indexOf('<w:drawing>'))
    expect(xml).toContain('Quarterly review')
    // the first import of the Word writer is slow on a loaded machine
  }, 120_000)

  it("each handout slide's progress paints before the next slide is drawn", async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages = [0, 1].map((i) => ({ ...structuredClone(doc.pages[0]!), id: `p${i}` }))
    steps.length = 0
    await exportHandouts(doc, {
      label: (n) => `Slide ${n}`,
      render: async () => {
        steps.push('draw')
        return new Blob([PNG], { type: 'image/png' })
      },
      onProgress: (done, total) => steps.push(`${done}/${total}`),
    })
    expect(steps).toEqual(['draw', '1/2', 'paint', 'draw', '2/2', 'paint'])
  })
})
