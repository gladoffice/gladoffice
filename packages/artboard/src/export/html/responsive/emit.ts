// SPDX-License-Identifier: Apache-2.0
// Responsive websites (docs/spec/responsive-web.md, Emitting HTML and CSS): the export's
// own rendered page, moved from absolute boxes into sections, rows, columns, boxes and
// canvases. Only CSS lays it out; nothing here runs in the exported page.
import { webStack } from '@gladoffice/fonts/fallback'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { CanvasElement, Page } from '../../../types'
import { isPlainColor } from '../../../text/runs'
import { contrastRatio, parseColor } from '../../../utils/color'
import {
  responsiveLayout,
  type Floater,
  type RBox,
  type RNode,
  type RPage,
} from '../../../layout/cut'

/** px in inline styles become design units of the box they are in */
const PX = /(-?\d*\.?\d+)px\b/g

const r4 = (n: number) => Math.round(n * 1e4) / 1e4
const pct = (part: number, whole: number) => `${r4(whole ? (part / whole) * 100 : 0)}%`
/** a design length that scales with the viewport (never above the design, never under 45 %) */
const g = (n: number) => `calc(${r4(n)} * var(--g))`

/** the minimum size of text designed at `n` px (docs/spec/responsive-web.md, Breakpoints) */
function minFontSize(n: number): number {
  if (n <= 16) return n
  if (n <= 22) return Math.max(15, 0.9 * n)
  return Math.min(n, 12 + 0.36 * n)
}

function unitsInStyles(root: Element): void {
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[style]'))) {
    const s = node.getAttribute('style')!
    if (s.includes('px'))
      node.setAttribute(
        'style',
        s.replace(PX, (_, n) => `calc(${n} * var(--u))`),
      )
  }
}

interface Placed {
  el: CanvasElement
  x: number
  y: number
  /** paint order */
  z: number
}

function elementsById(page: Page): Map<string, Placed> {
  const out = new Map<string, Placed>()
  const walk = (els: CanvasElement[], dx: number, dy: number) => {
    for (const el of els) {
      out.set(el.id, { el, x: el.x + dx, y: el.y + dy, z: out.size })
      if (el.type === 'group') walk(el.children, el.x + dx, el.y + dy)
    }
  }
  walk(page.elements, 0, 0)
  return out
}

/** the CSS of a responsive page (docs/spec/responsive-web.md, Breakpoints) */
export const RESPONSIVE_CSS = `
html{overflow-x:hidden}
.artboard-frame{width:100%}
.r-page{position:relative;width:100%;overflow:clip}
.r-sec{position:relative;margin-top:var(--gap,0);min-height:var(--mh,0);overflow:clip}
.r-wrap{position:relative;box-sizing:border-box;max-width:var(--max);margin:0 auto;padding:var(--pt,0) var(--pr,0) var(--pb,0) var(--pl,0)}
.r-ground{position:absolute!important;inset:0;width:100%!important;height:100%!important;left:0!important;top:0!important;transform:none!important}
.r-ground img,.r-bg img{object-fit:cover!important;width:100%!important;height:100%!important;left:0!important;top:0!important;transform:none!important}
.r-back{position:absolute!important;height:auto!important;container-type:inline-size}
.r-r{display:flex;flex-direction:column;align-items:flex-start}
.r-r>*{margin-left:var(--ml,0);width:var(--w,100%);margin-top:var(--mt,0)}
.r-c{display:grid;grid-template-columns:var(--cols);align-items:start}
.r-c>*{grid-column:var(--c);margin-top:var(--mt,0)}
.r-leaf{position:relative!important;left:auto!important;top:auto!important}
.r-t{height:auto!important}
.r-art{height:auto!important;aspect-ratio:var(--ar);container-type:inline-size}
.r-thin{min-height:1px}
.r-box,.r-grp{position:relative!important;left:auto!important;top:auto!important;height:auto!important;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;min-height:var(--bh,0);padding:var(--pt,0) var(--pr,0) var(--pb,0) var(--pl,0)}
.r-box>.r-bg{position:absolute!important;inset:0;left:0!important;top:0!important;width:100%!important;height:100%!important;z-index:0}
.r-box>:not(.r-bg),.r-grp>*{position:relative;z-index:1}
.r-box>.r-fl,.r-leaf>.r-fl,.r-grp>.r-fl{position:absolute!important}
.r-fl.r-over{z-index:2}
img[src=""]{visibility:hidden}
.r-cv{position:relative;aspect-ratio:var(--ar);container-type:inline-size}
.r-cv>[data-el-id],.r-cv>a{position:absolute!important}
.r-menu{display:none}
@media (max-width:1023.98px){
.r-nl{display:none!important}
.r-menu{display:block;position:absolute;top:var(--mtop,12px);inset-inline-end:16px;z-index:20}
.r-menu>summary{list-style:none;cursor:pointer;width:44px;height:44px;display:flex;align-items:center;justify-content:center;border-radius:8px}
.r-menu>summary::-webkit-details-marker{display:none}
.r-menu>summary i,.r-menu>summary i::before,.r-menu>summary i::after{display:block;width:22px;height:2px;background:var(--menu-fg);position:relative;content:''}
.r-menu>summary i::before{position:absolute;top:-7px}
.r-menu>summary i::after{position:absolute;top:7px}
.r-menu>summary:focus-visible{outline:2px solid var(--menu-fg)}
.r-menu nav{position:absolute;inset-inline-end:0;top:48px;box-sizing:border-box;width:max-content;min-width:min(220px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:calc(100vh - 96px);max-height:calc(100dvh - 96px);overflow-y:auto;overscroll-behavior:contain;padding:8px 0;background:var(--menu-bg);box-shadow:0 12px 32px -12px rgba(0,0,0,.35);border-radius:10px}
.r-menu nav a{display:flex!important;align-items:center;box-sizing:border-box;min-height:44px;padding:10px 20px;font-size:17px;line-height:1.3;overflow-wrap:anywhere;color:var(--menu-fg)!important;text-decoration:none;font-family:var(--menu-font)}
.r-menu nav a[aria-current]{font-weight:700}
.r-menu nav a:focus-visible{outline:2px solid var(--menu-fg);outline-offset:-4px}
}
@media (min-width:640px) and (max-width:1023.98px){
.r-c.r-c4{grid-template-columns:repeat(2,minmax(0,1fr));column-gap:calc(40 * var(--g));row-gap:calc(48 * var(--g))}
.r-c.r-c4>*{grid-column:auto}
}
@media (max-width:639.98px){
.r-wrap{padding-left:20px;padding-right:20px;padding-top:max(32px,var(--pt,0));padding-bottom:max(32px,var(--pb,0))}
.r-sec{min-height:0}
.r-c.r-stack{display:flex;flex-direction:column;align-items:stretch;row-gap:28px}
.r-c.r-stack>*{margin-top:0;width:100%}
.r-r>.r-t,.r-r>.r-wide,.r-r>.r-r,.r-r>.r-c,.r-r>.r-box,.r-r>.r-grp{margin-left:0;width:100%}
.r-r>.r-small{width:var(--ws);margin-left:var(--al,0)}
.r-r>*{margin-top:min(var(--mt,0),40px)}
}
`

interface Ctx {
  doc: Document
  nodes: Map<string, HTMLElement>
  els: Map<string, Placed>
  W: number
  /** nav link and bar call-to-action ids of the page's nav sections */
  navIds: Set<string>
}

function setVars(n: HTMLElement, vars: Record<string, string | number | undefined>) {
  for (const [k, v] of Object.entries(vars)) if (v !== undefined) n.style.setProperty(k, String(v))
}

/** a moved element node: no absolute box of its own any more */
function unplace(n: HTMLElement) {
  for (const p of ['left', 'top', 'width', 'height']) n.style.removeProperty(p)
}

function placeFloater(ctx: Ctx, host: HTMLElement, hostBox: RBox, f: Floater, hostId?: string) {
  const n = ctx.nodes.get(f.id)
  const e = ctx.els.get(f.id)
  if (!n || !e) return
  unplace(n)
  n.classList.add('r-fl')
  n.style.left = pct(e.x - hostBox.x, hostBox.w)
  n.style.top = pct(e.y - hostBox.y, hostBox.h)
  n.style.width = pct(e.el.width, hostBox.w)
  n.style.height = pct(e.el.height, hostBox.h)
  // drawn under its host in the design: first, and under the host's content
  const under = hostId !== undefined && (ctx.els.get(hostId)?.z ?? 0) > e.z
  if (under) host.insertBefore(n, host.firstChild)
  else {
    n.classList.add('r-over')
    host.appendChild(n)
  }
}

/** an element node placed absolutely in a box, in percentages of it */
function placeIn(ctx: Ctx, id: string, box: RBox): HTMLElement | null {
  const n = ctx.nodes.get(id)
  const e = ctx.els.get(id)
  if (!n || !e) return null
  n.style.left = pct(e.x - box.x, box.w)
  n.style.top = pct(e.y - box.y, box.h)
  n.style.width = pct(e.el.width, box.w)
  n.style.height = pct(e.el.height, box.h)
  return n
}

function padding(n: HTMLElement, outer: RBox, inner: RBox) {
  setVars(n, {
    '--pt': g(inner.y - outer.y),
    '--pb': g(outer.y + outer.h - inner.y - inner.h),
    '--pl': g(inner.x - outer.x),
    '--pr': g(outer.x + outer.w - inner.x - inner.w),
  })
}

function emit(ctx: Ctx, node: RNode): HTMLElement | null {
  const { doc, W } = ctx
  switch (node.kind) {
    case 'leaf': {
      const n = ctx.nodes.get(node.id)
      const e = ctx.els.get(node.id)
      if (!n || !e) return null
      unplace(n)
      n.classList.add('r-leaf')
      if (ctx.navIds.has(node.id)) n.classList.add('r-nl')
      const el = e.el
      if (el.type === 'text') {
        n.classList.add('r-t')
        const size = el.fontSize || 16
        setVars(n, { '--u': `clamp(${r4(minFontSize(size) / size)}px, calc(100vw / ${W}), 1px)` })
      } else if (el.height <= 8 || el.width <= 8) {
        n.classList.add('r-thin')
        n.style.height = `${el.height}px`
        setVars(n, { '--u': '1px' })
      } else {
        n.classList.add('r-art')
        setVars(n, {
          '--ar': `${r4(el.width)} / ${r4(el.height)}`,
          '--u': `calc(100cqw / ${r4(el.width)})`,
        })
      }
      for (const f of node.floaters) placeFloater(ctx, n, node.box, f, node.id)
      return n
    }
    case 'rows': {
      const n = doc.createElement('div')
      n.className = 'r-r'
      let prev = node.box.y
      for (const c of node.children) {
        const out = emit(ctx, c)
        if (!out) continue
        const wide = c.box.w >= 0.4 * W
        setVars(out, {
          '--ml': pct(c.box.x - node.box.x, node.box.w),
          '--w': pct(c.box.w, node.box.w),
          '--mt': g(c.box.y - prev),
        })
        if (c.kind === 'leaf' && !c.text) {
          out.classList.add(wide ? 'r-wide' : 'r-small')
          if (!wide) {
            const mid = c.box.x + c.box.w / 2 - (node.box.x + node.box.w / 2)
            const al =
              Math.abs(mid) < 0.05 * node.box.w
                ? 'auto'
                : c.box.x - node.box.x > node.box.x + node.box.w - c.box.x - c.box.w
                  ? 'auto'
                  : '0'
            setVars(out, {
              '--ws': `clamp(${r4(Math.min(c.box.w, c.box.w * 0.6))}px, ${r4((c.box.w / W) * 100)}vw, ${r4(c.box.w)}px)`,
              '--al': al === 'auto' && Math.abs(mid) < 0.05 * node.box.w ? 'auto' : al,
            })
            if (Math.abs(mid) < 0.05 * node.box.w) out.style.setProperty('margin-right', 'auto')
          }
        }
        n.appendChild(out)
        prev = c.box.y + c.box.h
      }
      return n
    }
    case 'cols': {
      const n = doc.createElement('div')
      n.className = 'r-c'
      const kids = node.children
      // tracks in reading order: content, gap, content…
      const order = [...kids].sort((a, b) => a.box.x - b.box.x)
      const tracks: string[] = []
      const col = new Map<RNode, number>()
      let x = node.box.x
      for (const c of order) {
        if (tracks.length) tracks.push(`${r4(Math.max(0, c.box.x - x))}fr`)
        tracks.push(`minmax(0, ${r4(c.box.w)}fr)`)
        col.set(c, tracks.length)
        x = c.box.x + c.box.w
      }
      setVars(n, { '--cols': tracks.join(' ') })
      if (node.box.w >= 0.5 * W) n.classList.add('r-stack')
      if (kids.length >= 4 && node.box.w >= 0.5 * W) n.classList.add('r-c4')
      for (const c of kids) {
        const out = emit(ctx, c)
        if (!out) continue
        // the grid is laid out left to right; an rtl page's tracks mirror on their own
        setVars(out, { '--c': col.get(c), '--mt': g(c.box.y - node.box.y) })
        n.appendChild(out)
      }
      return n
    }
    case 'box':
    case 'group': {
      const own = ctx.nodes.get(node.id)
      if (!own) return null
      let n: HTMLElement
      if (node.kind === 'box') {
        n = doc.createElement('div')
        n.className = 'r-box'
        unplace(own)
        own.classList.add('r-bg')
        setVars(own, { '--u': 'var(--g)' })
        n.appendChild(own)
        if (ctx.navIds.has(node.id)) n.classList.add('r-nl')
      } else {
        n = own
        unplace(n)
        n.classList.add('r-grp')
      }
      setVars(n, { '--bh': g(node.box.h) })
      padding(n, node.box, node.inner.box)
      const inner = emit(ctx, node.inner)
      if (inner) {
        inner.style.setProperty('width', '100%')
        n.appendChild(inner)
      }
      if (node.kind === 'group' && inner && ctx.navIds.size && inner.classList.contains('r-nl'))
        n.classList.add('r-nl')
      for (const f of node.floaters) placeFloater(ctx, n, node.box, f, node.id)
      return n
    }
    case 'canvas': {
      const n = doc.createElement('div')
      n.className = 'r-cv'
      setVars(n, {
        '--ar': `${r4(node.box.w)} / ${r4(node.box.h)}`,
        '--u': `calc(100cqw / ${r4(node.box.w)})`,
      })
      for (const id of node.ids) {
        const c = placeIn(ctx, id, node.box)
        if (c) n.appendChild(c)
      }
      return n
    }
  }
}

/** the phone menu of a nav section: its links, in the nav's font and colours */
function menu(ctx: Ctx, page: Page, ids: string[], bg: string, label: string): HTMLElement | null {
  const links = ids
    .map((id) => ({ n: ctx.nodes.get(id), e: ctx.els.get(id)?.el }))
    .filter((x) => x.n && x.e && x.e.type === 'text' && x.e.role === 'nav')
  if (links.length < 2) return null
  const first = links[0]!.e as Extract<CanvasElement, { type: 'text' }>
  const d = ctx.doc.createElement('details')
  d.className = 'r-menu'
  // links under 4.5:1 on the panel take black or white
  const fg = isPlainColor(first.color) && parseColor(first.color) ? first.color : '#111'
  const readable = !parseColor(bg) || contrastRatio(fg, bg) >= 4.5
  setVars(d, {
    '--menu-fg': readable
      ? fg
      : contrastRatio('#111111', bg) >= contrastRatio('#ffffff', bg)
        ? '#111111'
        : '#ffffff',
    '--menu-bg': bg,
    '--menu-font': first.fontFamily ? webStack(first.fontFamily) : undefined,
  })
  const s = ctx.doc.createElement('summary')
  s.setAttribute('aria-label', label)
  s.appendChild(ctx.doc.createElement('i'))
  d.appendChild(s)
  const nav = ctx.doc.createElement('nav')
  for (const { n, e } of links) {
    const t = e as Extract<CanvasElement, { type: 'text' }>
    const a = ctx.doc.createElement('a')
    a.setAttribute('href', n!.getAttribute('href') ?? n!.getAttribute('data-href') ?? '#')
    a.textContent = t.text
    if (t.navState?.active) a.setAttribute('aria-current', 'page')
    nav.appendChild(a)
  }
  d.appendChild(nav)
  void page
  return d
}

function navLinkIds(page: RPage['sections'][number], ctx: Ctx): string[] {
  const out: string[] = []
  const visit = (n: RNode | null) => {
    if (!n) return
    if (n.kind === 'leaf') {
      const el = ctx.els.get(n.id)?.el
      if (el?.type === 'text' && (el.role === 'nav' || el.role === 'cta') && el.link) out.push(n.id)
    }
    if (n.kind === 'rows' || n.kind === 'cols') n.children.forEach(visit)
    if (n.kind === 'group') visit(n.inner)
    if (n.kind === 'box') {
      const el = ctx.els.get(n.id)?.el
      visit(n.inner)
      // a button in the bar (a shape holding a call to action) goes into the menu too
      if (el && (el.role === 'cta' || el.link)) out.push(n.id)
    }
  }
  visit(page.content)
  return out
}

interface ResponsiveOptions {
  rtl?: boolean
  /** the menu button's label in the document's language */
  menu?: string
}

/**
 * The page's rendered markup (`renderPageMarkup`) as a responsive page: sections of flow
 * inside the export's own `[data-artboard-page]` element (docs/spec/responsive-web.md).
 */
export function responsiveMarkup(
  page: Page,
  width: number,
  height: number,
  markup: string,
  opts: ResponsiveOptions = {},
): { markup: string; layout: RPage } {
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const doc = tpl.content.ownerDocument
  const root = tpl.content.querySelector<HTMLElement>('[data-artboard-page]')
  const layout = responsiveLayout(page, width, height, { rtl: opts.rtl })
  if (!root) return { markup, layout }
  const nodes = new Map<string, HTMLElement>()
  for (const n of Array.from(root.querySelectorAll<HTMLElement>('[data-el-id]')))
    if (!nodes.has(n.getAttribute('data-el-id')!)) nodes.set(n.getAttribute('data-el-id')!, n)
  unitsInStyles(root)
  const ctx: Ctx = { doc, nodes, els: elementsById(page), W: width, navIds: new Set() }
  const pageBg = isPlainColor(page.background) ? page.background : '#fff'
  // the page keeps its background; everything else is rebuilt
  const kept = Array.from(root.children).filter((c) => !c.hasAttribute('data-el-id'))
  root.removeAttribute('style')
  root.setAttribute(
    'style',
    `background:${pageBg};--g:clamp(0.45px, calc(100vw / ${width}), 1px);--u:var(--g);--max:${width}px`,
  )
  if (typeof page.background !== 'string') root.style.background = ''
  root.classList.add('r-page')
  const detached = new Set(nodes.values())
  for (const c of Array.from(root.children)) if (detached.has(c as HTMLElement)) c.remove()
  void kept
  for (const s of layout.sections) {
    const sec = doc.createElement('section')
    sec.className = 'r-sec'
    const own = s.id ? nodes.get(s.id) : undefined
    if (own) {
      for (const a of Array.from(own.attributes))
        if (a.name !== 'style' && a.name !== 'class') sec.setAttribute(a.name, a.value)
      sec.classList.add(...Array.from(own.classList))
    }
    setVars(sec, { '--gap': s.gap ? g(s.gap) : undefined, '--mh': g(s.box.h) })
    let groundBg = ''
    for (const id of s.ground) {
      const n = nodes.get(id)
      if (!n) continue
      n.classList.add('r-ground')
      setVars(n, { '--u': 'var(--g)' })
      sec.appendChild(n)
      const el = ctx.els.get(id)?.el
      if (el?.type === 'shape' && isPlainColor(el.fill)) groundBg = el.fill
    }
    for (const b of s.backdrop) {
      const n = placeIn(ctx, b.id, s.box)
      if (!n) continue
      n.classList.add('r-back')
      n.style.removeProperty('height')
      const el = ctx.els.get(b.id)!.el
      setVars(n, { '--u': `calc(100cqw / ${r4(el.width)})` })
      n.style.aspectRatio = `${r4(el.width)} / ${r4(el.height)}`
      sec.appendChild(n)
    }
    const wrap = doc.createElement('div')
    wrap.className = 'r-wrap'
    if (s.content) {
      if (s.nav) for (const id of navLinkIds(s, ctx)) ctx.navIds.add(id)
      padding(wrap, s.box, s.content.box)
      const body = emit(ctx, s.content)
      if (body) {
        body.style.setProperty('width', '100%')
        // the bar never stacks: what is left of it on a phone is the brand
        if (s.nav) body.classList.remove('r-stack', 'r-c4')
        wrap.appendChild(body)
      }
      if (s.nav) {
        const m = menu(ctx, page, [...ctx.navIds], groundBg || pageBg, opts.menu ?? 'Menu')
        if (m) {
          setVars(m, { '--mtop': `max(4px, calc(${r4(s.box.h / 2)} * var(--g) - 22px))` })
          sec.appendChild(m)
        }
      }
    }
    sec.appendChild(wrap)
    root.appendChild(sec)
  }
  // the page's grain lies over every section (design-styles.md, Grain and halftone)
  for (const grain of Array.from(root.querySelectorAll<HTMLElement>(':scope > [data-grain]'))) {
    grain.style.zIndex = '30'
    root.appendChild(grain)
  }
  return { markup: tpl.innerHTML, layout }
}
