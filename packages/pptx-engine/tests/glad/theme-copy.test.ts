// SPDX-License-Identifier: Apache-2.0
// The first note gives a deck a notes master, whose theme is a copy of the deck's.
import { expect, it } from 'vitest'
import { createBlankPptx, openPptx, setSlideNotes } from '../../src/index'

it('the notes theme of a deck whose theme fills with pictures has those pictures', async () => {
  const opened = await openPptx(await createBlankPptx())
  const { archive } = opened
  const rels = new TextEncoder().encode(
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" ' +
      'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/paper.png"/></Relationships>',
  )
  archive.entries.set('ppt/theme/_rels/theme1.xml.rels', rels)
  setSlideNotes(opened, 0, 'Say hello')
  expect(archive.has('ppt/theme/theme2.xml')).toBe(true)
  expect(archive.readRels('ppt/theme/theme2.xml').get('rId1')?.target).toBe('../media/paper.png')
})
