// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import type { Page } from '@gladoffice/artboard'
import { resolveAssetRefs } from './assets'

/** loose view of an element for assertions */
type El = { src: string; children: El[] }

describe('resolveAssetRefs', () => {
  it('maps asset: refs to URLs, unknown ones to empty placeholders, and never mutates the input', () => {
    const t = {
      pages: [
        {
          id: 'p',
          background: '#fff',
          elements: [
            { id: 'a', type: 'image', src: 'asset:known.webp' },
            { id: 'b', type: 'image', src: 'asset:gone.webp' },
            { id: 'c', type: 'image', src: '' },
            {
              id: 'g',
              type: 'group',
              children: [{ id: 'd', type: 'image', src: 'asset:known.webp' }],
            },
          ],
        },
      ],
    } as unknown as { pages: Page[] }
    const out = resolveAssetRefs(t, (n) =>
      n === 'known.webp' ? '/built/known-abc.webp' : undefined,
    )
    const els = out.pages[0].elements as unknown as El[]
    expect(els[0].src).toBe('/built/known-abc.webp')
    expect(els[1].src).toBe('')
    expect(els[2].src).toBe('')
    expect(els[3].children[0].src).toBe('/built/known-abc.webp')
    expect((t.pages[0].elements[0] as unknown as El).src).toBe('asset:known.webp')
  })
})
