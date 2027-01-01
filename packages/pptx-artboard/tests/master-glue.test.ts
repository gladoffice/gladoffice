// SPDX-License-Identifier: Apache-2.0
// Joined shapes and diagrams on a master or layout, saved onto the file
// (docs/spec/pptx-mapping.md, Masters and layouts).
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createLine,
  createPage,
  createShape,
  propagateMasters,
  smartArt,
  type ArtboardDocument,
  type GroupElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const joined = (glued: boolean): GroupElement => {
  const [a, b] = [0, 300].map((x) => createShape({ x, y: 0, width: 100, height: 100 }))
  const line = createLine({ x: 100, y: 49, width: 200, height: 2 })
  if (glued)
    line.connector = {
      kind: 'straight',
      start: { id: a!.id, site: 3 },
      end: { id: b!.id, site: 1 },
    }
  return {
    ...{ id: 'joined', type: 'group', x: 200, y: 200, width: 400, height: 100 },
    ...{ rotation: 0, opacity: 1, children: [a!, b!, line] },
  }
}
const GRAPHICS: Record<string, () => GroupElement> = {
  'loose shapes': () => joined(false),
  'joined shapes': () => joined(true),
  'a flowchart': () => ({ ...smartArt('flowchart-down', 600, 400, 'A\nB'), x: 200, y: 200 }),
}

/** what slide 1 shows: the master's or its own */
async function shown(bytes: Uint8Array) {
  const { doc } = await importPptx(bytes)
  return doc.pages[0]!.elements.map((e) => (e.master ? 'master' : 'own')).join()
}
const hides = (bytes: Uint8Array) =>
  strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!).includes('showMasterSp="0"')

describe('joined shapes on a master', () => {
  for (const kind of ['master', 'layout'] as const)
    for (const [name, make] of Object.entries(GRAPHICS))
      it(`${name} put on a ${kind} are shown once on its slides, after a second save too`, async () => {
        const made = createDocument({ width: 1920, height: 1080, name: 'Joined' })
        const page = createPage()
        page.elements.push(createShape({ x: 900, y: 700, width: 100, height: 100 }))
        made.pages = [page]
        const { bytes } = await exportPptx(made)
        const { doc, source } = await importPptx(bytes)
        let base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
        const change = async (edit: (on: ArtboardDocument['pages'][number]) => void) => {
          const before = structuredClone(doc.masters!)
          const on = doc.masters!.find(
            (m) => m.kind === kind && (kind === 'master' || m.layout === doc.pages[0]!.layout),
          )!
          edit(on.page)
          propagateMasters(doc, before)
          const saved = await savePptxOnto(doc, base)
          base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
          return [await shown(saved.bytes), hides(saved.bytes)]
        }
        expect(await change((on) => on.elements.push(make()))).toEqual(['master,own', false])
        const moved = (on: ArtboardDocument['pages'][number]) => {
          on.elements.find((e) => e.type === 'group')!.x += 40
        }
        expect(await change(moved)).toEqual(['master,own', false])
      })
})
