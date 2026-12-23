// SPDX-License-Identifier: Apache-2.0
// Late fonts in every engine (docs/spec/fonts.md, Late fonts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onFontsLoaded } from '../src/font-loads'

type Engine = 'webkit' | 'firefox' | 'chromium'
/** longer than two looks at the faces */
const settled = () => vi.advanceTimersByTimeAsync(250)

/**
 * A `document.fonts` stand-in with the order measured in each engine: WebKit never fires
 * `loadingdone` and a face it fetches reads "error"; Firefox fires it after `ready`.
 */
function fontSet(engine: Engine) {
  const listeners = new Set<[type: string, call: (event: Event) => void]>()
  const fire = (type: string, isTrusted = true) => {
    for (const [on, call] of [...listeners]) if (on === type) call({ type, isTrusted } as Event)
  }
  const faces: { status: FontFaceLoadStatus }[] = []
  const set = {
    status: 'loaded',
    [Symbol.iterator]: () => faces[Symbol.iterator](),
    addEventListener: (type: string, call: (event: Event) => void) => listeners.add([type, call]),
    removeEventListener(type: string, call: (event: Event) => void) {
      for (const entry of listeners)
        if (entry[0] === type && entry[1] === call) listeners.delete(entry)
    },
  }
  /** a file is asked for: the set fires only as it turns to "loading" */
  const start = () => {
    faces.push({ status: engine === 'webkit' ? 'error' : 'loading' })
    if (set.status === 'loading') return
    set.status = 'loading'
    fire('loading')
  }
  const arrive = () => {
    for (const face of faces) face.status = 'loaded'
  }
  return {
    set: set as unknown as FontFaceSet,
    fire,
    start,
    arrive,
    end() {
      arrive()
      set.status = 'loaded'
      if (engine === 'chromium') fire('loadingdone')
      if (engine === 'firefox') setTimeout(() => fire('loadingdone'))
    },
  }
}

describe('late fonts', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it.each<Engine>(['webkit', 'firefox', 'chromium'])(
    'each load that ends calls once in %s',
    async (engine) => {
      const fonts = fontSet(engine)
      const loaded = vi.fn()
      onFontsLoaded(loaded, fonts.set)
      for (const times of [1, 2]) {
        fonts.start()
        await settled()
        expect(loaded).toHaveBeenCalledTimes(times - 1)
        fonts.end()
        await settled()
        expect(loaded).toHaveBeenCalledTimes(times)
      }
    },
  )

  it.each<Engine>(['webkit', 'firefox', 'chromium'])(
    'a load under way when the listening starts calls once in %s',
    async (engine) => {
      const fonts = fontSet(engine)
      const loaded = vi.fn()
      fonts.start()
      onFontsLoaded(loaded, fonts.set)
      fonts.end()
      await settled()
      expect(loaded).toHaveBeenCalledTimes(1)
    },
  )

  it('each load calls once while WebKit keeps the set loading', async () => {
    const fonts = fontSet('webkit')
    const loaded = vi.fn()
    onFontsLoaded(loaded, fonts.set)
    for (const times of [1, 2, 3]) {
      fonts.start()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(loaded).toHaveBeenCalledTimes(times - 1)
      fonts.arrive()
      await settled()
      expect(loaded).toHaveBeenCalledTimes(times)
    }
    // the set reports the end much later: nothing new to measure
    fonts.end()
    await settled()
    expect(loaded).toHaveBeenCalledTimes(3)
  })

  it('a load that starts as the one before it ends is not missed', async () => {
    const fonts = fontSet('webkit')
    const loaded = vi.fn()
    onFontsLoaded(loaded, fonts.set)
    fonts.start()
    fonts.end()
    fonts.start()
    await settled()
    expect(loaded).toHaveBeenCalledTimes(1)
    fonts.end()
    await settled()
    expect(loaded).toHaveBeenCalledTimes(2)
  })

  it('a loadingdone sent by hand (faces added from bytes) counts, and hides no load under way', async () => {
    const fonts = fontSet('webkit')
    const loaded = vi.fn()
    onFontsLoaded(loaded, fonts.set)
    fonts.start()
    fonts.fire('loadingdone', false)
    expect(loaded).toHaveBeenCalledTimes(1)
    fonts.end()
    await settled()
    expect(loaded).toHaveBeenCalledTimes(2)
  })

  it('nothing is called once stopped, also for a load under way', async () => {
    const fonts = fontSet('webkit')
    const loaded = vi.fn()
    const stop = onFontsLoaded(loaded, fonts.set)
    fonts.start()
    stop()
    fonts.end()
    fonts.fire('loadingdone')
    await settled()
    expect(loaded).not.toHaveBeenCalled()
  })

  it('a page without document.fonts is left alone', () => {
    expect(() => onFontsLoaded(() => {}, undefined)()).not.toThrow()
  })
})
