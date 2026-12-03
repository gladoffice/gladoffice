// SPDX-License-Identifier: Apache-2.0
// The default hovers and presses of a web export in the style's numbers (docs/spec/editors/
// website-app.md, Hover and press in the style's numbers; stylepick.md 5.8.8): CSS only.
import type { InteractionStates, StateLook } from '../../types'

/** the hover kinds: text links, links on a run of text, buttons, pictures and cards */
export type Kind = 'ht' | 'hr' | 'hb' | 'hc'

/** a button hovered or focused; a card or picture hovered, focused or its link focused */
const HB = ':is(:hover,:focus-visible)'
const HC = ':is(:hover,:focus-visible,:has(.gl-stretch:focus-visible))'
/** a card or picture focused, or its link: lifts on any device */
const FC = ':is(:focus-visible,:has(.gl-stretch:focus-visible))'
/** a link with a press of its own (`gl-np`) plays only that press, where presses play */
const OWN_PRESS = ':not(.gl-np)'
/** with or without a press of its own: as specific as `OWN_PRESS`, so still rules still win */
const ANY_PRESS = ':is(.gl-np,:not(.gl-np))'

const px = (n: number) => `${n || 0}px`
const timing = (s: StateLook) => `${s.duration}ms ${s.easing}`
/** a press keeps its own pace while it holds */
const pace = (s: StateLook) =>
  `transition-duration:${s.duration}ms;transition-timing-function:${s.easing}`

/**
 * The hover and press rules of the kinds `k` names (a selector per kind), `st` already clean
 * (`cleanStates`). Moving: a picture or a card lifts `hover.lift` px and casts a drop shadow of
 * `hover.shadow` px, the button tint fades in to `hover.tint`; a press deepens the tint and
 * moves to `press.lift`. Still: nothing moves (a card brightens instead), the tints stay and
 * every change is at once. A press selector is its hover selector with `:active`, so it wins.
 * The pointer lift (and the still brightening) waits for a device that hovers (`hover:hover`),
 * so a tap on a phone does not leave a card lifted or bright; focus does both on any device.
 */
export function hoverRules(
  k: (kind: Kind) => string,
  still: boolean,
  st: InteractionStates,
  /**
   * the kinds a button's press plays on: a press is not a hover, so a button with a hover of
   * its own (`gl-ohb`) still takes the default press while moving
   */
  pk: (kind: Kind) => string = k,
) {
  const { hover: h, press: p } = st
  // a still page plays no press of its own, so the default press is for every link there
  const NP = still ? ANY_PRESS : OWN_PRESS
  const shadow =
    h.shadow > 0 ? `drop-shadow(0 ${px(Math.max(0, h.lift))} ${px(h.shadow)} rgb(0 0 0/.16))` : ''
  const lift = `{translate:0 ${px(-h.lift)}${shadow ? `;filter:${shadow}` : ''}}`
  const moves = still
    ? // as specific as the moving press rules, and after them
      `${k('hb')}${NP}${HB}:active{translate:none}${k('hc')}{transition:none}${k('hc')}${HC}{translate:none}` +
      `@media (hover:hover){${k('hc')}:hover{filter:brightness(1.08)}}${k('hc')}${FC}{filter:brightness(1.08)}` +
      `${k('hc')}${NP}${HC}:active{translate:none}`
    : // a button never rises: it sinks on a press that sinks
      (p.lift < 0
        ? `${pk('hb')}{transition:translate ${timing(p)}}${pk('hb')}${NP}${HB}:active{translate:0 ${px(-p.lift)}}`
        : '') +
      `${k('hc')}{transition:translate ${timing(h)}${shadow ? `,filter ${timing(h)}` : ''}}` +
      `@media (hover:hover){${k('hc')}:hover${lift}}${k('hc')}${FC}${lift}` +
      `${k('hc')}${NP}${HC}:active{translate:0 ${px(-p.lift)};${pace(p)}}`
  return `
${k('ht')}:is(:hover,:focus-visible) [style*="text-decoration"]{text-decoration-line:underline!important;text-decoration-thickness:.07em!important;text-underline-offset:.2em!important}
${k('hr')}:is(:hover,:focus-visible),${k('hr')}:is(:hover,:focus-visible) *{text-decoration-line:underline!important;text-decoration-thickness:.07em!important;text-underline-offset:.2em!important}
${pk('hb')}::before{content:"";position:absolute;inset:0;border-radius:inherit;background:oklch(from var(--gl-ink,currentColor) clamp(0, calc((0.56 - l) * 1000), 1) 0 h);opacity:0;transition:${still ? 'none' : `opacity ${timing(h)}`};pointer-events:none}
${k('hb')}${HB}::before{opacity:${h.tint}}
${pk('hb')}${NP}${HB}:active::before{opacity:${p.tint}${still ? '' : `;${pace(p)}`}}
${moves}
`
}
