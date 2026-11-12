// SPDX-License-Identifier: Apache-2.0
// Panel and timeline hit areas (docs/spec/svg-editor.md, Look: Hit areas).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// a URL built from a variable, so the bundler leaves it alone
const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8')
const css = read('./global.css').replace(/\/\*[\s\S]*?\*\//g, '')

/** The stylesheet without its at-rule blocks, and the body of each at-rule block. */
function split(source: string): { plain: string; blocks: { prelude: string; body: string }[] } {
  let plain = ''
  const blocks: { prelude: string; body: string }[] = []
  let index = 0
  while (index < source.length) {
    const at = source.indexOf('@', index)
    if (at < 0) {
      plain += source.slice(index)
      break
    }
    plain += source.slice(index, at)
    const open = source.indexOf('{', at)
    let depth = 1
    let end = open + 1
    while (depth > 0 && end < source.length) {
      if (source[end] === '{') depth += 1
      else if (source[end] === '}') depth -= 1
      end += 1
    }
    blocks.push({ prelude: source.slice(at, open).trim(), body: source.slice(open + 1, end - 1) })
    index = end
  }
  return { plain, blocks }
}

/** The last value `property` takes in a rule whose selector list holds `selector`. */
function last(source: string, selector: string, property: string): string | undefined {
  let value: string | undefined
  for (const match of source.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]!.split(',').map((one) => one.trim().replace(/\s+/g, ' '))
    if (!selectors.includes(selector)) continue
    for (const declaration of match[2]!.split(';')) {
      const [name, ...rest] = declaration.split(':')
      if (name?.trim() === property) value = rest.join(':').trim()
    }
  }
  return value
}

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
})
