// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { containsMath, loadMath } from '../src/math'
import { previewDocument } from '../src/preview'

// the font files as the page fetches them (from our own build); here, a few bytes each
beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(new Uint8Array([119, 79, 70, 50]))),
  )
})

describe('math in the Markdown preview', () => {
  it('finds formulas, not prices', () => {
    expect(containsMath('Euler: $e^{i\\pi}+1=0$')).toBe(true)
    expect(containsMath('$$\n\\int_0^1 x\\,dx\n$$')).toBe(true)
    expect(containsMath('It costs $5 and 10$ later')).toBe(false)
    expect(containsMath('Escaped \\$5 only')).toBe(false)
  })

  it('scans a long price list in linear time', () => {
    // each `$` used to search the rest of the document again
    const list = Array.from({ length: 10_000 }, (_, i) => `- Item ${i}: $${i}.99`).join('\n')
    const start = performance.now()
    expect(containsMath(list)).toBe(false)
    expect(containsMath(`${list}\n\nEnd $x^2$`)).toBe(true)
    // Hang guard: the linear scan takes milliseconds on a busy machine, the quadratic one seconds
    expect(performance.now() - start).toBeLessThan(1000)
  })

  it('renders inline and display formulas with KaTeX', async () => {
    const math = await loadMath()
    const page = previewDocument(
      'markdown',
      'Euler $e^{i\\pi}+1=0$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n',
      { math },
    )
    expect(page).toContain('class="katex"')
    expect(page).toContain('katex-display')
    expect(page).toContain('<annotation encoding="application/x-tex">e^{i\\pi}+1=0</annotation>')
  })

  it('leaves code, prices and broken formulas readable', async () => {
    const math = await loadMath()
    const page = previewDocument('markdown', '`$x$` costs $5 and 10$; bad $\\frac{$ end', {
      math,
    })
    expect(page).toContain('<code>$x$</code>')
    expect(page).toContain('costs $5 and 10$')
    expect(page).not.toContain('<script')
  })

  it('the preview loads fonts only as data URLs: it is on the content origin', () => {
    // docs/spec/architecture.md, Outside content: nothing of the app's origin reaches it
    const page = previewDocument('markdown', 'x')
    const fonts = /font-src([^;"]*)/.exec(page)![1]!
    expect(fonts.trim()).toBe('data:')
  })

  it('ships its fonts from our own files as data URLs, never a CDN', async () => {
    const { css } = await loadMath()
    expect(css).toContain('@font-face')
    expect(css).not.toMatch(/https?:\/\//)
    expect(css).toMatch(/src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\) format\("woff2"\)/)
    expect(css).not.toMatch(/\.(woff|ttf)\)/)
  })
})
