// SPDX-License-Identifier: Apache-2.0
// Panel and timeline hit areas (docs/spec/svg-editor.md, Look: Hit areas).
import { describe, expect, it } from 'vitest'
import { editorCss, last, split } from './testing'

const css = editorCss()
const { plain, blocks } = split(css)
const C = 'var(--control-height)'

describe('hit areas', () => {
  it.each([
    ['.timeline-keyframe', '24px', '24px'],
    ['.keyframe-toggle', '24px', '24px'],
    ['.section-toggle', C, C],
    ['.layer-disclosure', '24px', C],
    ['.timeline-disclosure', '24px', C],
    ['.layer-toggle', C, C],
    ['.color-swatches button', '24px', '24px'],
    ['.gradient-ramp button', '24px', '24px'],
    ['.timeline-playhead::before', '16px', '16px'],
  ])('panel and timeline controls are 24 to 28 px: %s', (selector, width, height) => {
    expect(last(plain, `.gladoffice-svg ${selector}`, 'width')).toBe(width)
    expect(last(plain, `.gladoffice-svg ${selector}`, 'height')).toBe(height)
  })

  it.each([
    ['.color-slider-row input', 'height', '24px'],
    ['.bone-ik-one', 'min-height', C],
    ['.export-loop-option', 'min-height', C],
    ['.paint-kind-tabs button', 'min-height', C],
    ['.zoom-controls button', 'height', C],
    ['.export-dialog-close', 'min-height', C],
  ])('panel and timeline controls are 24 to 28 px: %s %s', (selector, property, value) => {
    expect(last(plain, `.gladoffice-svg ${selector}`, property)).toBe(value)
  })

  it('a coarse pointer raises buttons and rows to 44 px', () => {
    // one block, the last in the stylesheet, so it wins over every size above
    const coarse = blocks.filter((block) => block.prelude === '@media (pointer: coarse)')
    expect(coarse).toHaveLength(1)
    expect(blocks.at(-1)).toBe(coarse[0])
    expect(css.trimEnd().endsWith(`${coarse[0]!.body.trimEnd()}\n}`)).toBe(true)
    const body = coarse[0]!.body
    for (const selector of [
      '.tool-button',
      '.transport-buttons > button',
      '.layer-toggle',
      '.keyframe-toggle',
      '.section-toggle',
      '.menu-popover button',
      '.layer-row',
      '.bones-ik-row',
      '.timeline-row',
    ]) {
      const size = ['height', 'min-height'].map((name) =>
        last(body, `.gladoffice-svg ${selector}`, name),
      )
      expect(size, selector).toContain('44px')
    }
  })

  it('a coarse pointer grows the transport row to fit its buttons', () => {
    // the row is the toolbar's 40 px with a mouse; its buttons are 44 px with a coarse pointer
    expect(last(plain, '.gladoffice-svg .timeline-dock', 'grid-template-rows')).toBe(
      'var(--toolbar-height) minmax(0, 1fr)',
    )
    const coarse = blocks.find((block) => block.prelude === '@media (pointer: coarse)')!
    expect(last(coarse.body, '.gladoffice-svg .timeline-dock', 'grid-template-rows')).toBe(
      'auto minmax(0, 1fr)',
    )
  })

  it('a coarse pointer always shows layer eye and lock', () => {
    const eyeAndLock =
      /\.gladoffice-svg\s+\.layer-row:not\(:hover, :focus-within\)\s+\.layer-toggle:has\(\.ui-icon-eye, \.ui-icon-unlock\)\s*\{([^}]*)\}/
    // hidden until hover or focus with a mouse
    expect(plain.match(eyeAndLock)?.[1]).toMatch(/opacity:\s*0\s*;/)
    const coarse = blocks.find((block) => block.prelude === '@media (pointer: coarse)')!
    expect(coarse.body.match(eyeAndLock)?.[1]).toMatch(/opacity:\s*1\s*;/)
  })
})
