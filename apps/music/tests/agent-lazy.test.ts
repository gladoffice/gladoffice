// SPDX-License-Identifier: Apache-2.0
// The music agent surface loads with the first agent call or AI press (docs/spec/music.md, AI).
import { describe, expect, it, vi } from 'vitest'
import type { MusicController } from '../src/controller.svelte'
import { en } from '../src/strings'

const made = vi.hoisted(() => ({
  failures: 0,
  surfaces: [] as {
    captureSelection: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
  }[],
}))
vi.mock('../src/agent/surface', () => ({
  createMusicAgentSurface: () => {
    if (made.failures > 0) {
      made.failures--
      throw new Error('offline')
    }
    const surface = { captureSelection: vi.fn(() => 'sel-1'), dispose: vi.fn() }
    made.surfaces.push(surface)
    return surface
  },
}))
const { createLazyMusicAgentSurface } = await import('../src/agent/lazy')

const address = { section: 'A', bar: 1, note: 0 }
function controllerWith(selected: unknown[]) {
  // a new list each time, as the controller's
  return { selected: () => [...selected] } as unknown as MusicController
}

describe('lazy music agent surface', () => {
  it('captures the selection of the AI press once the surface has loaded', async () => {
    made.surfaces.length = 0
    const selected = [address]
    const agent = createLazyMusicAgentSurface(controllerWith(selected), () => en)
    const pending = agent.captureSelection()
    // the selection changes while the surface loads: the press's is the one captured
    selected.length = 0
    expect(await pending).toBe('sel-1')
    expect(made.surfaces[0]!.captureSelection).toHaveBeenCalledWith([address])
    agent.dispose()
    await vi.waitFor(() => expect(made.surfaces[0]!.dispose).toHaveBeenCalled())
  })

  it('opens the composer without a selection when the surface cannot load, and tries again', async () => {
    made.surfaces.length = 0
    made.failures = 1
    const agent = createLazyMusicAgentSurface(controllerWith([]), () => en)
    expect(await agent.captureSelection()).toBeNull()
    expect(made.surfaces).toHaveLength(0)
    expect(await agent.captureSelection()).toBe('sel-1')
    expect(made.surfaces[0]!.captureSelection).toHaveBeenCalledWith(null)
    agent.dispose()
  })

  it('captures nothing after the editor is closed', async () => {
    made.surfaces.length = 0
    const agent = createLazyMusicAgentSurface(controllerWith([address]), () => en)
    const pending = agent.captureSelection()
    agent.dispose()
    expect(await pending).toBeNull()
    expect(made.surfaces[0]!.dispose).toHaveBeenCalled()
  })
})
