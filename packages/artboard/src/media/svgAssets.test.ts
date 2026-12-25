// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// SVG assets as pictures (docs/spec/svg-editor.md, SVG assets).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createImage } from '../utils/factory'
import type { GroupElement, ImageElement } from '../types'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { svgArtworkOf } from './artwork'
import { placeSvgAsset } from './svgAssets'

// vitest runs in packages/artboard
const FILE = resolve(process.cwd(), '../../apps/svg/samples/files/svg-bouncing-ball.svg')
const markup = readFileSync(FILE, 'utf8')
const fetcher = (async () => new Response(markup)) as unknown as typeof fetch
const asset = { id: 'svg-bouncing-ball', name: 'Bouncing ball', url: 'https://x/ball.svg' }
const decoded = (src: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(src.split(',')[1]!), (c) => c.charCodeAt(0)))

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

it('an SVG asset is placed as a new svg picture with its own bytes', async () => {
  const id = await placeSvgAsset(asset, fetcher)
  const picture = findElement(editor.doc.pages[0]!, id) as ImageElement
  expect(picture).toMatchObject({ type: 'image', name: 'Bouncing ball' })
  expect(picture.src).toMatch(/^data:image\/svg\+xml;base64,/)
  expect(decoded(picture.src!)).toBe(markup)
  // an animated asset is an animated SVG Vector editor picture: it plays and exports as one
  expect(svgArtworkOf(picture.src!)).toEqual({ animated: true, sampled: true })
  expect(picture.width / picture.height).toBeCloseTo(picture.naturalAspect!, 1)
})

it('an SVG asset fills the selected placeholder', async () => {
  const frame = createImage({ src: '', width: 300, height: 300 })
  editor.addElements([frame])
  editor.select([frame.id])
  const pictures = () => editor.doc.pages[0]!.elements.length
  const before = pictures()
  expect(await placeSvgAsset(asset, fetcher)).toBe(frame.id)
  expect(pictures()).toBe(before)
  expect(decoded((findElement(editor.doc.pages[0]!, frame.id) as ImageElement).src!)).toBe(markup)
})

// a library asset (docs/spec/svg-asset-library.md, 11) goes in as native elements
const WALKER = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg'),
  'utf8',
)
const walker = { id: 'people-walker-jacket-flat-cut', name: 'Walker', url: 'https://x/w.svg' }
const walkerFetch = (async () => new Response(WALKER)) as unknown as typeof fetch

it('an editor-file SVG asset is still placed as a picture', async () => {
  const id = await placeSvgAsset(asset, fetcher)
  expect(findElement(editor.doc.pages[0]!, id)?.type).toBe('image')
})

it('a library asset is placed as one native group, centred, as one undo step', async () => {
  const steps = editor.past.length
  const id = await placeSvgAsset(walker, walkerFetch)
  const group = findElement(editor.doc.pages[0]!, id) as GroupElement
  expect(group).toMatchObject({ type: 'group', name: 'Walker' })
  expect(group.children.every((c) => c.type === 'group')).toBe(true)
  expect(editor.selection).toEqual([id])
  expect(editor.past.length).toBe(steps + 1)
  // centred on the page: a 1000 × 800 page with nothing scrolled
  expect(group.x + group.width / 2).toBeCloseTo(500, -1)
  expect(group.y + group.height / 2).toBeCloseTo(400, -1)
  editor.undo()
  expect(editor.doc.pages[0]!.elements).toHaveLength(0)
})

it('an asset fills the selected placeholder as one undo step', async () => {
  const frame = createImage({ src: '', x: 100, y: 50, width: 300, height: 600 })
  const after = createImage({ src: 'data:image/png;base64,AA', x: 0, y: 0 })
  editor.addElements([frame, after])
  editor.select([frame.id])
  const steps = editor.past.length
  const id = await placeSvgAsset(walker, walkerFetch)
  const elements = editor.doc.pages[0]!.elements
  // the group takes the frame's place in the stacking order
  expect(elements.map((e) => e.id)).toEqual([id, after.id])
  const group = elements[0] as GroupElement
  // fitted inside the frame's box (the drawing is narrower than its square viewBox)
  expect(group.x).toBeGreaterThanOrEqual(100)
  expect(group.x + group.width).toBeLessThanOrEqual(400)
  expect(group.y).toBeGreaterThanOrEqual(50)
  expect(group.y + group.height).toBeLessThanOrEqual(650)
  expect(editor.past.length).toBe(steps + 1)
  expect(editor.selection).toEqual([id])
  editor.undo()
  expect(editor.doc.pages[0]!.elements.map((e) => e.id)).toEqual([frame.id, after.id])
})

it('a dropped asset file goes in natively where it is dropped; another SVG does not', async () => {
  const { placeAssetFile } = await import('../components/canvas/placeholders')
  const file = new File([WALKER], 'walker.svg', { type: 'image/svg+xml' })
  expect(await placeAssetFile(file, { placeholderId: null, at: { x: 300, y: 200 } })).toBe(true)
  const group = editor.doc.pages[0]!.elements[0] as GroupElement
  expect(group.type).toBe('group')
  expect(group.x + group.width / 2).toBeCloseTo(300, -1)
  expect(group.y + group.height / 2).toBeCloseTo(200, -1)
  const plain = new File([markup], 'ball.svg', { type: 'image/svg+xml' })
  expect(await placeAssetFile(plain, { placeholderId: null })).toBe(false)
  expect(editor.doc.pages[0]!.elements).toHaveLength(1)
})

it('an asset that comes in while something is dragged is an undo step of its own', async () => {
  const { placeAssetFile } = await import('../components/canvas/placeholders')
  const dragged = createImage({ src: 'data:image/png;base64,AA', x: 0, y: 0 })
  const slot = createImage({ src: '', x: 500, y: 0, width: 300, height: 300 })
  const drop = { at: { x: 300, y: 200 }, placeholderId: null }
  for (const where of [drop, { placeholderId: slot.id }]) {
    editor.loadDoc(createDocument({ width: 1000, height: 800 }))
    editor.addElements([dragged, slot])
    const file = new File([WALKER], 'walker.svg', { type: 'image/svg+xml' })
    const move = (x: number) => editor.updateElements([dragged.id], { x })
    editor.beginGesture()
    move(20)
    await placeAssetFile(file, where)
    move(40)
    editor.endGesture()
    const state = () => {
      const { elements } = editor.doc.pages[0]!
      return [
        elements.find((e) => e.id === dragged.id)?.x,
        elements.some((e) => e.type === 'group'),
      ]
    }
    const states = [state()]
    for (let i = 0; i < 3; i++) states.push((editor.undo(), state()))
    expect(states).toEqual([
      [40, true],
      [20, true],
      [20, false],
      [0, false],
    ])
  }
})

// provenance (docs/spec/svg-asset-library.md, 13)
it('a library asset chosen from the source records its id and pack', async () => {
  const pack = 'svg-library-20261117s-06'
  const id = await placeSvgAsset({ ...walker, pack }, walkerFetch)
  const group = findElement(editor.doc.pages[0]!, id) as GroupElement
  expect(group).toMatchObject({ assetId: 'people-walker-jacket-flat-cut', assetPack: pack })
})

it('a dropped asset file records its id and no pack', async () => {
  const { placeAssetFile } = await import('../components/canvas/placeholders')
  const file = new File([WALKER], 'walker.svg', { type: 'image/svg+xml' })
  expect(await placeAssetFile(file, { placeholderId: null, at: { x: 300, y: 200 } })).toBe(true)
  const group = editor.doc.pages[0]!.elements[0] as GroupElement
  expect(group.assetId).toBe('people-walker-jacket-flat-cut')
  expect(group).not.toHaveProperty('assetPack')
})

it('a sample records its id and no pack', async () => {
  const id = await placeSvgAsset(asset, fetcher)
  const picture = findElement(editor.doc.pages[0]!, id) as ImageElement
  expect(picture.assetId).toBe('svg-bouncing-ball')
  expect(picture).not.toHaveProperty('assetPack')
  // into a placeholder too, in the same step
  const frame = createImage({ src: '', width: 300, height: 300 })
  editor.addElements([frame])
  editor.select([frame.id])
  const steps = editor.past.length
  await placeSvgAsset(asset, fetcher)
  expect((findElement(editor.doc.pages[0]!, frame.id) as ImageElement).assetId).toBe(
    'svg-bouncing-ball',
  )
  expect(editor.past.length).toBe(steps + 1)
})

it('provenance survives save and reopen, copy and paste', async () => {
  const pack = 'svg-library-20261117s-06'
  const id = await placeSvgAsset({ ...walker, pack }, walkerFetch)
  const reopened = parseGladOfficeFile(serializeDoc(editor.doc))
  const saved = findElement(reopened.pages[0]!, id) as GroupElement
  expect(saved).toMatchObject({ assetId: 'people-walker-jacket-flat-cut', assetPack: pack })
  editor.select([id])
  editor.copySelection()
  expect(editor.paste()).toBe(true)
  const copy = editor.doc.pages[0]!.elements.at(-1) as GroupElement
  expect(copy.id).not.toBe(id)
  expect(copy).toMatchObject({ assetId: 'people-walker-jacket-flat-cut', assetPack: pack })
})

it('a new picture source drops the provenance', async () => {
  const id = await placeSvgAsset(asset, fetcher)
  editor.setImageSource([id], 'data:image/png;base64,AA', 1)
  expect((findElement(editor.doc.pages[0]!, id) as ImageElement).assetId).toBeUndefined()
})
