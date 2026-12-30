// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A slot for the user's material on the canvas and in pictures of the page
// (docs/spec/video.md, 11, Slots).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { embedLiveContext } from '../../embed/preview.svelte'
import { SLOT_HINTS, STILL } from '../../media/playing.svelte'
import type { ImageElement } from '../../types'
import { createDocument, createImage } from '../../utils/factory'
import { editor } from '../../store/editorStore.svelte'
import ImageBody from './ImageBody.svelte'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
})

function draw(el: ImageElement, context?: Map<unknown, unknown>) {
  const target = document.body.appendChild(document.createElement('div'))
  apps.push(mount(ImageBody, { target, props: { el }, ...(context ? { context } : {}) }))
  flushSync()
  return target
}

describe('flips', () => {
  it('a flipped picture shows the same part, mirrored', () => {
    // a 2:1 picture in a square box, cropped to its left half: it lies at 0, twice as wide
    const left = createImage({ src: 'a.png', width: 100, height: 100, naturalAspect: 2, cropX: 0 })
    const lies = (el: ImageElement) => {
      const { left, top, width, height, transform } = draw(el).querySelector('img')!.style
      return { left, top, width, height, transform }
    }
    expect(lies(left)).toMatchObject({ left: '0px', width: '200px' })
    // mirrored about its own centre, the left half is in the box when it lies at -100
    expect(lies({ ...left, flipH: true })).toMatchObject({
      left: '-100px',
      width: '200px',
      transform: 'scale(-1, 1)',
    })
    const top = { ...left, naturalAspect: 0.5, cropY: 0, flipV: true }
    expect(lies(top)).toMatchObject({ top: '-100px', height: '200px', transform: 'scale(1, -1)' })
  })
})

describe('slots', () => {
  it('a slot shows its label only on the editing canvas', () => {
    const slot = createImage({ src: '', slot: 'video', width: 640, height: 360 })
    const canvas = draw(slot, embedLiveContext('canvas'))
    expect(canvas.textContent).toContain('Drop your video here')
    expect(canvas.querySelector('[data-image-clip]')!.getAttribute('style')).toContain('conic')

    // a picture of the page (an export, a thumbnail) and the show: a quiet frame, no words
    const still = draw(slot, new Map<unknown, unknown>([[STILL, true]]))
    const html = draw(slot)
    const show = draw(slot, embedLiveContext('show'))
    for (const out of [still, html, show]) {
      expect(out.textContent).not.toContain('Drop your')
      expect(out.querySelector('svg')).toBeNull()
      expect(out.querySelector('[data-image-clip]')!.getAttribute('style')).toMatch(
        /#eef0f4|rgb\(238, 240, 244\)/,
      )
    }

    expect(draw({ ...slot, slot: 'picture' }, embedLiveContext('canvas')).textContent).toContain(
      'Drop your picture here',
    )
    expect(draw({ ...slot, slot: 'screenshot' }, embedLiveContext('canvas')).textContent).toContain(
      'Drop your screenshot here',
    )
    // a frame too small for words keeps the icon only
    const small = draw({ ...slot, width: 60, height: 60 }, embedLiveContext('canvas'))
    expect(small.textContent).not.toContain('Drop your')
    expect(small.querySelector('svg')).not.toBeNull()
  })

  it('an empty slot keeps its icon and label on the preview stage and the template preview', () => {
    const slot = createImage({ src: '', slot: 'video', width: 720, height: 840 })
    // the preview stage (the show's media) and the template preview's page (a still one)
    for (const hints of [
      new Map<unknown, unknown>([[SLOT_HINTS, true]]),
      new Map<unknown, unknown>([
        [SLOT_HINTS, true],
        [STILL, true],
      ]),
    ]) {
      const out = draw(slot, hints)
      expect(out.querySelector('[data-slot="video"]')!.textContent).toContain(
        'Drop your video here',
      )
      expect(out.querySelector('[data-image-clip]')!.getAttribute('style')).toContain('conic')
    }
    // a sample slot's badge stays on the editing canvas
    const sample = draw({ ...slot, src: 'data:image/png;base64,AA' }, new Map([[SLOT_HINTS, true]]))
    expect(sample.querySelector('[data-slot-badge]')).toBeNull()
  })

  it('a sample slot draws its picture and shows its badge in the editor', () => {
    const PNG = 'data:image/png;base64,AA'
    const doc = createDocument({ width: 800, height: 600 })
    const slot = createImage({ id: 'sample', src: PNG, slot: 'video', width: 640, height: 360 })
    doc.pages[0]!.elements = [slot]
    editor.loadDoc(doc)
    const canvas = draw(slot, embedLiveContext('canvas'))
    expect(canvas.querySelector('img')!.getAttribute('src')).toBe(PNG)
    const badge = canvas.querySelector('[data-slot-badge="video"]')!
    expect(badge.textContent).toContain('Drop your video here')
    expect(badge.hasAttribute('data-open')).toBe(false)
    editor.select(['sample'])
    flushSync()
    expect(badge.hasAttribute('data-open')).toBe(true)
    // every picture of the page: the sample itself, no badge
    for (const out of [draw(slot), draw(slot, new Map<unknown, unknown>([[STILL, true]]))]) {
      expect(out.querySelector('img')!.getAttribute('src')).toBe(PNG)
      expect(out.querySelector('[data-slot-badge]')).toBeNull()
    }
  })

  it('a plain empty frame keeps its checkerboard everywhere', () => {
    const empty = createImage({ src: '' })
    for (const out of [draw(empty), draw(empty, embedLiveContext('canvas'))]) {
      expect(out.textContent!.trim()).toBe('')
      expect(out.querySelector('[data-image-clip]')!.getAttribute('style')).toContain('conic')
    }
  })
})

describe('pixel-art pictures', () => {
  it('the canvas draws a pixelated picture with nearest-neighbour pixels, a plain one smooth', () => {
    const src = 'data:image/png;base64,iVBORw0KGgo='
    const smooth = draw(createImage({ src, width: 64, height: 64 }))
    expect(smooth.querySelector('img')!.getAttribute('style')).not.toContain('image-rendering')
    const sprite = draw(createImage({ src, width: 64, height: 64, pixelated: true }))
    expect(sprite.querySelector('img')!.getAttribute('style')).toContain(
      'image-rendering: pixelated',
    )
  })
})
