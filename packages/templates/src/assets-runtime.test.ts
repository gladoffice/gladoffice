import { describe, expect, it } from 'vitest'
import { resolveAssetRefs } from './assets'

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
    } as any
    const out = resolveAssetRefs(t, (n) =>
      n === 'known.webp' ? '/built/known-abc.webp' : undefined,
    )
    const els = out.pages[0].elements
    expect(els[0].src).toBe('/built/known-abc.webp')
    expect(els[1].src).toBe('')
    expect(els[2].src).toBe('')
    expect(els[3].children[0].src).toBe('/built/known-abc.webp')
    expect(t.pages[0].elements[0].src).toBe('asset:known.webp')
  })
})
