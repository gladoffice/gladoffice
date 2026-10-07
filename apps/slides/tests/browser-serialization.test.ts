// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createBlankPptx, openPptx, getSlideNotes, setSlideNotes } from '@gladoffice/pptx-engine'
import { PresentationSerializer } from '../src/web/serialize-session'

const create = async () => {
  const bytes = await createBlankPptx()
  const opened = await openPptx(bytes)
  const serializer = new PresentationSerializer({
    id: 'test-deck',
    name: 'test.pptx',
    bytes,
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    lastModified: 1,
  })
  return { bytes, opened, serializer }
}

describe('browser presentation serialization', () => {
  it('preserves every original ZIP byte when the document is untouched', async () => {
    const { bytes, opened, serializer } = await create()
    expect((await serializer.serialize(opened)).bytes).toEqual(bytes)
  })
  it('exports a reverted deck after save then undo to a clean snapshot', async () => {
    const { opened, serializer } = await create()
    const slides = structuredClone(opened.deck.slides)
    const entries = new Map(opened.archive.entries)
    setSlideNotes(opened, 0, 'This edit will be undone')
    serializer.markChanged()
    const first = await serializer.serialize(opened)
    const firstOpen = await openPptx(first.bytes)
    expect(getSlideNotes(firstOpen.archive, firstOpen.deck.slides[0]!.path)).toBe(
      'This edit will be undone',
    )
    opened.deck.slides = slides
    opened.archive.entries.clear()
    for (const [name, value] of entries) opened.archive.entries.set(name, value)
    serializer.markChanged()
    const reverted = await openPptx((await serializer.serialize(opened)).bytes)
    expect(getSlideNotes(reverted.archive, reverted.deck.slides[0]!.path)).toBe('')
  })
  it('keeps edits made after one serialization for the next save', async () => {
    const { opened, serializer } = await create()
    setSlideNotes(opened, 0, 'First')
    serializer.markChanged()
    await serializer.serialize(opened)
    setSlideNotes(opened, 0, 'Second')
    serializer.markChanged()
    const result = await openPptx((await serializer.serialize(opened)).bytes)
    expect(getSlideNotes(result.archive, result.deck.slides[0]!.path)).toBe('Second')
  })
})
