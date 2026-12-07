// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One AI at a time (docs/spec/ai.md): one saved value; storage that cannot be read means none.
import { afterEach, describe, expect, it, vi } from 'vitest'

const KEY = 'gladoffice.ai.inUse'
vi.mock('../../src/lib/workspace/state.svelte', () => ({ ai: { available: false } }))
vi.mock('../../src/lib/page-bridge.svelte', () => ({
  pageBridge: { clients: [], finishing: false },
}))

async function load() {
  vi.resetModules()
  const use = await import('../../src/lib/ai-in-use.svelte')
  const { ai } = await import('../../src/lib/workspace/state.svelte')
  return { ...use, ai }
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('the AI in use', () => {
  it('the AI in use is one saved value, and storage that cannot be read means none', async () => {
    let use = await load()
    expect(use.aiInUse()).toBe('none')
    // nothing saved: this app's AI once its configuration is usable
    use.setUsable(true)
    expect([use.aiInUse(), use.ai.available]).toEqual(['app', true])
    const endOutside = vi.fn()
    use.onAppChosen(endOutside)
    use.chooseAi('outside')
    expect([use.aiInUse(), use.ai.available, localStorage.getItem(KEY)]).toEqual([
      'outside',
      false,
      'outside',
    ])
    expect(endOutside).not.toHaveBeenCalled()
    use.chooseAi('app')
    expect([use.aiInUse(), use.ai.available, localStorage.getItem(KEY)]).toEqual([
      'app',
      true,
      'app',
    ])
    expect(endOutside).toHaveBeenCalledTimes(1)

    // the next page load keeps it
    localStorage.setItem(KEY, 'outside')
    use = await load()
    use.setUsable(true)
    expect([use.aiInUse(), use.ai.available]).toEqual(['outside', false])

    // site data blocked: no AI, and nothing throws
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    use = await load()
    use.setUsable(true)
    expect([use.aiInUse(), use.ai.available]).toEqual(['none', false])
    use.chooseAi('app')
    expect(use.aiInUse()).toBe('app')
  })

  it("another window's choice takes effect when this window comes back, and ends the outside sessions", async () => {
    // A had no key and an outside client; B saved the first key, which chose this app's AI
    const use = await load()
    use.chooseAi('outside')
    const endOutside = vi.fn()
    use.onAppChosen(endOutside)
    localStorage.setItem(KEY, 'app')
    // the new key reached A before it came back (an editor read it): nothing differs on return
    use.applyStoredOnReturn(async () => true)
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect([use.aiInUse(), use.ai.available]).toEqual(['app', true]))
    expect(endOutside).toHaveBeenCalledTimes(1)
  })

  it("Copy prompt saved in another window keeps this window's outside client when it comes back", async () => {
    const use = await load()
    use.setUsable(true)
    use.chooseAi('outside')
    const endOutside = vi.fn()
    use.onAppChosen(endOutside)
    localStorage.setItem(KEY, 'app')
    use.applyStoredOnReturn(async () => {
      // the settings change is heard while they are read, before the choice applies
      use.setUsable(true)
      await Promise.resolve()
      Object.assign(use.ai, { prompt: true })
      return true
    })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect([use.aiInUse(), use.ai.available]).toEqual(['app', true]))
    expect(endOutside).not.toHaveBeenCalled()
    Object.assign(use.ai, { prompt: false })
  })

  it('a client admitted under Copy prompt is ended once another provider is in use', async () => {
    const use = await load()
    const endOutside = vi.fn()
    use.onAppChosen(endOutside)
    Object.assign(use.ai, { prompt: true })
    use.setUsable(true)
    expect(endOutside).not.toHaveBeenCalled()
    Object.assign(use.ai, { prompt: false })
    use.setUsable(true)
    expect(endOutside).toHaveBeenCalledTimes(1)
  })

  it('the provider stays closed while an outside call is still finishing', async () => {
    const use = await load()
    use.setUsable(true)
    const { pageBridge } = await import('../../src/lib/page-bridge.svelte')
    pageBridge.finishing = true
    expect(use.appAiOpen()).toBe(false)
    pageBridge.finishing = false
    expect(use.appAiOpen()).toBe(true)
  })
})
