// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// SVG assets as pictures (docs/spec/svg-editor.md, SVG assets).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createImage } from '../utils/factory'
import type { ImageElement } from '../types'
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
