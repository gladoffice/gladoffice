// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fileKind } from '../src/file-kind'
import { fromTemplate, isTemplate } from '../src/templates'

const blank = new Uint8Array(readFileSync(resolve(__dirname, '../../../fixtures/blank/blank.pptx')))
const PRESENTATION = 'presentationml.presentation.main+xml'
const TEMPLATE = 'presentationml.template.main+xml'

/** blank.pptx with its main part declared as a template */
function potx(): Uint8Array {
  const parts = unzipSync(blank)
  parts['[Content_Types].xml'] = strToU8(
    strFromU8(parts['[Content_Types].xml']!).replace(PRESENTATION, TEMPLATE),
  )
  return zipSync(parts)
}

describe('templates open as new documents', () => {
  it('a .potx becomes an unnamed-looking .pptx with a presentation content type', async () => {
    expect(isTemplate('Brand.POTX')).toBe(true)
    expect(isTemplate('Deck.pptx')).toBe(false)
    const file = { id: 'a', name: 'Brand.potx', bytes: potx(), mimeType: '', lastModified: 1 }
    const doc = await fromTemplate(file)
    expect(doc.name).toBe('Brand.pptx')
    expect(doc.id).not.toBe('a')
    const types = strFromU8(unzipSync(doc.bytes)['[Content_Types].xml']!)
    expect(types).toContain(PRESENTATION)
    expect(types).not.toContain(TEMPLATE)
  })

  it('PowerPoint and Excel variants route to their editors', () => {
    for (const name of ['a.pptm', 'a.ppsx', 'a.potx']) expect(fileKind(name)).toBe('slides')
    for (const name of ['a.xltx', 'a.xltm']) expect(fileKind(name)).toBe('sheets')
  })
})
