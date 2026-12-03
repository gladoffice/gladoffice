// SPDX-License-Identifier: Apache-2.0
// What a folder save asks the .glad format (docs/spec/gladdoc.md, Ownership): the entries the
// previous design uses, read with the real reader, and whether the folder as the save leaves
// it opens.
import { describe, expect, it } from 'vitest'
import { strToU8 } from 'fflate'
import { gladEntries, gladFolderFormat, gladListedEntries } from './glad-package'
import { createDocument, createImage } from '../utils/factory'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

async function design() {
  const doc = createDocument({ name: 'Poster', width: 100, height: 100 })
  doc.pages[0]!.elements.push(createImage({ src: PNG }))
  return gladEntries(doc)
}

describe('the .glad folder format', () => {
  it('a medium the design does not use is kept', async () => {
    const old = await design()
    const unused = 'media/0123456789abcdef.png'
    const listed = (await gladListedEntries(
      new Map(old).set(unused, new Uint8Array([1, 2, 3])).set('notes.txt', strToU8('mine')),
    ))!
    expect([...listed].sort()).toEqual([...old.keys()].sort())
  })

  it('a manifest its reader refuses owns nothing', async () => {
    for (const manifest of ['[]', '{}', 'not json'])
      expect(
        await gladListedEntries(new Map(await design()).set('document.json', strToU8(manifest))),
        manifest,
      ).toBeNull()
  })

  it('a kept file the reader would refuse, such as pages/notes.txt, refuses the save', async () => {
    const saved = await design()
    expect(await gladFolderFormat.refuses(saved)).toBeUndefined()
    saved.set('pages/notes.txt', strToU8('mine'))
    expect(await gladFolderFormat.refuses(saved)).toMatch(/pages\/notes\.txt/)
  })
})
