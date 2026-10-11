// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createLazyArtboardAgentSurface } from './lazy'

describe('lazy artboard agent surface', () => {
  it('loads the surface on first use and answers disposed afterwards', async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1080 }))
    const agent = createLazyArtboardAgentSurface()
    const context = await agent.inspect({})
    expect(context.ok).toBe(true)
    agent.dispose()
    expect(await agent.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  }, 30_000) // the first use imports the whole surface module cold

  it('a surface that failed to load is loaded again on the next use', async () => {
    vi.resetModules()
    vi.doMock('./surface', () => {
      throw new Error('offline')
    })
    const lazy = await import('./lazy')
    const agent = lazy.createLazyArtboardAgentSurface()
    await expect(agent.inspect({})).rejects.toThrow()
    vi.doUnmock('./surface')
    expect((await agent.inspect({})).ok).toBe(true)
    agent.dispose()
  }, 30_000)
})
