// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Engine: a paragraph the editor regenerates keeps its w14:paraId, so a
// .gladdoc block (and a comment anchor, a tool's reference) survives an edit.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'
const para = (id: string, text: string) =>
  `<w:p w14:paraId="${id}"><w:r><w:t>${text}</w:t></w:r></w:p>`
const BODY = para('1A2B3C4D', 'first') + para('2B3C4D5E', 'second')

async function paraIds(bytes: Uint8Array): Promise<string[]> {
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  return [...xml.matchAll(/<w:p\b[^>]*?w14:paraId="([0-9A-F]{8})"/g)].map((m) => m[1]!)
}

const edited = (text: string, docxIndex: number) => ({
  kind: 'generated' as const,
  docxIndex,
  block: { type: 'paragraph' as const, runs: [{ text }] },
})

describe('w14:paraId', () => {
  it('an edited paragraph keeps its w14:paraId', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, docRootExtraAttrs: W14 }))
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('second, edited', 1),
    ])
    expect(await paraIds(saved)).toEqual(['1A2B3C4D', '2B3C4D5E'])
  })

  it('a paragraph split in two keeps the id once, and a part without w14 gets none', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, docRootExtraAttrs: W14 }))
    const split = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('sec', 1),
      edited('ond', 1),
    ])
    expect(await paraIds(split)).toEqual(['1A2B3C4D', '2B3C4D5E'])
    const plain = await parseDocx(await buildDocx({ bodyXml: BODY }))
    const saved = await saveDocx(plain, [
      { kind: 'original', docxIndex: 0 },
      edited('second, edited', 1),
    ])
    expect(await paraIds(saved)).toEqual(['1A2B3C4D'])
  })
})
