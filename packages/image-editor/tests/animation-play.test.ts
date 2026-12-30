// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The animation in the editor (docs/spec/image-editor.md, Animation): the Animation button,
// the frame strip's controls, playback on the canvas and onion skin, each checked on the
// document and its undo steps.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import {
  delayOf,
  framePictures,
  framesGroup,
  framesOf,
  makeAnimation,
  setFrameDelay,
} from '../src/animation/frames'
import { compose } from '../src/animation/playback'
import { composite } from '../src/layers/composite'
import { createFront } from '@gladoffice/platform/front'
import { found, mountEditor, press, solid, stubBrowser } from './harness'
import { pick } from './pick'

beforeEach(stubBrowser)
afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** a 40 × 30 picture of three opaque layers: red, green, blue */
function threeLayers(): PictureDoc {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 0, 0, 255]), '1')
  doc.addLayer(solid(40, 30, [0, 255, 0, 255]), '2')
  doc.addLayer(solid(40, 30, [0, 0, 255, 255]), '3')
  doc.history.clear()
  return doc
}

/** the same, opened as an animation (a Frames group) */
function opened(): PictureDoc {
  const doc = threeLayers()
  makeAnimation(doc)
  doc.history.clear()
  return doc
}

const reducedMotion = (reduce: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  }))

const command = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-command="image.frames.${id}"]`)
const thumbs = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLButtonElement>('.pe-frame-thumb'),
]
/** the frame the strip marks as shown (playing), from 1; 0 for none */
const shown = (root: HTMLElement) =>
  thumbs(root).findIndex((b) => b.getAttribute('aria-current') === 'true') + 1
/** the frame strip, once its module has loaded */
const strip = (root: HTMLElement) =>
  found((selector) => root.querySelector(selector), '[data-pe-frames]', 10_000)
const animationButton = (root: HTMLElement) =>
  found<HTMLButtonElement>(
    (selector) => root.querySelector(selector),
    '[data-command="image.layers.animation"]',
  )

describe('animation playback', () => {
  it('playback shows each frame for its delay over the speed and stops at the first edit', async () => {
    reducedMotion(true)
    const doc = threeLayers()
    const { edit, root } = mountEditor({ doc })
    await fireEvent.click(await animationButton(root))
    await strip(root)
    const [one, two, three] = framesOf(doc.layers)
    await edit(() => setFrameDelay(doc, [one!], 100))
    await edit(() => setFrameDelay(doc, [two!], 200))
    await edit(() => setFrameDelay(doc, [three!], 400))
    // the speed field, the shared Select: a pick
    pick(command(root, 'speed'), 2)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    expect(shown(root)).toBe(1)
    expect(command(root, 'pause')).not.toBeNull()
    // 100 ms at 2× is 50 ms
    await vi.advanceTimersByTimeAsync(49)
    flushSync()
    expect(shown(root)).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    flushSync()
    expect(shown(root)).toBe(2)
    await vi.advanceTimersByTimeAsync(100)
    flushSync()
    expect(shown(root)).toBe(3)
    await vi.advanceTimersByTimeAsync(200)
    flushSync()
    // forever: back to the first
    expect(shown(root)).toBe(1)

    // the first edit stops it: a change of the picture
    await edit(() => doc.setLayer(0, { name: 'renamed' }))
    flushSync()
    expect(shown(root)).toBe(0)
    expect(command(root, 'play')).not.toBeNull()
    // a press on the canvas
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    expect(shown(root)).toBe(1)
    await fireEvent.pointerDown(root.querySelector('[data-pe-canvas]')!, {
      pointerId: 1,
      button: 0,
      clientX: 5,
      clientY: 5,
    })
    flushSync()
    expect(shown(root)).toBe(0)
    // a key that runs a command (X swaps the colours)
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    expect(shown(root)).toBe(1)
    await press('x')
    flushSync()
    expect(shown(root)).toBe(0)
    // Pause
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    await fireEvent.click(command(root, 'pause')!)
    flushSync()
    expect(shown(root)).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    flushSync()
    expect(shown(root)).toBe(0)

    // loop off plays once and stops on the last frame's end
    await fireEvent.click(command(root, 'loop')!)
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 1 })
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    await vi.advanceTimersByTimeAsync(50 + 100 + 200)
    flushSync()
    expect(shown(root)).toBe(0)
    expect(command(root, 'play')).not.toBeNull()
  })

  it('opening an animation does not play when reduced motion is preferred', async () => {
    reducedMotion(true)
    const { root } = mountEditor({ doc: opened() })
    await strip(root)
    await new Promise((resolve) => setTimeout(resolve, 250))
    flushSync()
    expect(command(root, 'play')).not.toBeNull()
    expect(shown(root)).toBe(0)
    document.body.innerHTML = ''

    // without that preference it plays once the picture is shown
    reducedMotion(false)
    const again = mountEditor({ doc: opened() })
    await waitFor(() => expect(command(again.root, 'pause')).not.toBeNull())
    expect(shown(again.root)).toBe(1)
  })

  it('an animation opened behind its tab starts playing when the tab comes to the front', async () => {
    // nothing is composed for a tab nobody looks at (docs/spec/shell.md, Background tabs rest)
    reducedMotion(false)
    const front = createFront(false)
    const { root, unmount } = mountEditor({ doc: opened(), front: front.signal })
    await strip(root)
    await new Promise((resolve) => setTimeout(resolve, 250))
    flushSync()
    expect(command(root, 'play')).not.toBeNull()
    front.set(true)
    await waitFor(() => expect(command(root, 'pause')).not.toBeNull())
    expect(shown(root)).toBe(1)
    unmount()

    // in front only for a moment, before the picture was shown: it stays still behind
    const brief = createFront(false)
    const again = mountEditor({ doc: opened(), front: brief.signal })
    await strip(again.root)
    brief.set(true)
    brief.set(false)
    await new Promise((resolve) => setTimeout(resolve, 250))
    flushSync()
    expect(command(again.root, 'play')).not.toBeNull()
    // and it plays when the tab comes back to stay
    brief.set(true)
    await waitFor(() => expect(command(again.root, 'pause')).not.toBeNull())
    again.unmount()
  })

  it('playback and the selection outline rest behind the tab and go on in front', async () => {
    // docs/spec/shell.md, Background tabs rest
    reducedMotion(true)
    const doc = opened()
    const front = createFront(true)
    const { root } = mountEditor({ doc, front: front.signal })
    await strip(root)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    // the outline's 120 ms interval, while it runs
    const outline = new Set<unknown>()
    const setEvery = globalThis.setInterval
    const clearEvery = globalThis.clearInterval
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((handler: () => void, ms?: number) => {
      const id = setEvery(handler, ms)
      if (ms === 120) outline.add(id)
      return id
    }) as typeof setInterval)
    vi.spyOn(globalThis, 'clearInterval').mockImplementation((id) => {
      outline.delete(id)
      clearEvery(id)
    })
    await press('a', { ctrlKey: true })
    await fireEvent.click(command(root, 'play')!)
    flushSync()
    expect(shown(root)).toBe(1)
    expect(outline.size).toBe(1)

    // behind: the outline stops, and the frame shown stays
    front.set(false)
    flushSync()
    expect(outline.size).toBe(0)
    await vi.advanceTimersByTimeAsync(1000)
    flushSync()
    expect(shown(root)).toBe(1)

    // in front again: the outline moves, and the frame it rested on gives way to the next
    front.set(true)
    flushSync()
    expect(outline.size).toBe(1)
    await vi.advanceTimersByTimeAsync(delayOf(framesOf(doc.layers)[0]!))
    flushSync()
    expect(shown(root)).toBe(2)
  })
})

describe('the frame strip', () => {
  it('the Animation button makes an animation, then shows and hides the strip', async () => {
    reducedMotion(true)
    const doc = threeLayers()
    const { root } = mountEditor({ doc })
    const button = await animationButton(root)
    expect(button.getAttribute('aria-pressed')).toBeNull()
    expect(root.querySelector('[data-pe-frames]')).toBeNull()
    await fireEvent.click(button)
    await strip(root)
    expect(framesOf(doc.layers).map((l) => l.name)).toEqual(['1', '2', '3'])
    expect(doc.history.steps.length).toBe(1)
    expect(thumbs(root).length).toBe(3)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    // the Frames group shows by its name in the reader's language
    await waitFor(() =>
      expect(root.querySelector('[data-pe-full-layers]')?.textContent).toContain('Frames'),
    )
    // Close hides it and changes nothing; the button shows it again
    await fireEvent.click(command(root, 'close')!)
    expect(root.querySelector('[data-pe-frames]')).toBeNull()
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(doc.history.steps.length).toBe(1)
    await fireEvent.click(button)
    expect(root.querySelector('[data-pe-frames]')).not.toBeNull()
    expect(doc.history.steps.length).toBe(1)
  })

  it('a click selects the frame and its layer, Ctrl-click adds one, and Set delay sets them in one step', async () => {
    reducedMotion(true)
    const doc = opened()
    const { edit, root } = mountEditor({ doc })
    await strip(root)
    const [one, two, three] = framesOf(doc.layers)
    await fireEvent.click(thumbs(root)[1]!)
    expect(doc.active).toBe(doc.layers.indexOf(two!))
    await fireEvent.click(thumbs(root)[2]!, { ctrlKey: true })
    expect(thumbs(root).map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'true',
    ])
    const field = command(root, 'set-delay-ms') as HTMLInputElement
    await fireEvent.input(field, { target: { value: '250' } })
    await fireEvent.click(command(root, 'set-delay')!)
    expect([one, two, three].map((f) => delayOf(f!))).toEqual([100, 250, 250])
    expect(doc.history.steps.length).toBe(1)
    await edit(() => doc.undo())
    expect([two, three].map((f) => delayOf(f!))).toEqual([100, 100])
  })

  it("a frame's delay field sets its delay on Enter, its eye skips it, Alt+→ moves it", async () => {
    reducedMotion(true)
    const doc = opened()
    const { edit, root } = mountEditor({ doc })
    await strip(root)
    const [one, two] = framesOf(doc.layers)
    const delay = root.querySelectorAll<HTMLInputElement>('[data-command="image.frames.delay"]')[0]!
    // typed with its unit inside the field (ms); a value in seconds converts
    expect(document.getElementById(delay.getAttribute('aria-describedby')!)?.textContent).toBe('ms')
    await fireEvent.input(delay, { target: { value: '0.33s' } })
    await fireEvent.keyDown(delay, { key: 'Enter' })
    expect(delayOf(one!)).toBe(330)
    // leaving the field after Enter adds no second step
    await fireEvent.blur(delay)
    expect(doc.history.steps.length).toBe(1)
    await fireEvent.click(
      root.querySelectorAll<HTMLElement>('[data-command="image.frames.skip"]')[1]!,
    )
    expect(two!.visible).toBe(false)
    expect(root.querySelectorAll('.pe-frame-skipped').length).toBe(1)
    await fireEvent.keyDown(thumbs(root)[0]!, { key: 'ArrowRight', altKey: true })
    expect(framesOf(doc.layers).map((l) => l.name)).toEqual(['2', '1', '3'])
    expect(doc.history.steps.length).toBe(3)
    await edit(() => doc.undo())
    expect(framesOf(doc.layers).map((l) => l.name)).toEqual(['1', '2', '3'])
  })

  it('Add frame, Delete frame, Times and Flatten frames to layers are one step each', async () => {
    reducedMotion(true)
    const doc = opened()
    const { edit, root } = mountEditor({ doc })
    await strip(root)
    await fireEvent.click(thumbs(root)[0]!)
    await fireEvent.click(command(root, 'add')!)
    expect(framesOf(doc.layers).length).toBe(4)
    expect(thumbs(root).length).toBe(4)
    await fireEvent.click(command(root, 'delete')!)
    expect(framesOf(doc.layers).length).toBe(3)
    await fireEvent.change(command(root, 'times')!, { target: { value: '3' } })
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 3 })
    await fireEvent.click(command(root, 'flatten')!)
    expect(framesGroup(doc.layers)).toBeUndefined()
    expect(root.querySelector('[data-pe-frames]')).toBeNull()
    expect(doc.history.steps.length).toBe(4)
    await edit(() => doc.undo())
    flushSync()
    expect(root.querySelector('[data-pe-frames]')).not.toBeNull()
  })

  it('a frame of under 20 ms plays for 100 ms and is saved with its own delay', () => {
    const doc = opened()
    const [one, two, three] = framesOf(doc.layers)
    setFrameDelay(doc, [one!], 10)
    setFrameDelay(doc, [two!], 19)
    setFrameDelay(doc, [three!], 20)
    // played as browsers play a GIF
    expect(compose(doc).map((shot) => shot.delay)).toEqual([100, 100, 20])
    // the frames keep their own delays: the strip and every export use them
    expect(framesOf(doc.layers).map(delayOf)).toEqual([10, 19, 20])
    expect(framePictures(doc.layers, (l) => composite(l, 40, 30)).map((f) => f.delay)).toEqual([
      10, 19, 20,
    ])
  })

  it('onion skin is never in the output', async () => {
    reducedMotion(true)
    const doc = opened()
    const { root } = mountEditor({ doc })
    await strip(root)
    const before = {
      flat: doc.flatten(),
      frames: framePictures(doc.layers, (l) => composite(l, 40, 30)),
    }
    await fireEvent.click(command(root, 'onion')!)
    expect(command(root, 'onion')!.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(thumbs(root)[1]!)
    expect(doc.history.steps.length).toBe(0)
    expect(doc.flatten()).toEqual(before.flat)
    expect(framePictures(doc.layers, (l) => composite(l, 40, 30))).toEqual(before.frames)
  })
})
