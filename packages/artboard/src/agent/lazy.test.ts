// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createLazyArtboardAgentSurface } from './lazy'

describe('lazy artboard agent surface', () => {
  it('answers unavailable access without loading, then delegates once a provider is set', async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1080 }))
    const agent = createLazyArtboardAgentSurface('artboard-lazy-1')
    expect(await agent.setAccess({ generation: 1, available: false })).toEqual({
      ok: true,
      value: [],
    })
    expect((await agent.setAccess({ generation: 2, available: true })).ok).toBe(true)
    const context = await agent.inspect({ requestId: 'r1', sessionId: 'artboard-lazy-1' })
    expect(context.ok).toBe(true)
    agent.dispose()
    const after = await agent.inspect({ requestId: 'r2', sessionId: 'artboard-lazy-1' })
    expect(after).toMatchObject({ ok: false, code: 'disposed' })
  }, 30_000) // the first use imports the whole surface module cold
})
