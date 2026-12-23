// SPDX-License-Identifier: Apache-2.0
// Late fonts in every engine (docs/spec/fonts.md, Late fonts).
import { describe, expect, it, vi } from 'vitest'
import { onFontsLoaded } from '../src/font-loads'

type Engine = 'webkit' | 'chromium'
const settled = () => new Promise((resolve) => setTimeout(resolve))

/** A `document.fonts` stand-in; WebKit fires `loading` and settles `ready`, never `loadingdone`. */
function fontSet(engine: Engine) {
  const listeners = new Set<[type: string, call: (event: Event) => void]>()
  const fire = (type: string, isTrusted = true) => {
    for (const [on, call] of [...listeners]) if (on === type) call({ type, isTrusted } as Event)
  }
  let settle = () => {}
  const set = {
    status: 'loaded',
    ready: Promise.resolve(),
    addEventListener: (type: string, call: (event: Event) => void) => listeners.add([type, call]),
    removeEventListener(type: string, call: (event: Event) => void) {
      for (const entry of listeners)
        if (entry[0] === type && entry[1] === call) listeners.delete(entry)
    },
  }
  return {
    set: set as unknown as FontFaceSet,
    fire,
    start() {
      set.status = 'loading'
      set.ready = new Promise((resolve) => (settle = resolve))
      fire('loading')
    },
    end() {
      set.status = 'loaded'
      if (engine === 'chromium') fire('loadingdone')
      settle()
    },
  }
}

describe('late fonts', () => {
  it.each<Engine>(['webkit', 'chromium'])(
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

  it.each<Engine>(['webkit', 'chromium'])(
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
