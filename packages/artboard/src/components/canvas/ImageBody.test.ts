// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A slot for the user's material on the canvas and in pictures of the page
// (docs/spec/video.md, 11, Slots).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { embedLiveContext } from '../../embed/preview.svelte'
import { STILL } from '../../media/playing.svelte'
import type { ImageElement } from '../../types'
import { createImage } from '../../utils/factory'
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

  it('a plain empty frame keeps its checkerboard everywhere', () => {
    const empty = createImage({ src: '' })
    for (const out of [draw(empty), draw(empty, embedLiveContext('canvas'))]) {
      expect(out.textContent!.trim()).toBe('')
      expect(out.querySelector('[data-image-clip]')!.getAttribute('style')).toContain('conic')
    }
  })
})
