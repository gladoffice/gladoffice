// SPDX-License-Identifier: Apache-2.0
/**
 * Light and dark in the web export (docs/spec/editors.md, Light and dark colours): each role
 * colour of the shown set becomes a CSS variable, `:root` holds the light set and the dark one
 * applies by `prefers-color-scheme` or `data-theme`; a small toggle switches and remembers.
 * The script sets one attribute and never sizes or lays out anything.
 */
import type { CanvasElement, ColorScheme, Page, SchemeName, SchemeRole } from '../../types'
import { SCHEME_ROLES } from '../../types'
import { formatColor, parseColor } from '../../utils/color'
import { pageInScheme, roleOfColour, shownSet, type RoleMaps } from '../../utils/scheme'

/** the variable of a role */
const cssVar = (role: SchemeRole) => `--gc-${role}`
/** where the visitor's choice is kept */
export const SCHEME_KEY = 'gladoffice-color-scheme'

/** a colour token in CSS text; `url(…)` is matched whole so nothing inside it changes */
const TOKEN = /url\((?:"[^"]*"|'[^']*'|[^)]*)\)|(#[0-9a-f]{3,8}\b|rgba?\([^()]*\))/gi

/** CSS properties whose colour is a text's ink; every other colour is a fill's */
const INK = /^(color|caret-color|text-decoration-color|-webkit-text-fill-color|column-rule-color)$/i

/** the property a declaration at `offset` of CSS text sets (`prop` of a lone value) */
function propertyAt(text: string, offset: number, prop?: string): string {
  if (prop) return prop
  const start = Math.max(text.lastIndexOf(';', offset), text.lastIndexOf('{', offset)) + 1
  return text.slice(start, text.indexOf(':', start)).trim()
}

/**
 * CSS text with each role colour of `roles` written as its variable (an ink's role in
 * `color`, a fill's elsewhere); `prop` names the property of a lone value.
 */
export function schemeCss(
  text: string,
  roles: RoleMaps,
  prop?: string,
  fill: 'fill' | 'panel' = 'fill',
): string {
  return text.replace(TOKEN, (match: string, colour: string | undefined, offset: number) => {
    if (!colour) return match
    const c = parseColor(colour)
    if (!c) return match
    const kind = INK.test(propertyAt(text, offset, prop)) ? 'text' : fill
    const role = roles[kind].get(formatColor({ ...c, a: 1 }))
    if (!role) return match
    return c.a >= 1
      ? `var(${cssVar(role)})`
      : `color-mix(in srgb, var(${cssVar(role)}) ${Math.round(c.a * 1000) / 10}%, transparent)`
  })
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
): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  const owner = (el: Element) => el.closest('[data-el-id]')?.getAttribute('data-el-id') ?? ''
  const fillOf = (el: Element) => (panels.has(owner(el)) ? 'panel' : 'fill')
  for (const style of Array.from(tpl.content.querySelectorAll('style')))
    if (!kept.has(owner(style)))
      style.textContent = schemeCss(style.textContent ?? '', roles, undefined, fillOf(style))
  for (const el of Array.from(tpl.content.querySelectorAll('*'))) {
    if (kept.has(owner(el))) continue
    const fill = fillOf(el)
    const style = el.getAttribute('style')
    let next = style === null ? null : schemeCss(style, roles, undefined, fill)
    for (const prop of PAINT) {
      const value = el.getAttribute(prop)
      if (value === null) continue
      const written = schemeCss(value, roles, prop, fill)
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
  tpl.innerHTML = html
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
  /** the toggle button */
  toggle: string
}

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
    `.gc-scheme{position:fixed;left:12px;bottom:12px;z-index:30;width:36px;height:36px;padding:0;` +
    `border:1px solid var(--gc-line);border-radius:18px;background:var(--gc-surface);color:var(--gc-text);` +
    `display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:.9}` +
    `.gc-scheme:hover{opacity:1}.gc-scheme:focus-visible{outline:2px solid var(--gc-primary);outline-offset:2px}` +
    `.gc-scheme .gc-sun{display:none}@media print{.gc-scheme{display:none}}` +
    TILE_SETS
  const text = label.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return {
    scheme,
    roles: roleOfColour(scheme),
    css,
    script: SCRIPT,
    toggle: `<button type="button" class="gc-scheme" data-scheme-toggle aria-label="${text}" title="${text}">${MOON}${SUN}</button>`,
  }
}
