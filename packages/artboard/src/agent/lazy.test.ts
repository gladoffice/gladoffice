// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createLazyArtboardAgentSurface } from './lazy'

// counts the surfaces made, so the test sees when the module is first used
const made = vi.hoisted(() => ({ count: 0, video: 0 }))
vi.mock('./video-ops', async (original) => {
  const real = await original<typeof import('./video-ops')>()
  return {
    ...real,
    registerVideoOps: () => {
      made.video++
      real.registerVideoOps()
    },
  }
})
vi.mock('./surface', async (original) => {
  const real = await original<typeof import('./surface')>()
  return {
    ...real,
    createArtboardAgentSurface: () => {
      made.count++
      return real.createArtboardAgentSurface()
    },
  }
})

describe('lazy artboard agent surface', () => {
  it('loads the surface on first use and answers disposed afterwards', async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1080 }))
    const agent = createLazyArtboardAgentSurface()
    // nothing is made until the first request
    expect(made.count).toBe(0)
    const context = await agent.inspect({})
    expect(context.ok).toBe(true)
    expect(made.count).toBe(1)
    await agent.inspect({})
    expect(made.count).toBe(1)
    agent.dispose()
    expect(await agent.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  }, 30_000) // the first use imports the whole surface module cold

  it('forwards assess, so the dock asks before removing a slide', async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1080 }))
    const agent = createLazyArtboardAgentSurface()
    const call = {
      id: 'c',
      name: 'design_apply',
      input: { ops: [{ op: 'removePage', page: 0 }] },
    }
    const reply = await agent.assess!({ runId: 'r', call })
    expect(reply).toMatchObject({ ok: true, value: { kind: 'delete-pages', count: 1 } })
    agent.dispose()
  }, 30_000)

  it('the video ops and guide load only for a video document', async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1080 }))
    const agent = createLazyArtboardAgentSurface()
    const design = await agent.inspect({})
    if (!design.ok) throw new Error(design.message)
    expect(made.video).toBe(0)
    expect(design.value.manifest.systemPrompt).not.toContain('This document is a video')
    expect(JSON.stringify(design.value.manifest.tools)).not.toContain('setSceneLength')
    editor.loadDoc({
      ...createDocument({ name: 'Clip', width: 1920, height: 1080 }),
      kind: 'video',
    })
    const video = await agent.inspect({})
    if (!video.ok) throw new Error(video.message)
    expect(made.video).toBe(1)
    expect(video.value.manifest.systemPrompt).toContain('This document is a video')
    expect(JSON.stringify(video.value.manifest.tools)).toContain('setSceneLength')
    // a design opened later lists no video ops
    editor.loadDoc(createDocument({ name: 'Flyer', width: 1080, height: 1080 }))
    const after = await agent.inspect({})
    if (!after.ok) throw new Error(after.message)
    expect(JSON.stringify(after.value.manifest.tools)).not.toContain('setSceneLength')
    agent.dispose()
  }, 30_000)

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
