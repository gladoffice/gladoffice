// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../../store/editorStore.svelte'
import { createDocument } from '../../../utils/factory'
import { hasLibrary, readLibraryAsset } from '../../../fly-through/strip/testing'
import { chooseTheme } from '../../../fly-through/strip/choose'

vi.mock('./library', () => ({
  readAsset: (id: string) => readLibraryAsset(id),
  libraryAssets: async () => [],
  searchPieces: async () => [],
}))

const { deleteItem, moveItem, placePiece, setGround, setHero, setTheme, stripOf } =
  await import('./actions')

const strip = () => stripOf(editor.doc, {})!

describe.skipIf(!hasLibrary)('the platformer panel edits', () => {
  beforeEach(async () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.flyThrough = await chooseTheme(undefined, 'meadow', readLibraryAsset)
    editor.loadDoc(doc)
  })

  it('places a dropped piece in the stop, centred on the pointer, as one undo step', async () => {
    const stop = editor.doc.pages[0]!.id
    const coin = await placePiece({}, stop, { role: 'coin' }, { x: 1400, y: 500 }, 1080)
    const block = await placePiece(
      {},
      stop,
      { role: 'block', asset: 'tiles-pf-block-metal-pixel' },
      { x: 1600, y: 900 },
      1080,
    )
    const items = strip().items!
    expect(items.map((i) => i.id)).toEqual([coin, block])
    // a coin keeps its height; a block dropped on the ground stands on it; 16 × 16 at scale 6
    expect(items[0]).toMatchObject({
      stop,
      role: 'coin',
      dx: 1400 - 48,
      y: Math.round(0.84 * 1080 - 500 - 48),
    })
    expect(items[1]!.y).toBeUndefined()
    // a library piece the fly-through did not hold is copied in
    expect(strip().assets!['tiles-pf-block-metal-pixel']).toMatch(/^<svg/)
    editor.undo()
    expect(strip().items!.map((i) => i.id)).toEqual([coin])
  })

  it('moves and deletes a placed item, and sets the ground line and the theme', async () => {
    const stop = editor.doc.pages[0]!.id
    const id = (await placePiece({}, stop, { role: 'coin' }, { x: 1000, y: 400 }, 1080))!
    const before = strip().items![0]!
    moveItem({}, id, 120, -30)
    expect(strip().items![0]).toMatchObject({ dx: before.dx + 120, y: before.y! + 30 })
    deleteItem({}, id)
    expect(strip().items).toEqual([])
    setGround({}, 0.7)
    expect(strip().ground).toBe(0.7)
    await setTheme({}, 'park')
    expect(strip().theme).toBe('park')
    expect(strip().hero!.asset).toBe('people-backpacker-flat-cut')
    editor.undo()
    expect(strip().theme).toBe('meadow')
  })

  it('the hero tiles pick a hero of the theme and None takes it out, one undo step each', async () => {
    const before = editor.past.length
    await setHero({}, 'people-pf-knight-teal-pixel')
    expect(strip().hero!.asset).toBe('people-pf-knight-teal-pixel')
    expect(strip().assets!['people-pf-knight-teal-pixel']).toMatch(/^<svg/)
    await setHero({}, null)
    // null: no hero, not the theme's default one
    expect(strip().hero).toBeNull()
    expect(editor.past.length).toBe(before + 2)
    editor.undo()
    expect(strip().hero!.asset).toBe('people-pf-knight-teal-pixel')
  })
})
