// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The poster is the code element's picture wherever the code does not run (docs/spec/code-layer.md, 7).
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { drawableDocument } from '../media/unknown-appearance'
import type { ArtboardDocument, CodeElement, MasterPage } from '../types'
import { createDocument } from '../utils/factory'
import { createCode } from './model'

const POSTER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const code = (id: string): CodeElement => ({
  ...createCode({ width: 400, height: 300 }),
  id,
  x: 100,
  y: 50,
  poster: POSTER,
})

function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1280, height: 720 })
  doc.pages[0]!.elements = [code('c1')]
  return doc
}

describe('the poster in static exports', () => {
  it('the SVG export shows a code element as its poster', async () => {
    const { exportSvg } = await import('../export/svg')
    const text = await (await exportSvg(deck(), [0])).text()
    const el = new DOMParser()
      .parseFromString(text, 'image/svg+xml')
      .querySelector('[data-el-id="c1"]')
    expect(el).not.toBeNull()
    expect(el!.outerHTML).toContain(POSTER.slice(-40))
  })

  it('the PowerPoint export shows a code element as its poster picture', async () => {
    const { toPptx } = await import('../export/pptx-file')
    const { bytes, lost } = await toPptx(deck())
    expect(lost).toEqual([])
    const files = unzipSync(bytes)
    const poster = [...dataUrlBytes(POSTER)].join()
    const pictures = Object.keys(files).filter((p) => p.startsWith('ppt/media/'))
    expect(pictures.filter((p) => [...files[p]!].join() === poster)).toHaveLength(1)
  })

  it('a code element on a master page becomes its poster in the drawn document', () => {
    const doc = deck()
    const master: MasterPage = {
      id: 'm1',
      name: 'Master',
      kind: 'master',
      page: { ...doc.pages[0]!, id: 'mp', elements: [code('cm')] },
    } as MasterPage
    doc.masters = [master]
    const drawn = drawableDocument(doc, 'Needs a newer GladOffice', 'Code')
    expect(drawn.masters![0]!.page.elements[0]).toMatchObject({
      type: 'image',
      id: 'cm',
      src: POSTER,
    })
    expect(drawn.pages[0]!.elements[0]).toMatchObject({ type: 'image', id: 'c1', src: POSTER })
  })
})
