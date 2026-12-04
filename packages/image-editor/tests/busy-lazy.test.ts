// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Busy's `landed` and `quiesce` load with the long actions, out of the first open
// (docs/spec/image-editor.md, Busy and Budgets: build-24 tier move).
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorState } from '../src/editor/state.svelte'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

afterEach(() => {
  vi.doUnmock('../src/editor/long-actions')
  vi.resetModules()
})

describe('Busy out of the first open', () => {
  it('the first open reaches landed and quiesce only through import() of the long actions', () => {
    for (const file of [
      '../src/editor/pointer.ts',
      '../src/editor/context.ts',
      '../src/ImageEditor.svelte',
    ])
      expect(source(file), file).not.toMatch(/from '\.\/(?:editor\/)?long-actions'/)
    expect(source('../src/editor/pointer.ts')).toMatch(/import\('\.\/long-actions'\)/)
    expect(source('../src/editor/long-actions.ts')).toMatch(
      /export async function (?:landed|quiesce)\(/,
    )
  })

  it('a long action whose code fails to load holds nothing: the editor stays usable', async () => {
    vi.resetModules()
    vi.doMock('../src/editor/long-actions', () => {
      throw new TypeError('Failed to fetch dynamically imported module')
    })
    const { landed, quiesce } = await import('../src/editor/pointer')
    const hold = vi.fn()
    const ed = { busy: false, pending: new Set(), hold } as unknown as EditorState
    // the load's error reaches the caller (vitest wraps a failing mock factory in its own)
    await expect(quiesce(ed, 'agent')).rejects.toThrow()
    await expect(landed(ed)).rejects.toThrow()
    expect(hold).not.toHaveBeenCalled()
    expect(ed.busy).toBe(false)
  })

  it('a start stopped while its code still loads holds nothing', async () => {
    vi.resetModules()
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    vi.doMock('../src/editor/long-actions', async () => {
      await arrived
      return vi.importActual('../src/editor/long-actions')
    })
    const { quiesce } = await import('../src/editor/pointer')
    const hold = vi.fn()
    const ed = {
      busy: false,
      pending: new Set(),
      hold,
      lastPointer: null,
    } as unknown as EditorState
    const stop = new AbortController()
    const starting = quiesce(ed, 'agent', stop.signal)
    stop.abort()
    arrive()
    await expect(starting).rejects.toBeDefined()
    expect(hold).not.toHaveBeenCalled()
  })
})
