// SPDX-License-Identifier: Apache-2.0
// A picture's pixelated flag in the file and the SVG export (docs/spec/editors/design-styles.md,
// Pixel-art pictures).
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import type { ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { gladSchema } from './glad-schema'
import { newNotes } from './glad-files'
import { readGlad, writeGlad } from './glad-package'
import { pageToSvg } from './svg'
import { packageOf } from '../../tests/glad-package-of'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const ID = 'https://gladoffice.com/schema/glad.json'

/** an image element in the file's shape */
const imageOf = (extra: Record<string, unknown>) => ({
  id: 'i',
  type: 'image',
  x: 0,
  y: 0,
  width: 64,
  height: 64,
  src: PNG,
  ...extra,
})
const fileOf = (extra: Record<string, unknown>) => ({
  schema: 6,
  name: 'Sprites',
  width: 800,
  height: 600,
  pages: [{ id: 'p', elements: [imageOf(extra)] }],
})

describe('pixelated pictures in the file', () => {
  it('a pixelated picture round-trips through .glad and the schema accepts it only as a boolean', async () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements = [
      createImage({ id: 'sprite', src: PNG, pixelated: true }),
      createImage({ id: 'photo', src: PNG }),
    ]
    const back = await readGlad(await writeGlad(doc))
    const [sprite, photo] = back.pages[0]!.elements as ImageElement[]
    expect(sprite!.pixelated).toBe(true)
    expect(photo!.pixelated).toBeUndefined()

    const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
    ajv.addSchema(gladSchema(ID))
    const page = ajv.compile({ $ref: `${ID}#/$defs/page` })
    expect(page({ id: 'p', elements: [imageOf({ pixelated: true })] })).toBe(true)
    expect(page({ id: 'p', elements: [imageOf({ pixelated: false })] })).toBe(true)
    expect(page({ id: 'p', elements: [imageOf({ pixelated: 'yes' })] })).toBe(false)

    // the reader drops a value that is not a boolean, and says so
    const notes = newNotes()
    const read = await readGlad(packageOf(fileOf({ pixelated: 'yes' })), notes)
    expect((read.pages[0]!.elements[0] as ImageElement).pixelated).toBeUndefined()
    expect(notes.resets).not.toEqual([])
  })

  it('the SVG export writes image-rendering only for a pixelated picture', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements = [createImage({ id: 'photo', src: PNG })]
    expect(pageToSvg(doc, 0)).not.toContain('image-rendering')
    doc.pages[0]!.elements = [createImage({ id: 'sprite', src: PNG, pixelated: true })]
    expect(pageToSvg(doc, 0)).toMatch(/<image [^>]*style="image-rendering:pixelated"/)
  })
})
