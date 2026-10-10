// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: mount the native Svelte ruler while retaining all geometry and interaction assertions.
import { flushSync } from 'svelte'
import { mountSvelte } from './helpers/mount-svelte'
import { setMeasurementUnit } from '../src/renderer/units'
import type { Editor } from '@tiptap/core'
import type { TabStop } from '@gladoffice/docx-engine'
import { beforeEach, beforeAll, describe, expect, it, afterEach, vi } from 'vitest'

import { directTabStops, isRenderableTabStop } from '../src/renderer/ruler-model'
import Ruler from '../src/web-svelte/Ruler.svelte'

beforeEach(() => setMeasurementUnit('in'))
afterEach(() => setMeasurementUnit(null))
beforeAll(() => {
  Element.prototype.scrollTo ??= () => {}
})

vi.mock('react', () => {
  throw new Error('Ruler tests must mount native Svelte without React')
})

const section = {
  pageWidth: 12240,
  marginLeft: 1440,
  marginRight: 1440,
} as never

/** editor stub: every paragraph query reports the given tab stops */
function editorWith(stops: TabStop[]): Editor {
  return {
    isActive: () => false,
    getAttributes: () => ({ tabStops: JSON.stringify(stops) }),
  } as unknown as Editor
}

function mountRuler(editor: Editor | null = null): {
  container: HTMLElement
  cleanup: () => void
} {
  return mountSvelte(Ruler, { lang: 'en', section, editor, onTabStopsChange: () => {} })
}

describe('ruler tab type cycle', () => {
  it('cycles L/C/R/Decimal/Bar like Word, then wraps', () => {
    const { container, cleanup } = mountRuler()
    try {
      const button = container.querySelector<HTMLButtonElement>('.ruler-tab-type')
      expect(button).not.toBeNull()
      // Glyph legend: L left, ⊥ center, ⌐ right, . decimal, | bar.
      const seen = [button!.textContent]
      for (let i = 0; i < 4; i++) {
        flushSync(() => button!.click())
        seen.push(button!.textContent)
      }
      expect(seen).toEqual(['L', '⊥', '⌐', '.', '|'])
      flushSync(() => button!.click())
      expect(button!.textContent).toBe('L')
    } finally {
      cleanup()
    }
  })
})

describe('default tab guides', () => {
  const guides = (stops: TabStop[]) => {
    const { container, cleanup } = mountRuler(editorWith(stops))
    try {
      return {
        defaults: container.querySelectorAll('.ruler-tab-default').length,
        custom: container.querySelectorAll('.ruler-tab').length,
      }
    } finally {
      cleanup()
    }
  }

  it('a clear-only set (last inherited stop deleted) still shows the default grid', () => {
    expect(guides([{ pos: 709, val: 'clear' }])).toEqual({ defaults: 12, custom: 0 })
  })

  it('a real stop hides the default grid', () => {
    expect(
      guides([
        { pos: 709, val: 'clear' },
        { pos: 1440, val: 'left' },
      ]),
    ).toEqual({
      defaults: 0,
      custom: 1,
    })
  })
})

describe('isRenderableTabStop', () => {
  it('hides clear stops (they cancel inheritance, mark no position)', () => {
    const stop = (val: TabStop['val']): TabStop => ({ pos: 100, val })
    expect(isRenderableTabStop(stop('clear'))).toBe(false)
    expect(isRenderableTabStop(stop('left'))).toBe(true)
    expect(isRenderableTabStop(stop('bar'))).toBe(true)
  })
})

describe('directTabStops', () => {
  const inherited = (pos: number): TabStop => ({ pos, val: 'left', inherited: true })

  it('strips inherited from stops that stay, so the set is written out as direct', () => {
    expect(directTabStops([inherited(709), { pos: 1440, val: 'right' }], [inherited(709)])).toEqual(
      [{ pos: 709, val: 'left' }],
    )
  })

  it('records a clear where an inherited stop was deleted', () => {
    expect(directTabStops([inherited(709), inherited(5752)], [inherited(5752)])).toEqual([
      { pos: 709, val: 'clear' },
      { pos: 5752, val: 'left' },
    ])
  })

  it('a moved inherited stop keeps a clear at its old position beside the new direct stop', () => {
    expect(directTabStops([inherited(709)], [{ pos: 1500, val: 'left', inherited: true }])).toEqual(
      [
        { pos: 709, val: 'clear' },
        { pos: 1500, val: 'left' },
      ],
    )
  })

  it('a direct stop landing on the inherited position needs no clear', () => {
    expect(directTabStops([inherited(709)], [{ pos: 709, val: 'center' }])).toEqual([
      { pos: 709, val: 'center' },
    ])
  })

  it('deleting a direct stop records nothing', () => {
    expect(directTabStops([{ pos: 709, val: 'left' }], [])).toEqual([])
  })
})
