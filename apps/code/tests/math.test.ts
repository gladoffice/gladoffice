// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { containsMath, loadMath } from '../src/math'
import { previewDocument } from '../src/preview'

describe('math in the Markdown preview', () => {
  it('finds formulas, not prices', () => {
    expect(containsMath('Euler: $e^{i\\pi}+1=0$')).toBe(true)
    expect(containsMath('$$\n\\int_0^1 x\\,dx\n$$')).toBe(true)
    expect(containsMath('It costs $5 and 10$ later')).toBe(false)
    expect(containsMath('Escaped \\$5 only')).toBe(false)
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

  it("lets the preview load our fonts by origin, not only 'self' (Firefox)", () => {
    // In a srcdoc frame Firefox does not match 'self' to the page's origin.
    const page = previewDocument('markdown', 'x')
    const fonts = /font-src([^;"]*)/.exec(page)![1]!
    expect(fonts).toContain(location.origin)
    expect(fonts).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)/)
  })

  it('ships its fonts from our own origin, never a CDN', async () => {
    const { css } = await loadMath()
    expect(css).toContain('@font-face')
    expect(css).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)/)
    expect(css).toMatch(/KaTeX_Main-Regular[^)]*\.woff2/)
    expect(css).not.toMatch(/\.(woff|ttf)\)/)
  })
})
