// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// What the template preview hands PageRenderer for a fly-through page (docs/spec/fly-through.md,
// 2.3; docs/spec/shell.md, Home › Templates › Preview).
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { expect, it, vi } from 'vitest'
import { createDocument, createPage, createShape, createText } from '../utils/factory'
import type { ArtboardDocument, Page, Template } from '../types'
import { loadFlyThroughKindWithArt } from './load-art'
import { pageShot, templateShot } from './shot'
import { flyThroughStill, shotTrack } from './still'

const { full, title, rasterizePageToDataUrl } = vi.hoisted(() => {
  const full = 'data:image/png;base64,ZnVsbA=='
  const title = 'data:image/png;base64,dGl0bGU='
  return {
    full,
    title,
    rasterizePageToDataUrl: vi.fn(async (page: Page) =>
      page.elements[1]?.opacity === 0 ? title : full,
    ),
  }
})
vi.mock('../export/rasterize', () => ({ rasterizePageToDataUrl }))

it("a fly-through template's preview page draws its fly-through still", () => {
  const section = (id: string, y: number) => ({
    ...createShape({ y }),
    id,
    role: 'section' as const,
  })
  // a website: each page's fly-through, at its first section, with the viewport as the frame
  const site = createDocument({ width: 1440, height: 900 })
  site.pages[0]!.elements = [section('hero', 0), section('end', 900)]
  site.pages[0]!.flyThrough = { kind: 'strip', stops: {} } as never
  const web = { ...site, category: 'website' } as unknown as Template
  expect(templateShot(web, 'site', web.pages[0]!)).toMatchObject({
    flyThrough: { kind: 'strip' },
    stops: [{ id: 'hero' }, { id: 'end' }],
    t: 0,
    mode: 'still',
    frame: { width: 1440, height: 900 },
  })
  // a deck: the template's fly-through, each slide at its stop; light for the small pictures
  const deck = { ...createDocument({ width: 1920, height: 1080 }), category: 'presentation' }
  deck.pages = [deck.pages[0]!, { ...deck.pages[0]!, id: 'two' }]
  ;(deck as { flyThrough?: unknown }).flyThrough = { kind: 'road', stops: {} }
  const slides = deck as unknown as Template
  expect(templateShot(slides, 'deck', slides.pages[1]!, true)).toMatchObject({
    flyThrough: { kind: 'road' },
    t: 1,
    light: true,
  })
  // a template without a fly-through: nothing
  expect(
    templateShot(
      { ...web, pages: [{ ...web.pages[0]!, flyThrough: undefined }] },
      'site',
      web.pages[0]!,
    ),
  ).toBeUndefined()
})

it("a camera stop's thumbnail shows the boards' slides; a website's still is the kind's alone", async () => {
  const frame = { width: 640, height: 360 }
  const camera = { ...createPage(), id: 'camera' }
  const board = {
    ...createPage(),
    id: 'board',
    elements: [createText({ role: 'title', text: 'Title' }), createText({ text: 'Body' })],
  }
  const deck: ArtboardDocument = {
    ...createDocument(frame),
    kind: 'deck',
    pages: [camera, board],
    flyThrough: { kind: 'canvas', stops: { camera: { camera: true }, board: { reveal: true } } },
  }
  const shot = pageShot(deck, camera, 'still', true)!
  const url = await flyThroughStill(shot, frame)
  expect(decodeURIComponent(url.slice(url.indexOf(',') + 1))).toContain(`href="${title}"`)
  expect(rasterizePageToDataUrl).toHaveBeenCalledOnce()
  expect(rasterizePageToDataUrl).toHaveBeenCalledWith(
    expect.objectContaining({
      background: 'transparent',
      backgroundImage: undefined,
      elements: [board.elements[0], expect.objectContaining({ opacity: 0 })],
    }),
    frame.width,
    frame.height,
    expect.objectContaining({ number: 2 }),
  )
  expect(await pageShot(deck, camera, 'edit')!.faces?.(1)).toBe(full)
  expect(await shot.faces?.(1)).toBe(title)
  expect(rasterizePageToDataUrl).toHaveBeenCalledTimes(2)
  const edited = { ...deck, pages: [camera, { ...board }] }
  expect(pageShot(edited, camera, 'still', true)!.faces).not.toBe(shot.faces)
  const noReveal = {
    ...deck,
    flyThrough: { kind: 'canvas' as const, stops: { camera: { camera: true as const } } },
  }
  const changed = pageShot(noReveal, camera, 'still', true)!
  expect(await changed.faces?.(1)).toBe(full)

  const { exportSvg } = await import('../export/svg')
  const exported = atob((await blobToDataUrl(await exportSvg(deck, [0]))).split(',')[1]!)
  const image = new DOMParser().parseFromString(exported, 'image/svg+xml').querySelector('image')
  expect(image?.getAttribute('href')).toBe(url)

  const sections = deck.pages.map(({ id }) => ({ ...createShape(), id, role: 'section' as const }))
  const page = { ...createPage(), elements: sections, flyThrough: deck.flyThrough }
  const site: ArtboardDocument = { ...deck, kind: 'site', pages: [page], flyThrough: undefined }
  const web = pageShot(site, page, 'still', true)!
  const kind = await loadFlyThroughKindWithArt(web.flyThrough.kind)
  expect(web.faces).toBeUndefined()
  expect(await flyThroughStill(web, frame)).toBe(
    await kind.still(web.flyThrough, shotTrack(web, frame), web.t, frame),
  )
})
