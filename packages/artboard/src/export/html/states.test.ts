// SPDX-License-Identifier: Apache-2.0
// Hover and press in the style's numbers (docs/spec/editors/website-app.md, Semantic boxes and
// links: Hover and press in the style's numbers).
import { describe, expect, it } from 'vitest'
import type { InteractionStates } from '../../types'
import { cleanStates, isInteractionStates } from '../../utils/states'
import { linkCss } from './semantic'

const STYLE: InteractionStates = {
  hover: { tint: 0.2, lift: 6, shadow: 20, duration: 320, easing: 'steps(2,end)' },
  press: { tint: 0.3, lift: -2, shadow: 0, duration: 90, easing: 'ease-in' },
}
const HC = String.raw`\.gl-hc:is\(:hover,:focus-visible,:has\(\.gl-stretch:focus-visible\)\)`
const HB = String.raw`\.gl-hb:is\(:hover,:focus-visible\)`
/** the rules outside and inside the reduced-motion block */
const split = (css: string) => {
  const at = css.indexOf('@media (prefers-reduced-motion:reduce)')
  return at < 0 ? { moving: css, still: '' } : { moving: css.slice(0, at), still: css.slice(at) }
}

describe('hover and press in the style numbers', () => {
  it('without states the hovers keep the default numbers', () => {
    const { moving } = split(linkCss())
    expect(moving).toMatch(new RegExp(`${HC}\\{translate:0 -3px\\}`))
    expect(moving).toMatch(new RegExp(`${HB}::before\\{opacity:0.12\\}`))
    expect(moving).toContain('.gl-hc{transition:translate 200ms cubic-bezier(.2,.7,.3,1)}')
    expect(moving).toContain('transition:opacity 200ms cubic-bezier(.2,.7,.3,1)')
    expect(moving).not.toContain('drop-shadow')
  })

  it("the style's numbers reach the hover and press rules", () => {
    const { moving } = split(linkCss(undefined, STYLE))
    expect(moving).toMatch(new RegExp(`${HB}::before\\{opacity:0.2\\}`))
    expect(moving).toMatch(
      new RegExp(
        `${HC}\\{translate:0 -6px;filter:drop-shadow\\(0 6px 20px rgb\\(0 0 0/\\.16\\)\\)\\}`,
      ),
    )
    expect(moving).toContain('transition:translate 320ms steps(2,end),filter 320ms steps(2,end)')
    expect(moving).toMatch(
      new RegExp(`${HB}:active::before\\{opacity:0.3;transition-duration:90ms`),
    )
    expect(moving).toMatch(new RegExp(`${HB}:active\\{translate:0 2px\\}`))
    expect(moving).toMatch(new RegExp(`${HC}:active\\{translate:0 2px;transition-duration:90ms`))
  })

  it('a press outranks the hover', () => {
    // the press selector is the hover selector with :active added, so it wins while both hold
    const { moving } = split(linkCss(undefined, STYLE))
    expect(moving).toMatch(new RegExp(`${HC}:active\\{`))
    expect(moving).toMatch(new RegExp(`${HB}:active::before\\{`))
  })

  it('a press that does not move leaves a button still', () => {
    const still = cleanStates({ press: { lift: 0 } })
    expect(split(linkCss(undefined, still)).moving).not.toMatch(new RegExp(`${HB}:active\\{`))
  })

  it('reduced motion keeps the tints and drops every movement', () => {
    const { still } = split(linkCss(undefined, STYLE))
    expect(still).toContain('opacity:0.2')
    expect(still).toContain('opacity:0.3')
    expect(still).toContain('transition:none')
    expect(still).toMatch(/:is\(\.gl-hc,\.gl-ohc\):is\([^{]*\):active\{translate:none\}/)
    expect(still).toMatch(
      /:is\(\.gl-hb,\.gl-ohb\):is\(:hover,:focus-visible\):active\{translate:none\}/,
    )
    expect(still).not.toContain('drop-shadow')
    expect(still).not.toContain('translate:0 ')
  })

  it('under never only the still rules are written', () => {
    const css = linkCss('never', STYLE)
    expect(css).not.toContain('@media (prefers-reduced-motion')
    expect(css).not.toContain('translate:0 ')
    expect(css).not.toContain('drop-shadow')
    expect(css).toContain('opacity:0.2')
    expect(css).toContain('filter:brightness(1.08)')
  })

  it('an easing that is not a timing function falls back', () => {
    const bad = {
      hover: { ...STYLE.hover, easing: 'ease}body{color:red' },
      press: { ...STYLE.press, easing: 'url(x)' },
    }
    const css = linkCss(undefined, bad)
    expect(css).not.toContain('color:red')
    expect(css).not.toContain('url(')
    expect(css).toContain('320ms cubic-bezier(.2,.7,.3,1)')
    expect(isInteractionStates(bad)).toBe(false)
    expect(isInteractionStates(STYLE)).toBe(true)
  })

  it('numbers out of range are clamped', () => {
    const css = linkCss(undefined, {
      hover: { ...STYLE.hover, lift: 999, tint: 5, duration: -4 },
      press: STYLE.press,
    })
    expect(css).toContain('translate:0 -24px')
    expect(css).toMatch(new RegExp(`${HB}::before\\{opacity:0.4\\}`))
    expect(css).toContain('0ms steps(2,end)')
    expect(isInteractionStates({ ...STYLE, hover: { ...STYLE.hover, lift: 999 } })).toBe(false)
  })
})
