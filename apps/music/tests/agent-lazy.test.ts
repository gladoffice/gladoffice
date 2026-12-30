// SPDX-License-Identifier: Apache-2.0
// The music agent surface loads with the first agent call (docs/spec/music/editor.md, Agent surface).
import { describe, expect, it, vi } from 'vitest'
import type { MusicController } from '../src/controller.svelte'
import type { Player } from '../src/player.svelte'
import { en } from '../src/strings'

const made = vi.hoisted(() => ({
  failures: 0,
  surfaces: [] as { inspect: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[],
}))
vi.mock('../src/agent/surface', () => ({
  createMusicAgentSurface: () => {
    if (made.failures > 0) {
      made.failures--
      throw new Error('offline')
    }
    const surface = {
      inspect: vi.fn(async () => ({ ok: true, value: 'context' })),
      dispose: vi.fn(),
    }
    made.surfaces.push(surface)
    return surface
  },
}))
const { createLazyMusicAgentSurface } = await import('../src/agent/lazy')

describe('lazy music agent surface', () => {
  it('loads the surface with the first agent call, tries again after a failed load and disposes it with the editor', async () => {
    made.surfaces.length = 0
    made.failures = 1
    const agent = createLazyMusicAgentSurface({} as MusicController, {} as Player, () => en)
    expect(made.surfaces).toHaveLength(0)
    await expect(agent.inspect({})).rejects.toThrow('offline')
    expect(await agent.inspect({})).toEqual({ ok: true, value: 'context' })
    expect(made.surfaces).toHaveLength(1)
    expect(made.surfaces[0]!.inspect).toHaveBeenCalledOnce()
    agent.dispose()
    expect(made.surfaces[0]!.dispose).toHaveBeenCalled()
    expect(await agent.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  })
})
