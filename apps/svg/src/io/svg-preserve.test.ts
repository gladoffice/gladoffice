import { describe, expect, it } from 'vitest'
import { sanitizeMarkup } from './svg-preserve'

describe('sanitizeMarkup', () => {
  it('returns untouched markup unchanged', () => {
    const markup = '<use href="#a" x="10"/>'
    expect(sanitizeMarkup(markup)).toEqual({ markup, stripped: false })
  })

  it('removes scripts and event handlers in any namespace', () => {
    const result = sanitizeMarkup(
      '<g onclick="alert(1)"><script>alert(2)</script>'
      + '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><script>alert(3)</script></div></foreignObject>'
      + '<a href="javascript:alert(4)"><rect width="2" height="2"/></a></g>',
    )
    expect(result.stripped).toBe(true)
    expect(result.markup).not.toContain('script')
    expect(result.markup).not.toContain('onclick')
    expect(result.markup).not.toContain('javascript:')
    expect(result.markup).toContain('<rect width="2" height="2"/>')
  })

  it('accepts a fragment that relies on the document prefixes', () => {
    const markup = '<use xlink:href="#a" inkscape:label="Layer 1"/>'
    expect(sanitizeMarkup(markup)).toEqual({ markup, stripped: false })
  })

  it('drops markup that cannot be parsed at all', () => {
    expect(sanitizeMarkup('<use href="#a"')).toEqual({ markup: '', stripped: true })
  })
})
