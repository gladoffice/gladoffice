// SPDX-License-Identifier: Apache-2.0
// Hover and press in the style's numbers (docs/spec/editors/website-app.md, Semantic boxes and
// links: Hover and press in the style's numbers).
import { describe, expect, it } from 'vitest'
import type { InteractionStates } from '../../types'
import { cleanStates, isEasing, isInteractionStates } from '../../utils/states'
import { linkCss } from './semantic'

const STYLE: InteractionStates = {
  hover: { tint: 0.2, lift: 6, shadow: 20, duration: 320, easing: 'steps(2,end)' },
  press: { tint: 0.3, lift: -2, shadow: 0, duration: 90, easing: 'ease-in' },
}
const HC = String.raw`:is\(:hover,:focus-visible,:has\(\.gl-stretch:focus-visible\)\)`
const FC = String.raw`\.gl-hc:is\(:focus-visible,:has\(\.gl-stretch:focus-visible\)\)`
const HB = String.raw`:is\(:hover,:focus-visible\)`
const NP = String.raw`:not\(\.gl-np\)`
const ANY = String.raw`:is\(\.gl-np,:not\(\.gl-np\)\)`
/** the rules outside and inside the reduced-motion block */
const split = (css: string) => {
  const at = css.indexOf('@media (prefers-reduced-motion:reduce)')
  return at < 0 ? { moving: css, still: '' } : { moving: css.slice(0, at), still: css.slice(at) }
}
const lifted = (lift: string) => [
  // a pointer lifts the card only where it can hover; focus lifts it everywhere
  new RegExp(String.raw`@media \(hover:hover\)\{\.gl-hc:hover\{${lift}\}\}`),
  new RegExp(`${FC}\\{${lift}\\}`),
]

describe('hover and press in the style numbers', () => {
  it('without states the hovers keep the default numbers', () => {
    const { moving } = split(linkCss())
    for (const re of lifted('translate:0 -3px')) expect(moving).toMatch(re)
    expect(moving).toMatch(new RegExp(`\\.gl-hb${HB}::before\\{opacity:0.12\\}`))
    expect(moving).toContain('.gl-hc{transition:translate 200ms cubic-bezier(.2,.7,.3,1)}')
    expect(moving).toContain('transition:opacity 200ms cubic-bezier(.2,.7,.3,1)')
    expect(moving).not.toContain('drop-shadow')
  })

  it("the style's numbers reach the hover and press rules", () => {
    const { moving } = split(linkCss(undefined, STYLE))
    expect(moving).toMatch(new RegExp(`\\.gl-hb${HB}::before\\{opacity:0.2\\}`))
    for (const re of lifted(
      String.raw`translate:0 -6px;filter:drop-shadow\(0 6px 20px rgb\(0 0 0/\.16\)\)`,
    ))
      expect(moving).toMatch(re)
    expect(moving).toContain('transition:translate 320ms steps(2,end),filter 320ms steps(2,end)')
    expect(moving).toMatch(
      new RegExp(`\\.gl-ohb\\)${NP}${HB}:active::before\\{opacity:0.3;transition-duration:90ms`),
    )
    expect(moving).toMatch(new RegExp(`\\.gl-ohb\\)${NP}${HB}:active\\{translate:0 2px\\}`))
    expect(moving).toMatch(
      new RegExp(`\\.gl-hc${NP}${HC}:active\\{translate:0 2px;transition-duration:90ms`),
    )
  })

  it('a press outranks the hover', () => {
    // the press selector is the hover selector with :active added, so it wins while both hold
    const { moving } = split(linkCss(undefined, STYLE))
    expect(moving).toMatch(new RegExp(`\\.gl-hc${NP}${HC}:active\\{`))
    expect(moving).toMatch(new RegExp(`\\.gl-ohb\\)${NP}${HB}:active::before\\{`))
  })

  it('a button with a hover of its own still takes the default press', () => {
    const OHB = String.raw`:is\(\.gl-hb,\.gl-ohb\)`
    for (const css of [split(linkCss(undefined, STYLE)).moving, linkCss('always', STYLE)]) {
      expect(css).toMatch(new RegExp(`${OHB}::before\\{content:""`))
      expect(css).toMatch(new RegExp(`${OHB}${NP}${HB}:active::before\\{opacity:0.3`))
      expect(css).toMatch(new RegExp(`${OHB}${NP}${HB}:active\\{translate:0 2px\\}`))
      // its hover tint stays its own
      expect(css).not.toMatch(new RegExp(`${OHB}${HB}::before`))
    }
    // under never no press of its own plays: the still default press is for every button
    expect(linkCss('never', STYLE)).toMatch(
      new RegExp(`${OHB}${ANY}${HB}:active::before\\{opacity:0.3`),
    )
  })

  it('a press that does not move leaves a button still', () => {
    for (const lift of [0, 2]) {
      const st = cleanStates({ press: { lift } })
      expect(split(linkCss(undefined, st)).moving).not.toMatch(/\.gl-hb[^{]*:active\{/)
    }
  })

  it('reduced motion keeps the tints and drops every movement', () => {
    const { still } = split(linkCss(undefined, STYLE))
    expect(still).toContain('opacity:0.2')
    expect(still).toContain('opacity:0.3')
    expect(still).toContain('transition:none')
    // as specific as the moving press rules, and after them; a press of its own does not play
    // here, so the default press is for every link
    expect(still).toMatch(
      new RegExp(`:is\\(\\.gl-hc,\\.gl-ohc\\)${ANY}${HC}:active\\{translate:none\\}`),
    )
    expect(still).toMatch(
      new RegExp(`:is\\(\\.gl-hb,\\.gl-ohb\\)${ANY}${HB}:active\\{translate:none\\}`),
    )
    expect(still).not.toContain(':not(.gl-np):is(')
    expect(still).not.toContain('drop-shadow')
    expect(still).not.toContain('translate:0 ')
  })

  it('the still brightening waits for a device that hovers, focus brightens everywhere', () => {
    const hc = String.raw`:is\(\.gl-hc,\.gl-ohc\)`
    for (const css of [split(linkCss(undefined, STYLE)).still, linkCss('never', STYLE)]) {
      expect(css).toMatch(
        new RegExp(String.raw`@media \(hover:hover\)\{${hc}:hover\{filter:brightness\(1\.08\)\}\}`),
      )
      expect(css).toMatch(
        new RegExp(
          String.raw`${hc}:is\(:focus-visible,:has\(\.gl-stretch:focus-visible\)\)\{filter:brightness\(1\.08\)\}`,
        ),
      )
      // a bare hover brightens nothing outside the pointer query
      expect(css).not.toMatch(new RegExp(`${HC}\\{[^}]*brightness`))
    }
  })

  it('under never only the still rules are written', () => {
    const css = linkCss('never', STYLE)
    expect(css).not.toContain('@media (prefers-reduced-motion')
    // the one pointer query holds the still brightening
    expect(css.match(/hover:hover/g)).toHaveLength(1)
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
    // what CSS itself refuses
    for (const e of [
      'cubic-bezier(1.2,0,.5,1)',
      'cubic-bezier(-.1,0,.5,1)',
      'steps(0)',
      'steps(1,jump-none)',
      'cubic-bezier(.2,.7,.3)',
    ])
      expect(isEasing(e), e).toBe(false)
    for (const e of ['cubic-bezier(0,-0.5,1,1.5)', 'steps(2,jump-none)', 'steps(4)', 'linear'])
      expect(isEasing(e), e).toBe(true)
  })

  it('a long easing is refused at once', () => {
    const long = `cubic-bezier(${'1'.repeat(40000)}`
    const t = performance.now()
    expect(isEasing(long)).toBe(false)
    expect(isEasing(`cubic-bezier(.2,${'1'.repeat(60)},.3,1)`)).toBe(false)
    // Hang guard: refused by its length at once; backtracking through 40,000 digits takes seconds
    expect(performance.now() - t).toBeLessThan(1000)
  })

  it('numbers out of range are clamped', () => {
    const css = linkCss(undefined, {
      hover: { ...STYLE.hover, lift: 999, tint: 5, duration: -4 },
      press: STYLE.press,
    })
    expect(css).toContain('translate:0 -24px')
    expect(css).toMatch(new RegExp(`\\.gl-hb${HB}::before\\{opacity:0.4\\}`))
    expect(css).toContain('0ms steps(2,end)')
    expect(isInteractionStates({ ...STYLE, hover: { ...STYLE.hover, lift: 999 } })).toBe(false)
  })
})
