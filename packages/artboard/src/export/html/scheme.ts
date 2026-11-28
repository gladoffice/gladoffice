// SPDX-License-Identifier: Apache-2.0
import { escapeMarkup } from '@gladoffice/platform/escape'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
/**
 * Light and dark in the web export (docs/spec/editors.md, Light and dark colours): each role
 * colour of the shown set becomes a CSS variable, `:root` holds the light set and the dark one
 * applies by `prefers-color-scheme` or `data-theme`; a small toggle switches and remembers.
 * The script sets one attribute and never sizes or lays out anything.
 */
import type { CanvasElement, ColorScheme, Page, SchemeName, SchemeRole } from '../../types'
import { SCHEME_ROLES } from '../../types'
import type { Timeline } from '../../animation/timeline-types'
import { shaderLoop } from '../../animation/shader-fill'
import { hexRgb, presetColors, presetOf } from '../../animation/shader-presets'
import { colorKey, contrastRatio, formatColor, parseColor } from '../../utils/color'
import {
  backdropOf,
  firstColour,
  isPanel,
  pageInScheme,
  placedElements,
  roleOfColour,
  shownSet,
  type ColourPairs,
  type PaintKind,
  type RoleMaps,
} from '../../utils/scheme'

/** the variable of a role */
const cssVar = (role: SchemeRole) => `--gc-${role}`
/**
 * `data-scheme-owner` of markup that already writes both schemes' colours itself (a
 * collapsed nav's menu, flow.ts): left as it is.
 */
export const SCHEME_KEPT = 'gc-kept'

/** a colour of the element `id` (null: the page) as the other scheme draws it */
export type OtherColour = (id: string | null, ink: boolean, colour: string) => string

/**
 * The other set's colour of each element's colour as the export writes it (`SchemeVars`
 * then the roles): unchanged for a `kept` element or a colour no role or pair names.
 */
export function otherColourOf(
  scheme: ColorScheme,
  pairs: ColourPairs,
  kept: ReadonlySet<string>,
  panels: ReadonlySet<string>,
): OtherColour {
  const other: SchemeName = shownSet(scheme) === 'light' ? 'dark' : 'light'
  const roles = roleOfColour(scheme)
  return (id, ink, colour) => {
    const c = parseColor(colour)
    if (!c || (id !== null && kept.has(id))) return colour
    const key = formatColor({ ...c, a: 1 })
    const kind: PaintKind = ink ? 'text' : id === null || panels.has(id) ? 'panel' : 'fill'
    const own = pairs.get(id ?? '')
    if (own)
      for (const k of [kind, ...(['text', 'fill', 'panel'] as const).filter((k) => k !== kind)]) {
        const to = own[k].get(key)
        if (to) return to
      }
    const role = roles[kind].get(key)
    return role ? scheme[other][role] : colour
  }
}

/**
 * Each shader background's step in `timeline` (of `page`) carries its colours in the other
 * scheme (`there`: the page in `other`, `pageInScheme`) when they differ, so the runtime draws
 * the scheme the page shows (shader.ts `o`, `od`); the timeline is changed in place.
 */
export function schemeShaders(timeline: Timeline, page: Page, there: Page, other: SchemeName) {
  const colours = new Map<string, string>()
  for (const { el } of placedElements(there.elements)) {
    const loop = shaderLoop(el)
    if (loop) colours.set(el.id, String(loop.params!.colors))
  }
  const shown = new Map(placedElements(page.elements).map(({ el }) => [el.id, el]))
  const { auto, clicks, camera, loops, hover, scroll, scrub } = timeline
  for (const step of [auto, ...clicks, camera, loops, hover, scroll, scrub].flatMap(
    (g) => g ?? [],
  )) {
    const el = step.gl && shown.get(step.id)
    const loop = el && shaderLoop(el)
    const to = colours.get(step.id)
    if (!step.gl || !loop || to === undefined || to === loop.params!.colors) continue
    const o = presetColors(presetOf(loop.params!.preset), to).flatMap(hexRgb)
    step.gl = { ...step.gl, o, od: other === 'dark' }
  }
}

/** where the visitor's choice is kept */
export const SCHEME_KEY = 'gladoffice.export.colorScheme'

/** a colour token in CSS text; `url(…)` is matched whole so nothing inside it changes */
const TOKEN = /url\((?:"[^"]*"|'[^']*'|[^)]*)\)|(#[0-9a-f]{3,8}\b|rgba?\([^()]*\))/gi

/** CSS properties whose colour is a text's ink; every other colour is a fill's */
const INK =
  /^(color|caret-color|accent-color|text-decoration-color|-webkit-text-fill-color|column-rule-color)$/i

/** the property a declaration at `offset` of CSS text sets (`prop` of a lone value) */
function propertyAt(text: string, offset: number, prop?: string): string {
  if (prop) return prop
  const start = Math.max(text.lastIndexOf(';', offset), text.lastIndexOf('{', offset)) + 1
  return text.slice(start, text.indexOf(':', start)).trim()
}

/** the variable (`--gc-…`) a colour (`#rrggbb`) of a kind is written as, or none */
type Lookup = (kind: PaintKind, key: string) => string | undefined

/**
 * CSS text with each role colour of `roles` written as its variable (an ink's role in
 * `color`, a fill's elsewhere); `prop` names the property of a lone value. `lookup` names
 * the variable of an element's own colours first (`SchemeVars.lookup`).
 */
export function schemeCss(
  text: string,
  roles: RoleMaps,
  prop?: string,
  fill: 'fill' | 'panel' = 'fill',
  lookup?: Lookup,
): string {
  return text.replace(TOKEN, (match: string, colour: string | undefined, offset: number) => {
    if (!colour) return match
    const c = parseColor(colour)
    if (!c) return match
    const kind = INK.test(propertyAt(text, offset, prop)) ? 'text' : fill
    const key = formatColor({ ...c, a: 1 })
    const role = roles[kind].get(key)
    const name = lookup?.(kind, key) ?? (role && cssVar(role))
    if (!name) return match
    return c.a >= 1
      ? `var(${name})`
      : `color-mix(in srgb, var(${name}) ${Math.round(c.a * 1000) / 10}%, transparent)`
  })
}

/**
 * The colours of a page that differ between the schemes and are not a role's (Every other
 * colour, Readable in both): per element, the shown colour → the other set's
 * (`schemePairs`); each distinct pair becomes a variable `--gc-x<n>` with both values.
 */
export class SchemeVars {
  readonly #names = new Map<string, string>()
  readonly #pairs: [string, string][] = []
  constructor(
    readonly scheme: ColorScheme,
    readonly pairs: ColourPairs,
  ) {}

  /** the variables of the element `id`'s colours (null: no element) */
  lookup(id: string | null): Lookup | undefined {
    const own = this.pairs.get(id ?? '')
    if (!own) return undefined
    const shown = shownSet(this.scheme)
    const other: SchemeName = shown === 'light' ? 'dark' : 'light'
    const roles = roleOfColour(this.scheme)
    return (kind, key) => {
      const order: PaintKind[] = [
        kind,
        ...(['text', 'fill', 'panel'] as const).filter((k) => k !== kind),
      ]
      for (const k of order) {
        const to = own[k].get(key)
        if (!to) continue
        const role = roles[k].get(key)
        if (role && this.scheme[other][role] === to) return cssVar(role)
        return this.#name(key, to)
      }
      return undefined
    }
  }

  #name(from: string, to: string): string {
    const k = `${from}>${to}`
    let name = this.#names.get(k)
    if (!name) {
      name = `--gc-x${this.#pairs.length}`
      this.#names.set(k, name)
      this.#pairs.push([from, to])
    }
    return name
  }

  /** the variables' two values, held where the roles' are */
  css(): string {
    if (!this.#pairs.length) return ''
    const shown = shownSet(this.scheme)
    const of = (set: SchemeName) =>
      this.#pairs.map(([from, to], i) => `--gc-x${i}:${set === shown ? from : to}`).join(';')
    const dark = of('dark')
    return (
      `:root{${of('light')}}` +
      `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${dark}}}` +
      `:root[data-theme="dark"]{${dark}}`
    )
  }
}

/** SVG paint that can take a variable once it is a style property */
const PAINT = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color']

/**
 * Markup with each role colour written as its variable: inline styles, `<style>` blocks, and
 * SVG paint attributes (moved into the element's style, where variables work). The elements
 * `kept` (`keptElements`: on a picture or a colour of their own) stay as they are; the fills
 * of `panels` (cards and grounds) stand only for panel roles.
 */
export function schemeMarkup(
  html: string,
  roles: RoleMaps,
  kept: ReadonlySet<string> = new Set(),
  panels: ReadonlySet<string> = new Set(),
  vars?: SchemeVars,
): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(html)
  // a part moved out of its element (a ground's hover fill drawn by its frame, semantic.ts)
  // keeps its element's colours; a hover fill a button draws for its label (`data-for`) takes
  // the label's, whose effect sets the colour (motion.md, 9.32 and 9.33)
  const owner = (el: Element) => {
    const part = el.closest('[data-motion-part][data-for]')
    if (part) return part.getAttribute('data-for') ?? ''
    const o = el.closest('[data-scheme-owner],[data-el-id]')
    return o?.getAttribute('data-scheme-owner') ?? o?.getAttribute('data-el-id') ?? ''
  }
  const fillOf = (el: Element) => (panels.has(owner(el)) ? 'panel' : 'fill')
  const lookup = (el: Element) => vars?.lookup(owner(el) || null)
  const left = (el: Element) => kept.has(owner(el)) || owner(el) === SCHEME_KEPT
  for (const style of Array.from(tpl.content.querySelectorAll('style')))
    if (!left(style))
      style.textContent = schemeCss(
        style.textContent ?? '',
        roles,
        undefined,
        fillOf(style),
        lookup(style),
      )
  for (const el of Array.from(tpl.content.querySelectorAll('*'))) {
    if (left(el)) continue
    const fill = fillOf(el)
    const own = lookup(el)
    const style = el.getAttribute('style')
    let next = style === null ? null : schemeCss(style, roles, undefined, fill, own)
    for (const prop of PAINT) {
      const value = el.getAttribute(prop)
      if (value === null) continue
      const written = schemeCss(value, roles, prop, fill, own)
      if (written === value) continue
      // a style that sets the property already wins over the attribute
      if (next && new RegExp(`(^|;)\\s*${prop}\\s*:`, 'i').test(next)) continue
      el.removeAttribute(prop)
      next = `${next ? next.replace(/;?\s*$/, ';') : ''}${prop}:${written}`
    }
    if (next !== null && next !== style) el.setAttribute('style', next)
  }
  return tpl.innerHTML
}

/**
 * Markup with each texture whose tile differs in the other scheme written twice (Textures):
 * the shown tile marked `data-gc-set="<shown>"`, a copy with the other tile `data-gc-set=
 * "<other>"`; the page's tile layer, a CSS-tiled box and an SVG pattern's picture alike. A
 * texture dropped in the other scheme is only marked.
 */
export function schemeTextures(html: string, page: Page, scheme: ColorScheme): string {
  const shown = shownSet(scheme)
  const other: SchemeName = shown === 'light' ? 'dark' : 'light'
  const there = pageInScheme(page, scheme, other)
  if (there === page) return html
  const fills = (els: CanvasElement[], out = new Map<string, string>()) => {
    for (const el of els) {
      if (el.type === 'group') fills(el.children, out)
      if (el.type === 'shape' && el.fillImage?.texture) out.set(el.id, el.fillImage.src)
    }
    return out
  }
  const before = fills(page.elements)
  const after = fills(there.elements)
  /** shown tile → other tile ('' when dropped), with the nodes' scope */
  const swaps: { scope: string | null; from: string; to: string }[] = []
  const bg = page.backgroundImage
  if (bg?.texture && there.backgroundImage?.src !== bg.src)
    swaps.push({ scope: null, from: bg.src, to: there.backgroundImage?.src ?? '' })
  for (const [id, src] of before)
    if (after.get(id) !== src) swaps.push({ scope: id, from: src, to: after.get(id) ?? '' })
  if (!swaps.length) return html
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(html)
  const owner = (el: Element) => el.closest('[data-el-id]')?.getAttribute('data-el-id') ?? null
  for (const node of Array.from(tpl.content.querySelectorAll('[style], image'))) {
    const style = node.getAttribute('style') ?? ''
    const href = node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? ''
    const swap = swaps.find(
      (w) =>
        (w.scope === null ? node.hasAttribute('data-bg-image') : owner(node) === w.scope) &&
        (href === w.from || style.includes(w.from)),
    )
    if (!swap) continue
    node.setAttribute('data-gc-set', shown)
    if (!swap.to) continue
    const copy = node.cloneNode(true) as Element
    copy.setAttribute('data-gc-set', other)
    if (style.includes(swap.from)) copy.setAttribute('style', style.split(swap.from).join(swap.to))
    for (const attr of ['href', 'xlink:href'])
      if (copy.getAttribute(attr) === swap.from) copy.setAttribute(attr, swap.to)
    node.after(copy)
  }
  return tpl.innerHTML
}

/** the tiles of the set not in effect are hidden, by the system's scheme and by `data-theme` */
const TILE_SETS =
  `@media not (prefers-color-scheme:dark){:root:not([data-theme="dark"]) [data-gc-set="dark"]{display:none}}` +
  `:root[data-theme="light"] [data-gc-set="dark"]{display:none}` +
  `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) [data-gc-set="light"]{display:none}}` +
  `:root[data-theme="dark"] [data-gc-set="light"]{display:none}`

const declarations = (scheme: ColorScheme, set: SchemeName) =>
  SCHEME_ROLES.map((r) => `${cssVar(r)}:${scheme[set][r]}`).join(';')

const ICON = (cls: string, body: string) =>
  `<svg class="${cls}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const SUN = ICON(
  'gc-sun',
  '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
)
const MOON = ICON('gc-moon', '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>')

/** applies a stored choice before the first paint; the toggle flips and keeps it */
const SCRIPT = `(function(){var r=document.documentElement,k=${JSON.stringify(SCHEME_KEY)};try{var s=localStorage.getItem(k);if(s==='light'||s==='dark')r.setAttribute('data-theme',s)}catch(e){}document.addEventListener('click',function(e){var b=e.target&&e.target.closest&&e.target.closest('[data-scheme-toggle]');if(!b)return;var t=r.getAttribute('data-theme');var d=t?t==='dark':!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);var n=d?'light':'dark';r.setAttribute('data-theme',n);try{localStorage.setItem(k,n)}catch(e){}})})()`

export interface SchemeExport {
  scheme: ColorScheme
  /** role colour (`#rrggbb`) → role, for `schemeMarkup` and `schemeCss` */
  roles: RoleMaps
  /** the variables of both sets and the toggle's look */
  css: string
  /** the head script */
  script: string
  /** the toggle button (placed in its row by `schemeRow`) */
  toggle: string
}

/**
 * The style of the toggle's row on `page` (`width` × `height`): the footer's colours, the
 * fill of the lowest shape that spans the page's width and reaches its bottom (else the
 * page background), the icon in the colour of a text on it (else the text role, or black or
 * white on a colour that stays), each written as the scheme writes it.
 */
export function schemeRowStyle(
  page: Page,
  width: number,
  height: number,
  scheme: SchemeExport,
  kept: ReadonlySet<string>,
  vars?: SchemeVars,
): string {
  const all = placedElements(page.elements)
  let footer: { id: string; fill: string; panel: boolean } | null = null
  all.forEach(({ el, x, y }) => {
    if (el.type !== 'shape' || el.hidden || (el.opacity ?? 1) < 1) return
    const c = parseColor(firstColour(el.fill))
    if (!c || c.a < 1 || typeof el.fill !== 'string') return
    if (x <= 1 && x + el.width >= width - 1 && y + el.height >= height - 1)
      footer = { id: el.id, fill: el.fill, panel: isPanel(el) }
  })
  const f = footer as { id: string; fill: string; panel: boolean } | null
  const fill = f?.fill ?? (typeof page.background === 'string' ? page.background : '#ffffff')
  const fillKept = f ? kept.has(f.id) : !colorKey(fill) || !scheme.roles.panel.has(colorKey(fill)!)
  const background = fillKept
    ? `background:${fill}`
    : schemeCss(
        `background:${fill}`,
        scheme.roles,
        undefined,
        f && !f.panel ? 'fill' : 'panel',
        vars?.lookup(f?.id ?? null),
      )
  // the icon: a text that lies on the footer
  const text = f
    ? all.find(
        ({ el }, i) =>
          el.type === 'text' && !el.hidden && el.text.trim() && backdropOf(all, i)?.id === f.id,
      )?.el
    : undefined
  const ink = text?.type === 'text' && colorKey(text.color) ? text.color : null
  const solid = colorKey(fill) ?? '#ffffff'
  const contrast =
    contrastRatio(solid, '#ffffff') >= contrastRatio(solid, '#000000') ? '#ffffff' : '#000000'
  const color =
    ink && text
      ? kept.has(text.id)
        ? `color:${ink}`
        : schemeCss(`color:${ink}`, scheme.roles, undefined, 'fill', vars?.lookup(text.id))
      : fillKept
        ? `color:${contrast}`
        : 'color:var(--gc-text)'
  return `${background};${color}`
}

/**
 * The toggle's row after the page (Web export): `style` gives the footer's colours, already
 * written with the scheme's variables.
 */
export const schemeRow = (toggle: string, style: string) =>
  `<div class="gc-scheme-row" style="${style.replace(/"/g, '&quot;')}">${toggle}</div>`

/** What a page of a website or app needs for both schemes; `label` names the toggle. */
export function schemeExport(scheme: ColorScheme, label: string): SchemeExport {
  const dark = `${declarations(scheme, 'dark')};color-scheme:dark`
  /** in dark the toggle shows the sun (to go light) */
  const icons = (root: string) =>
    `${root} .gc-scheme .gc-sun{display:block}${root} .gc-scheme .gc-moon{display:none}`
  const css =
    `:root{${declarations(scheme, 'light')};color-scheme:light dark}` +
    `:root[data-theme="light"]{color-scheme:light}` +
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${dark}}` +
    `${icons(':root:not([data-theme="light"])')}}` +
    `:root[data-theme="dark"]{${dark}}${icons(':root[data-theme="dark"]')}` +
    // the toggle's row after the page, in the footer's colours (its style, `schemeRow`)
    `.gc-scheme-row{display:flex;justify-content:flex-end;align-items:center;box-sizing:border-box;` +
    `flex:0 0 100%;width:100%;padding:8px 16px}` +
    `.gc-scheme{width:44px;height:44px;padding:0;margin:0;flex:none;` +
    `border:1px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:22px;` +
    `background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;` +
    `cursor:pointer}.gc-scheme:hover{border-color:currentColor}` +
    `.gc-scheme:focus-visible{outline:2px solid currentColor;outline-offset:2px}` +
    `.gc-scheme .gc-sun{display:none}@media print{.gc-scheme-row{display:none}}` +
    TILE_SETS
  const text = escapeMarkup(label)
  return {
    scheme,
    roles: roleOfColour(scheme),
    css,
    script: SCRIPT,
    toggle: `<button type="button" class="gc-scheme" data-scheme-toggle aria-label="${text}" title="${text}">${MOON}${SUN}</button>`,
  }
}
