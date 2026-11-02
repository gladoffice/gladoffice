// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { Page } from '../../types'
import { tileFonts } from './tileFonts'

const page = (id: string) => ({ id, elements: [] }) as unknown as Page

describe('Templates tiles fonts (docs/spec/editors.md, Canvas performance)', () => {
  it('the tiles waiting when the editor turns idle load their fonts in one batch', async () => {
    let idle: (() => void) | null = null
    const loads: string[][] = []
    const ready = tileFonts({
      afterCanvas: (fn) => void (idle = fn),
      load: async (pages) => void loads.push(pages.map((p) => p.id)),
    })
    const done: string[] = []
    const a = ready(page('a')).then(() => done.push('a'))
    const b = ready(page('b')).then(() => done.push('b'))
    await Promise.resolve()
    // nothing before the editor is idle
    expect(loads).toEqual([])
    idle!()
    await Promise.all([a, b])
    expect(loads).toEqual([['a', 'b']])
    expect(done).toEqual(['a', 'b'])
  })

  it('a tile that asks later waits for the next idle batch; a failed load still lets tiles draw', async () => {
    const idles: (() => void)[] = []
    const loads: string[][] = []
    const ready = tileFonts({
      afterCanvas: (fn) => void idles.push(fn),
      load: async (pages) => {
        loads.push(pages.map((p) => p.id))
        throw new Error('offline')
      },
    })
    const a = ready(page('a'))
    idles.shift()!()
    await a
    const c = ready(page('c'))
    expect(idles).toHaveLength(1)
    idles.shift()!()
    await c
    expect(loads).toEqual([['a'], ['c']])
  })
})
