// SPDX-License-Identifier: Apache-2.0
// Nav-link states (docs/spec/motion.md, 9.30): one device for a nav link's hover and its
// active page, drawn as CSS on the link's own runs, so it is centred on the word at any
// length and never moves layout. The active page is drawn here (canvas, Present, every
// export); hover is the HTML export's `NAV_CSS`, which reads the custom properties set here.
import { NAV_STYLES, type TextElement } from '../types'
import { contrastRatio } from '../utils/color'
import { markerSvg, svgUrl, withAlpha } from '../animation/parts'
import { fnv1a } from '../animation/random'
import { isPlainColor } from './runs'

/** a box reaching `x` past the word on both sides: padding and an equal negative margin */
const box = (y: string, x: string, radius: string) => [
  `padding:${y} ${x}`,
  `margin:0 -${x}`,
  `border-radius:${radius}`,
  '-webkit-box-decoration-break:clone',
  'box-decoration-break:clone',
]

/** a mark under the word: bottom padding (inline layout ignores it) and a centred image */
const under = (image: string, size: string) => [
  'padding-bottom:.5em',
  `background-image:${image}`,
  'background-repeat:no-repeat',
  'background-position:50% 100%',
  `background-size:${size}`,
]

const BAR = 'linear-gradient(var(--nav-d),var(--nav-d))'

/** the text colour on a filled device: the text's own when it reads, else white or ink */
function onFill(fill: string, text: string): string {
  if (contrastRatio(fill, text) >= 4.5) return text
  return contrastRatio(fill, '#ffffff') >= contrastRatio(fill, '#111111') ? '#ffffff' : '#111111'
}

/**
 * The colour a nav link's glyphs are drawn in on its own page (undefined when its state
 * leaves them in the text colour). A transparent text (the design critic's ground page)
 * keeps its glyphs transparent.
 */
export function navInk(el: TextElement): string | undefined {
  const n = el.navState
  if (!n?.active || el.color === 'transparent') return undefined
  const c = navAccent(el)
  if (n.style === 'pill' || n.style === 'invert') return onFill(c, el.color)
  return ['bracket', 'slash', 'weight', 'color'].includes(n.style) ? c : undefined
}

/** the fill behind a nav link's glyphs on its own page: a pill's or block's chip */
export function navFill(el: TextElement): string | undefined {
  const n = el.navState
  return n?.active && (n.style === 'pill' || n.style === 'invert') ? navAccent(el) : undefined
}

/** the state's accent: its own colour, else the text colour */
const navAccent = (el: TextElement) =>
  el.navState?.color && isPlainColor(el.navState.color) ? el.navState.color : el.color

/** the device's share of the accent on hover, by style */
const TINT: Record<string, number> = { pill: 0.16, capsule: 0.5, dot: 0.5, bar: 0.5 }

/**
 * The CSS each run of a nav link carries (null without a nav state): the device at rest,
 * in full on the active page, and the custom properties hover reads (`--nav-c` the accent,
 * `--nav-t` its hover share).
 */
export function navRunCss(el: TextElement): string | null {
  const n = el.navState
  if (!n || !(NAV_STYLES as readonly string[]).includes(n.style)) return null
  const c = navAccent(el)
  const on = !!n.active
  const css = [`--nav-c:${c}`, `--nav-t:${withAlpha(c, TINT[n.style] ?? 0.55)}`]
  switch (n.style) {
    case 'pill':
    case 'invert':
      css.push(...(n.style === 'pill' ? box('.3em', '.75em', '999px') : box('.2em', '.45em', '0')))
      if (on) css.push(`background-color:${c}`)
      break
    case 'capsule':
      css.push(...box('.28em', '.8em', '999px'))
      if (on) css.push(`box-shadow:inset 0 0 0 1.5px ${c}`)
      break
    case 'dot':
      css.push(
        `--nav-d:${on ? c : 'var(--nav-t)'}`,
        ...under(
          'radial-gradient(circle closest-side,var(--nav-d) 92%,transparent)',
          on ? '.3em .3em' : '0 0',
        ),
      )
      break
    case 'bar':
      css.push(`--nav-d:${on ? c : 'var(--nav-t)'}`, ...under(BAR, on ? '1.3em .13em' : '0 .13em'))
      break
    case 'bracket':
      // a bar and two ticks each side
      css.push(
        'padding:0 .55em',
        'margin:0 -.55em',
        `--nav-d:${on ? c : 'transparent'}`,
        `background-image:${Array(6).fill(BAR).join(',')}`,
        'background-repeat:no-repeat',
        'background-position:0 50%,0 8%,0 92%,100% 50%,100% 8%,100% 92%',
        'background-size:.08em 84%,.3em .08em,.3em .08em,.08em 84%,.3em .08em,.3em .08em',
      )
      break
    case 'slash':
      css.push(
        'padding-left:.85em',
        'margin-left:-.85em',
        `--nav-d:${on ? c : 'transparent'}`,
        'background-image:linear-gradient(112deg,transparent 43%,var(--nav-d) 43% 57%,transparent 57%)',
        'background-repeat:no-repeat',
        'background-position:0 55%',
        'background-size:.5em .95em',
      )
      break
    case 'swash': {
      // a marker stroke behind the word: light on hover (drawing in), stronger when active
      const swash = svgUrl(markerSvg(c, on ? 0.6 : 0.3, -2, fnv1a(el.id)))
      css.push(
        'padding:0 .2em',
        'margin:0 -.2em',
        `background-image:${swash}`,
        'background-repeat:no-repeat',
        'background-position:0 0',
        `background-size:${on ? '100%' : '0%'} 100%`,
        '-webkit-box-decoration-break:clone',
        'box-decoration-break:clone',
      )
      break
    }
    case 'weight':
      if (on) css.push('font-weight:bolder')
      break
    case 'color':
      break
  }
  const ink = navInk(el)
  if (ink) css.push(`color:${ink}`)
  return css.join(';')
}

/**
 * The hover half (the HTML export, only when a page has a nav state): the device of a link
 * that is not the active page comes in while the pointer or keyboard focus is on it.
 */
const hover = (style: string, body: string) =>
  `:is(a:hover,a:focus-visible) [data-nav=${style}]:not([data-nav-on]){${body}}`

export const NAV_CSS = [
  '[data-nav]{transition:color .16s,background-color .16s,background-size .16s,box-shadow .16s}',
  '@media (prefers-reduced-motion:reduce){[data-nav]{transition:none}}',
  hover('pill', 'background-color:var(--nav-t)!important'),
  hover('invert', 'box-shadow:inset 0 0 0 2px var(--nav-c)!important'),
  hover('capsule', 'box-shadow:inset 0 0 0 1px var(--nav-t)!important'),
  hover('dot', 'background-size:.3em .3em!important'),
  hover('bar', 'background-size:.65em .13em!important'),
  hover('bracket', '--nav-d:var(--nav-t)!important'),
  hover('slash', '--nav-d:var(--nav-t)!important'),
  hover('swash', 'background-size:100% 100%!important'),
  hover('weight', 'color:var(--nav-c)!important'),
  hover('color', 'color:var(--nav-c)!important'),
].join('\n')
