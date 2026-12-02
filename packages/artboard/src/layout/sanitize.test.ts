// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { sanitizeLayout } from './sanitize'

describe('sanitizeLayout (docs/spec/auto-layout.md, .glad parser)', () => {
  it('a hive survives sanitizing and a bad one is dropped', () => {
    const ok = { honeycomb: { columns: 3, gap: 8 } }
    sanitizeLayout(ok, 'group')
    expect(ok.honeycomb).toEqual({ columns: 3, gap: 8 })
    for (const [target, kind] of [
      [{ honeycomb: { columns: 0, gap: 8 } }, 'group'],
      [{ honeycomb: { columns: 2.5, gap: 8 } }, 'group'],
      [{ honeycomb: { columns: 25, gap: 8 } }, 'group'],
      [{ honeycomb: { columns: 3, gap: -1 } }, 'group'],
      [{ honeycomb: { columns: 3, gap: 8, extra: 1 } }, 'group'],
      [{ honeycomb: true }, 'group'],
      [{ honeycomb: { columns: 3, gap: 8 } }, 'element'],
      [{ honeycomb: { columns: 3, gap: 8 } }, 'page'],
    ] as const) {
      const t: Record<string, unknown> = structuredClone(target)
      sanitizeLayout(t, kind)
      expect(t.honeycomb, JSON.stringify(target)).toBeUndefined()
    }
    const auto: Record<string, unknown> = {
      honeycomb: { columns: 3, gap: 8 },
      autoLayout: {
        direction: 'row',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      },
    }
    sanitizeLayout(auto, 'group')
    expect(auto.honeycomb).toBeUndefined()
  })
})
