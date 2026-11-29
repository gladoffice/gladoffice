// SPDX-License-Identifier: Apache-2.0
// The seven original drawn kinds export to PowerPoint byte for byte as they did before
// the layered kinds came: one freeform `p:sp` each (docs/spec/editors.md, Drawn and
// compound lines). The hashes in fixtures/drawn-golden.json were taken from the code
// before that change; regenerate them only for an intended change: GOLDEN_UPDATE=1.
// Updated 2026-11-02: the rounded rectangle saves as roundRect adj 12000 with circular
// corners (docs/spec/editors.md, Rounded corners stay circular), so its outline changed.
// Updated 2026-11-29: all seven hashes, because the one slide holds a circle, which the
// library now writes as two half circles (docs/spec/editors/design-editing.md, A small
// circle still draws; f2639624fa); the kinds' own output is unchanged: with the old circle
// path the old hashes come out again.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createDocument, createLine, createShape } from '@gladoffice/artboard/model'
import { strFromU8, unzipSync } from 'fflate'
import { exportPptx } from '../src/index'

const FILE = fileURLToPath(new URL('./fixtures/drawn-golden.json', import.meta.url))
const OLD_KINDS = ['hand-drawn', 'yarn', 'stitch', 'chalk', 'woodcut', 'brush', 'crayon'] as const

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 24)

async function slideXml(kind: (typeof OLD_KINDS)[number]): Promise<string> {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Golden' })
  doc.pages[0]!.elements.push(
    createLine({ id: 'l0', x: 100, y: 100, width: 800, strokeWidth: 4, strokeKind: kind }),
    createLine({
      id: 'l37',
      x: 100,
      y: 400,
      width: 600,
      stroke: '#aa3300',
      strokeWidth: 9,
      strokeKind: kind,
      rotation: 37,
      startCap: 'circle',
      endCap: 'triangle',
      strokeStyle: 'dashed',
      strokeCompound: 'dbl',
    }),
    createLine({ id: 'thin', x: 100, y: 900, width: 700, strokeWidth: 1.5, strokeKind: kind }),
    createShape({
      id: 's',
      shapeId: 'rounded-rect',
      x: 1000,
      y: 200,
      width: 600,
      height: 400,
      fill: '#ffeecc',
      stroke: '#223344',
      strokeWidth: 6,
      strokeKind: kind,
      rotation: 37,
      flipH: true,
    }),
    createShape({
      id: 'e',
      shapeId: 'circle',
      x: 1000,
      y: 700,
      width: 400,
      height: 300,
      stroke: '#336699',
      strokeWidth: 12,
      strokeKind: kind,
      strokeStyle: 'dotted',
      flipV: true,
    }),
  )
  const { bytes } = await exportPptx(doc)
  // creation ids are random GUIDs
  return strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!).replace(
    /<a16:creationId [^>]*\/>/g,
    '',
  )
}

describe('drawn golden output in PowerPoint', () => {
  it('the seven original kinds export what they exported before layers', async () => {
    const now: Record<string, string> = {}
    for (const kind of OLD_KINDS) {
      const xml = await slideXml(kind)
      // a freeform per line, a group of shape and freeform per outline: never more
      expect(xml.match(/<p:grpSp>/g), kind).toHaveLength(2)
      now[kind] = sha(xml)
    }
    if (process.env.GOLDEN_UPDATE) writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`)
    expect(now).toEqual(JSON.parse(readFileSync(FILE, 'utf8')))
  })
})
