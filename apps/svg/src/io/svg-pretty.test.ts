// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { prettySvg } from './svg-pretty'

describe('prettySvg', () => {
  it('the artwork is one element per line and text content stays as it was', () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><style>.a{fill:red}\n.b{ }</style></defs>' +
      '<g   id="g"\n  class="x"><rect width="1" height="2"/><!-- note --><text x="1" xml:space="preserve">a  <tspan>b</tspan> c </text></g>' +
      '<title>Two  spaces</title><g></g></svg>'
    expect(prettySvg(source)).toBe(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">',
        '  <defs>',
        '    <style>.a{fill:red}\n.b{ }</style>',
        '  </defs>',
        '  <g id="g" class="x">',
        '    <rect width="1" height="2"/>',
        '    <!-- note -->',
        '    <text x="1" xml:space="preserve">a  <tspan>b</tspan> c </text>',
        '  </g>',
        '  <title>Two  spaces</title>',
        '  <g></g>',
        '</svg>',
        '',
      ].join('\n'),
    )
  })

  it('is the same however the input was indented, and is idempotent', () => {
    const flat = '<svg xmlns="http://www.w3.org/2000/svg"><g><path d="M0 0\n L1 1" fill="#000"/></g></svg>'
    const indented =
      '<svg xmlns="http://www.w3.org/2000/svg">\r\n  <g>\r\n\t<path d="M0 0\r\n L1 1"  fill="#000" />\r\n  </g>\r\n</svg>'
    const pretty = prettySvg(flat)
    expect(prettySvg(indented)).toBe(pretty)
    expect(prettySvg(pretty)).toBe(pretty)
    expect(pretty).toContain('<path d="M0 0  L1 1" fill="#000"/>')
    expect(pretty).not.toMatch(/[ \t]$|\r/m)
  })

  it('keeps an element holding text as it is and a value holding > whole', () => {
    const source = '<svg><a href="#x">see <b>this</b></a><g data-x="a>b"><rect/></g></svg>'
    expect(prettySvg(source)).toBe(
      '<svg>\n  <a href="#x">see <b>this</b></a>\n  <g data-x="a>b">\n    <rect/>\n  </g>\n</svg>\n',
    )
  })

  it('returns markup it cannot read as it is', () => {
    expect(prettySvg('<svg><g></svg>')).toBe('<svg><g></svg>\n')
  })
})
