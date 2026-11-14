// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Linked tab (docs/spec/image-editor.md, Linked tab): a picture edited in its own tab
// comes back into the design or deck.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { openCanvasMenu } from '../components/canvas/contextMenu'
import { overlays } from '../components/overlays.svelte'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createImage } from '../utils/factory'
import type { ImageElement } from '../types'
import { svgArtworkOf, svgDataUrl } from './artwork'
import { linkHost } from './link-host'
import { openLinkedArtwork, openLinkedPicture } from './linked'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const bytes = (file: OfficeFile) => [...file.bytes]

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})
afterEach(() => {
  linkHost.openLinked = undefined
  overlays.menu = null
})

/** an SVG editor file: its drawing, and its project (tracks, bones) in the metadata */
const editorFile = (fill: string) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
  '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1" version="1">' +
  `{"nodes":{"r":{"fill":"${fill}","boneId":"hip"}},"tracks":[{"node":"r","property":"x"}],` +
  '"bones":{"hip":{"x":50,"y":50,"angle":15}},"duration":2000}</gladoffice:svg></metadata>' +
  `<rect width="10" height="10" fill="${fill}"><animate attributeName="x" dur="2s"/></rect></svg>`
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

it('Slides, Design and Website & App replace the linked picture as one undoable change', async () => {
  const picture = createImage({ src: PNG, name: 'Harbour', x: 40, cropScale: 1.5 })
  editor.addElements([picture])
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  const openLinked = vi.fn((file: OfficeFile, link: EditorLink) => void opened.push({ file, link }))
  await openLinkedPicture(openLinked, picture.id)
  expect(opened).toHaveLength(1)
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(file).toMatchObject({ name: 'Harbour.png', mimeType: 'image/png' })
  expect(bytes(file)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect(link.label).toBe('Harbour.png')
  expect(link.unsaved).toBeFalsy()

  // the host was edited meanwhile, on another page: Save replaces the picture as it is then
  editor.updateElements([picture.id], { x: 90 })
  editor.addPage()
  const steps = editor.past.length
  const saved: OfficeFile = { ...file, bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }
  expect(await link.save(saved)).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  const now = findElement(editor.doc.pages[0]!, picture.id) as ImageElement
  expect(now.src).toBe('data:image/png;base64,AQID')
  // same element, its frame and crop kept
  expect(now).toMatchObject({ x: 90, cropScale: 1.5 })
  editor.undo()
  expect((findElement(editor.doc.pages[0]!, picture.id) as ImageElement).src).toBe(PNG)

  // the picture is gone: 'gone'; undoing the deletion makes Save work again
  editor.setPageIndex(0)
  editor.deleteElements([picture.id])
  expect(await link.save(saved)).toBe('gone')
  editor.undo()
  expect(await link.save(saved)).toBe('saved')

  // from the modal: its picture, with its unsaved changes
  const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' })
  await openLinkedPicture(openLinked, picture.id, { blob, unsaved: true })
  expect(opened[1]!.file).toMatchObject({ name: 'Harbour.jpg', mimeType: 'image/jpeg' })
  expect(opened[1]!.link.unsaved).toBe(true)
})

it('an SVG editor picture opens in a linked tab as its own svg file', async () => {
  const markup = editorFile('#c00')
  const picture = createImage({ src: svgDataUrl(markup), name: 'Mascot' })
  editor.addElements([picture])
  const openLinked = vi.fn<(file: OfficeFile, link: EditorLink) => void>()
  await openLinkedArtwork(openLinked, picture.id)
  expect(openLinked).toHaveBeenCalledTimes(1)
  const [file, link] = openLinked.mock.calls[0]!
  // no rasterising: the file's own bytes, type and an .svg name
  expect(file).toMatchObject({ name: 'Mascot.svg', mimeType: 'image/svg+xml' })
  expect(text(file.bytes)).toBe(markup)
  expect(link.label).toBe('Mascot.svg')
  expect(link.unsaved).toBeFalsy()
})

it('a plain svg picture opens in a linked tab as its own svg file', async () => {
  const markup =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20"/></svg>'
  const picture = createImage({ src: svgDataUrl(markup), name: 'Bell' })
  editor.addElements([picture])
  const openLinked = vi.fn<(file: OfficeFile, link: EditorLink) => void>()
  await openLinkedArtwork(openLinked, picture.id)
  const [file, link] = openLinked.mock.calls[0]!
  expect(file).toMatchObject({ name: 'Bell.svg', mimeType: 'image/svg+xml' })
  expect(text(file.bytes)).toBe(markup)
  // Save writes the editor's file back, as for an SVG Vector editor picture
  const saved = editorFile('#0a0')
  expect(await link.save({ ...file, bytes: new TextEncoder().encode(saved) })).toBe('saved')
  expect((findElement(editor.doc.pages[0]!, picture.id) as ImageElement).src).toBe(
    svgDataUrl(saved),
  )
})

it('saving the linked svg replaces the picture as one undoable change and keeps its tracks and bones', async () => {
  const before = svgDataUrl(editorFile('#c00'))
  const picture = createImage({ src: before, name: 'Mascot', x: 40 })
  editor.addElements([picture])
  const openLinked = vi.fn<(file: OfficeFile, link: EditorLink) => void>()
  await openLinkedArtwork(openLinked, picture.id)
  const [file, link] = openLinked.mock.calls[0]!

  // the host was edited meanwhile: Save replaces the picture as it is then
  editor.updateElements([picture.id], { x: 90 })
  const steps = editor.past.length
  const markup = editorFile('#0a0')
  const saved: OfficeFile = { ...file, bytes: new TextEncoder().encode(markup) }
  expect(await link.save(saved)).toBe('saved')
  expect(editor.past.length).toBe(steps + 1)
  const now = findElement(editor.doc.pages[0]!, picture.id) as ImageElement
  expect(now).toMatchObject({ x: 90 })
  expect(now.src).toBe(svgDataUrl(markup))
  expect(svgArtworkOf(now.src!)).toEqual({ animated: true, sampled: true })
  // opened again, the file is the saved one byte for byte: tracks and bones kept
  await openLinkedArtwork(openLinked, picture.id)
  expect(text(openLinked.mock.calls[1]![0].bytes)).toBe(markup)
  editor.undo()
  expect((findElement(editor.doc.pages[0]!, picture.id) as ImageElement).src).toBe(before)

  // the picture is gone: 'gone'
  editor.deleteElements([picture.id])
  expect(await link.save(saved)).toBe('gone')
})

it('the menu offers Edit in the SVG Vector editor on every svg picture with linked tabs', async () => {
  const entry = (id: string) => {
    editor.select([id])
    openCanvasMenu(10, 10, id)
    return overlays.menu!.items.find(
      (item) =>
        typeof item === 'object' &&
        'label' in item &&
        item.label === 'Edit in the SVG Vector editor',
    ) as { onClick: () => void } | undefined
  }
  const artwork = createImage({ src: svgDataUrl(editorFile('#c00')), name: 'Mascot' })
  const plainSvg = createImage({
    src: svgDataUrl('<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>'),
  })
  const png = createImage({ src: PNG })
  editor.addElements([artwork, plainSvg, png])
  // without linked tabs, no entry
  expect(entry(artwork.id)).toBeUndefined()

  const openLinked = vi.fn()
  linkHost.openLinked = openLinked
  expect(entry(plainSvg.id)).toBeDefined()
  expect(entry(png.id)).toBeUndefined()
  expect(overlays.menu!.items).toContainEqual(
    expect.objectContaining({ label: 'Edit image in a new tab' }),
  )
  editor.updateElements([artwork.id], { locked: true })
  expect(entry(artwork.id)).toBeUndefined()
  editor.updateElements([artwork.id], { locked: false })
  entry(artwork.id)!.onClick()
  await vi.waitFor(() => expect(openLinked).toHaveBeenCalledTimes(1))
  expect(openLinked.mock.calls[0]![0]).toMatchObject({
    name: 'Mascot.svg',
    mimeType: 'image/svg+xml',
  })
  // with SVG off (docs/spec/svg-editor.md, Feature switch), no entry; the picture still edits
  editor.select([artwork.id])
  openCanvasMenu(10, 10, artwork.id, { withSvg: false })
  const labels = overlays.menu!.items.map((item) =>
    typeof item === 'object' && 'label' in item ? item.label : undefined,
  )
  expect(labels).not.toContain('Edit in the SVG Vector editor')
  expect(labels).toContain('Edit image in a new tab')
})
