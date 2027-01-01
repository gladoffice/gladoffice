// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Dev-only page driven by packages/templates/tools/render.mjs. Not part of the
// production build (vite only builds index.html unless told otherwise).
import './capabilities'
import { flushSync, mount, unmount } from 'svelte'
import PageRenderer from '../../src/components/canvas/PageRenderer.svelte'
import { ensureDocumentFonts, textFallbacks } from '../../src/fonts/loader'
import type { Template } from '../../src/types'
import '../../src/styles.css'
import { ANIMATION_CSS } from '../../src/animation/keyframes'
import { artboardPlayer, type Player } from '../../src/animation/player'
import { livePieces } from '../../src/animation/pieces'
import { buildTimeline, groupEnd, pageContext } from '../../src/animation/timeline'
import { exportHtmlFiles, htmlPageFiles, resolveKind } from '../../src/export/html/bundle'
import { presentedExport } from '../../src/export/html/present'
import type { ArtboardDocument, ColorScheme, TextElement } from '../../src/types'
import { convertPage } from '../../src/layout/convert'
import { estimateTextHeight } from '../../src/layout/cut'
import { resolveLayout } from '../../src/layout/resolve'

/** what a page plays (tools/motion-frames.mjs): its automatic run and each click's */
type PlayInfo = { auto: number; clicks: number[]; loops: number; camera: boolean }

type MeasureItem = { id: string; kind: 'overflow' | 'wrapped' | 'offpage'; detail: string }

declare global {
  interface Window {
    /** the template's pages converted to auto layout (docs/spec/auto-layout.md, Converter) */
    __convertSite: (
      t: Template,
      opts?: { rtl?: boolean; kind?: 'site' | 'app' },
    ) => Promise<{
      doc: Template
      report: {
        page: string
        drift: number
        worst?: string
        stuck: number
        wrappers: number
        moved: [string, number, number][]
        stuckIds: string[]
      }[]
    }>
    /** resolved boxes of a converted page at a width, page px */
    __resolveBoxes: (
      t: Template,
      pageIndex: number,
      width: number,
      opts?: { rtl?: boolean },
    ) => Promise<Record<string, [number, number, number, number]>>
    __renderPage: (
      t: Template,
      pageIndex: number,
      opts?: { roles?: boolean; deco?: boolean },
    ) => Promise<void>
    /**
     * a template's fly-through at driver `t` with the slides laid out by the kind's planes, as
     * Present shows a move (a website page: its fly-through alone); `pageIndex` the website page
     */
    __renderFlyThrough: (tpl: Template, t: number, pageIndex?: number) => Promise<void>
    __measure: () => MeasureItem[]
    /**
     * every text's drawn box ([x, y, width, height]) and the ink of each of its lines (the
     * glyphs' own outlines: [top, bottom, left, right]), page px, on the page rendered by
     * __renderPage (tools/no-negative-text-gap.mjs)
     */
    __inkBoxes: () => Record<
      string,
      { box: [number, number, number, number]; lines: [number, number, number, number][] }
    >
    /** the in-app design_check on a template (docs/spec/agent-editors.md, Design critic) */
    __critique: (
      t: Template,
      opts?: { pages?: number[]; overlay?: boolean },
    ) => Promise<{ output: string; images: { base64: string; mime: string }[] }>
    __playPage: (t: Template, pageIndex: number) => Promise<PlayInfo>
    __seek: (ms: number) => void
    __click: () => boolean
    __exportHtml: (
      t: Template,
      opts?: { responsive?: boolean; scheme?: ColorScheme },
    ) => Promise<{ kind: string; pages: string[]; names: string[] }>
    /**
     * the video export's frames of a one-page document at `times` (ms), each the RGBA of
     * `area` (output px) on a frame of `width` × `height`; `glyphs` false draws text
     * effects as the player shows them, frame by frame (e2e/web/video-glyphs.spec.ts),
     * `strokes` false drawing strokes (e2e/web/video-strokes.spec.ts); `notes` the export's
     */
    __videoFrames: (
      doc: ArtboardDocument,
      opts: {
        width: number
        height: number
        times: number[]
        area: [number, number, number, number]
        glyphs: boolean
        strokes?: boolean
      },
    ) => Promise<{ frames: number[][]; ms: number; notes: string[] }>
  }
}

window.__critique = async (t, opts = {}) => {
  const { designCheck } = await import('../../src/agent/design-check')
  const { docKindFor } = await import('../../src/utils/pages')
  const doc = {
    ...t,
    kind: (t as { kind?: string }).kind ?? docKindFor(t.category),
  } as unknown as ArtboardDocument
  const { critiqueInApp } = await import('../../src/agent/design-check')
  const { issues } = await critiqueInApp(doc, opts.pages ?? doc.pages.map((_, i) => i))
  const images = opts.overlay ? ((await designCheck(doc, opts)).images ?? []) : []
  return { output: JSON.stringify({ issues }), images }
}

/** a template as the document it opens as, its kind from its category */
const asDoc = async (t: Template) => {
  const { docKindFor } = await import('../../src/utils/pages')
  return { ...t, kind: docKindFor(t.category) } as unknown as ArtboardDocument
}

/** the page's fly-through shot with its still made, or undefined without a fly-through */
async function flyThroughShotOf(t: Template, pageIndex: number) {
  if (!t.flyThrough && !t.pages[pageIndex]!.flyThrough) return undefined
  const { pageShot } = await import('../../src/fly-through/shot')
  const { withStill } = await import('../../src/fly-through/still')
  const shot = pageShot(await asDoc(t), t.pages[pageIndex]!, 'still')
  return shot && withStill(shot, { width: t.width, height: t.height })
}

window.__renderFlyThrough = async (t, driver, pageIndex = 0) => {
  const doc = await asDoc(t)
  const { pageShot } = await import('../../src/fly-through/shot')
  const { shotTrack, withStill } = await import('../../src/fly-through/still')
  const { loadFlyThroughKind } = await import('../../src/fly-through/load')
  const FlyThroughPlanes = (await import('../../src/components/show/FlyThroughPlanes.svelte'))
    .default
  const rest = pageShot(doc, doc.pages[pageIndex]!, 'still')
  if (!rest) throw new Error(`${t.id} has no flyThrough`)
  const size = { width: t.width, height: t.height }
  const shot = await withStill({ ...rest, t: driver }, size)
  const kind = await loadFlyThroughKind(shot.flyThrough.kind)
  const track = shotTrack(shot, size)
  const site = doc.kind === 'site'
  const planes = site ? [] : kind.planes(track, driver)
  // the frame's fill: the page the move leaves (a website: its page), under the fly-through, as
  // Present paints it
  const a = Math.max(0, Math.min(shot.stops.length - 1, Math.floor(driver)))
  const under = site
    ? doc.pages[pageIndex]!
    : (doc.pages.find((p) => p.id === shot.stops[a]?.id) ?? doc.pages[pageIndex]!)
  const { fillToCss } = await import('../../src/utils/fills')
  if (rendered) void unmount(rendered)
  root.innerHTML = `<div id="artboard-page" style="width:${t.width}px;height:${t.height}px;position:relative;overflow:hidden"><img alt="" src="${shot.still}" style="position:absolute;inset:0;width:100%;height:100%"></div>`
  const frame = document.getElementById('artboard-page')!
  frame.style.background = fillToCss(under.background)
  if (site) {
    // a website: the page's content scrolled to where the driver puts it, over the backdrop
    const page = doc.pages[pageIndex]!
    const { pageHeight } = await import('../../src/utils/pages')
    const { scrollT } = await import('../../src/fly-through/driver')
    const height = pageHeight(doc, page)
    const max = Math.max(0, height - t.height)
    const sections = shot.stops.map((s) => page.elements.find((el) => el.id === s.id))
    const { slidesOf } = await import('../../src/fly-through/slides')
    const { kind: flyKind } = shot.flyThrough
    // Keep this in step with the site's road and space runtimes (fly-through.md, 2.5).
    // Flat sections keep scrolling in flow; the foreground canvas has its own planes (14.5).
    const boards =
      (flyKind === 'space' || flyKind === 'road') && slidesOf(shot.flyThrough) === 'scene'
    const space = flyKind === 'space'
    const sectionTops = sections.map((el) => el?.y ?? 0)
    const { spreadTops } = await import('../../src/fly-through/site/runtime')
    // Space's site runtime spreads the final unreachable stops across the last screen. Preserve
    // the road and the scenery paths' existing framing in this development harness.
    const tops =
      space && boards ? spreadTops(sectionTops, max) : sectionTops.map((y) => Math.min(max, y))
    const { boardTransform, restEnds } = await import('../../src/fly-through/site/boards')
    const ends = boards
      ? restEnds(
          tops,
          sections.map((el) => el?.height ?? 0),
          t.height,
          max,
        )
      : tops
    // the scroll whose t is the driver (scrollT eases within a segment): bisection
    let lo = 0
    let hi = max
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2
      if (scrollT(track, mid, tops, ends) < driver) lo = mid
      else hi = mid
    }
    const content = document.createElement('div')
    content.style.cssText = `position:absolute;left:0;top:${-hi}px`
    frame.append(content)
    rendered = mount(PageRenderer, {
      target: content,
      props: {
        page: { ...page, background: 'transparent', backgroundImage: undefined },
        width: t.width,
        height,
      },
    })
    flushSync()
    if (boards) {
      const shots = kind.planes(track, driver)
      for (const [i, el] of sections.entries()) {
        const node = el && content.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(el.id)}"]`)
        if (!node) continue
        const plane = shots.find((p) => p.index === i)
        if (!plane) {
          node.style.visibility = 'hidden'
          continue
        }
        const box = { top: el.y, left: 0, height: el.height, scale: 1 }
        node.style.transformOrigin = '0 0'
        node.style.transform = boardTransform(box, tops[i]!, ends[i]!, hi, size, plane.transform)
        // The exported runtime multiplies a space section's stored opacity by its plane's.
        node.style.opacity = String(
          space ? Number(node.style.opacity || 1) * plane.opacity : plane.opacity,
        )
        node.style.zIndex = String(plane.z)
      }
    }
  } else
    rendered = mount(FlyThroughPlanes, {
      target: frame,
      props: { doc, stops: shot.stops, planes, kind: shot.flyThrough.kind },
    })
  flushSync()
  await ensureDocumentFonts(t)
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

const root = document.getElementById('root')!
let current: Template | null = null
let currentPage = 0
let rendered: ReturnType<typeof mount> | null = null

window.__renderPage = async (t, pageIndex, opts = {}) => {
  current = t
  currentPage = pageIndex
  // long web pages are taller than the template's first screen
  const height = t.pages[pageIndex].height ?? t.height
  if (rendered) void unmount(rendered)
  root.innerHTML = `<div id="artboard-page" style="width:${t.width}px;height:${height}px;position:relative;overflow:hidden"></div>`
  // a template's fly-through behind the page, at the page's stop (fly-through.md, 4.1)
  const flyThrough = await flyThroughShotOf(t, pageIndex)
  rendered = mount(PageRenderer, {
    target: document.getElementById('artboard-page')!,
    props: { page: t.pages[pageIndex], width: t.width, height, flyThrough },
  })
  flushSync()
  // fonts.check() is true while no @font-face matches yet, so first wait for the
  // @font-face rules of every family on the page
  await ensureDocumentFonts(t)
  // wait for every family/weight actually used, not just "fonts.ready"
  const wanted = new Set<string>()
  const visit = (els: Template['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.type === 'text')
        // the box's family and the script fallbacks its text needs
        for (const family of [el.fontFamily, ...textFallbacks(el)])
          wanted.add(`${el.italic ? 'italic ' : ''}${el.fontWeight} 32px "${family}"`)
      if (el.type === 'group') visit(el.children)
    }
  }
  visit(t.pages[pageIndex].elements)
  const deadline = Date.now() + 15000
  for (const spec of wanted) {
    while (Date.now() < deadline) {
      await document.fonts.load(spec).catch(() => [])
      if (document.fonts.check(spec)) break
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  await document.fonts.ready
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
  if (opts.roles) drawRoles(t.pages[pageIndex], t.width)
  if (opts.deco) drawDeco(t.pages[pageIndex], t.width)
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
}

/** a colour per kind of role, so a reviewer sees them at a glance */
function roleColor(role: string): string {
  if (role === 'title') return '#e0115f'
  if (['subtitle', 'eyebrow', 'heading'].includes(role)) return '#ff8c00'
  if (['body', 'list', 'quote', 'attribution'].includes(role)) return '#1e6fff'
  if (['picture', 'logo', 'icon', 'chart', 'table', 'video', 'qr'].includes(role)) return '#10a050'
  if (['collection', 'item', 'section'].includes(role)) return '#b000ff'
  return '#00a0b0'
}

/** each element's role as a labelled outline over the page (tools/render.mjs --roles) */
function drawRoles(page: Template['pages'][number], width: number) {
  const overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:100000'
  const label = Math.max(14, Math.round(width / 70))
  const box = (x: number, y: number, w: number, h: number, text: string, color: string) => {
    const div = document.createElement('div')
    div.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;outline:${Math.max(2, label / 7)}px solid ${color};outline-offset:-1px`
    const tag = document.createElement('span')
    tag.textContent = text
    tag.style.cssText = `position:absolute;left:0;top:0;font:700 ${label}px/1.1 sans-serif;color:#fff;background:${color};padding:1px 4px;white-space:nowrap`
    div.append(tag)
    overlay.append(div)
  }
  const visit = (els: Template['pages'][number]['elements'], ox: number, oy: number) => {
    for (const el of els) {
      if (el.role)
        box(
          ox + el.x,
          oy + el.y,
          el.width,
          el.height,
          el.section ? `${el.role}:${el.section}` : el.role,
          roleColor(el.role),
        )
      if (el.type === 'group') visit(el.children, ox + el.x, oy + el.y)
    }
  }
  visit(page.elements, 0, 0)
  if (page.role) {
    const tag = document.createElement('div')
    tag.textContent = `page: ${page.role}`
    tag.style.cssText = `position:absolute;right:0;bottom:0;font:700 ${label * 1.6}px/1.2 sans-serif;color:#fff;background:#000c;padding:4px 10px`
    overlay.append(tag)
  }
  document.getElementById('artboard-page')!.append(overlay)
}

/** a colour per decoration kind (tools/render.mjs --deco) */
const DECO_COLORS: Record<string, string> = {
  ground: '#6b7280',
  texture: '#8b5a2b',
  card: '#1e6fff',
  accent: '#e0115f',
  divider: '#00a0b0',
  border: '#10a050',
  'ornament-line': '#ff8c00',
  connector: '#7c3aed',
  ornament: '#b000ff',
  drawing: '#ca8a04',
}

/**
 * each decoration kind as a labelled outline over the page (tools/render.mjs --deco): a
 * kind the element carries draws solid, a proposal (`decoProposal`, set by render.mjs)
 * dashed, with "?" when the inference is unsure; an element left without one is marked
 * with its reason in grey
 */
function drawDeco(page: Template['pages'][number], width: number) {
  const overlay = document.createElement('div')
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:100000'
  const label = Math.max(12, Math.round(width / 90))
  type Proposal = { deco?: string; ornamentKind?: string; sure: boolean; reason: string }
  const visit = (els: Template['pages'][number]['elements'], ox: number, oy: number) => {
    for (const el of els) {
      const own = el as typeof el & {
        deco?: string
        ornamentKind?: string
        decoProposal?: Proposal
      }
      const proposal = own.decoProposal
      const kind = own.deco ?? proposal?.deco
      if (!el.role && (kind || (proposal && !proposal.sure))) {
        const color = kind ? (DECO_COLORS[kind] ?? '#000') : '#9ca3af'
        const style = own.deco ? 'solid' : 'dashed'
        const div = document.createElement('div')
        div.style.cssText = `position:absolute;left:${ox + el.x}px;top:${oy + el.y}px;width:${Math.max(2, el.width)}px;height:${Math.max(2, el.height)}px;outline:${Math.max(2, label / 7)}px ${style} ${color};outline-offset:-1px;transform:rotate(${el.rotation ?? 0}deg)`
        const tag = document.createElement('span')
        const piece = own.ornamentKind ?? proposal?.ornamentKind
        tag.textContent = kind
          ? `${kind}${piece ? `/${piece}` : ''}${proposal && !proposal.sure ? '?' : ''}`
          : `– ${proposal!.reason}`
        tag.style.cssText = `position:absolute;left:0;top:0;font:700 ${label}px/1.1 sans-serif;color:#fff;background:${color};padding:1px 3px;white-space:nowrap;opacity:0.9`
        div.append(tag)
        overlay.append(div)
      }
      if (el.type === 'group') visit(el.children, ox + el.x, oy + el.y)
    }
  }
  visit(page.elements, 0, 0)
  document.getElementById('artboard-page')!.append(overlay)
}

window.__measure = () => {
  const out: MeasureItem[] = []
  if (!current) return out
  const pageBox = document.getElementById('artboard-page')!.getBoundingClientRect()
  const autoHeight = new Set<string>()
  const collect = (els: Template['pages'][number]['elements']) => {
    for (const el of els) {
      if (el.type === 'text' && el.autoHeight !== false) autoHeight.add(el.id)
      if (el.type === 'group') collect(el.children)
    }
  }
  collect(current.pages[currentPage].elements)
  for (const node of document.querySelectorAll<HTMLElement>('[data-el-type="text"]')) {
    const id = node.dataset.elId!
    const inner = node.firstElementChild as HTMLElement | null
    if (!inner) continue
    const contentH = inner.scrollHeight
    // auto-height boxes grow in the editor; only a big mismatch can collide with neighbours
    const slack = autoHeight.has(id) ? Math.max(2, node.clientHeight * 0.12) : 2
    if (contentH > node.clientHeight + slack)
      out.push({
        id,
        kind: 'overflow',
        detail: `content ${contentH}px > box ${node.clientHeight}px${
          autoHeight.has(id)
            ? ' (auto-height: the editor grows the box — check it clears what is below)'
            : ''
        }`,
      })
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    '#artboard-page > [data-artboard-page] > [data-el-id]',
  )) {
    const r = node.getBoundingClientRect()
    if (
      r.right < pageBox.left ||
      r.left > pageBox.right ||
      r.bottom < pageBox.top ||
      r.top > pageBox.bottom
    )
      out.push({ id: node.dataset.elId!, kind: 'offpage', detail: 'entirely outside the page' })
  }
  return out
}

window.__inkBoxes = () => {
  type Ink = [number, number, number, number]
  const out: Record<string, { box: Ink; lines: Ink[] }> = {}
  const pageBox = document.getElementById('artboard-page')!.getBoundingClientRect()
  const ctx = document.createElement('canvas').getContext('2d')!
  const fonts = new Map<Element, { font: string; upper: boolean; lower: boolean; ascent: number }>()
  const fontOf = (holder: Element) => {
    let f = fonts.get(holder)
    if (!f) {
      const cs = getComputedStyle(holder)
      const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      ctx.font = font
      f = {
        font,
        upper: cs.textTransform === 'uppercase',
        lower: cs.textTransform === 'lowercase',
        // a character's inline box starts the font's ascent above its baseline
        ascent: ctx.measureText('x').fontBoundingBoxAscent,
      }
      fonts.set(holder, f)
    }
    return f
  }
  for (const node of document.querySelectorAll<HTMLElement>(
    '#artboard-page [data-el-type="text"]',
  )) {
    const r = node.getBoundingClientRect()
    // a line: the characters that share a baseline (inline boxes of lines set tighter than
    // their font overlap, baselines do not)
    const lines: { baseline: number; ink: Ink }[] = []
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null) {
      const f = fontOf(t.parentElement!)
      ctx.font = f.font
      let at = 0
      for (const ch of Array.from(t.data)) {
        const len = ch.length
        if (ch.trim()) {
          range.setStart(t, at)
          range.setEnd(t, at + len)
          const cr = range.getBoundingClientRect()
          if (cr.height > 0) {
            const m = ctx.measureText(f.upper ? ch.toUpperCase() : f.lower ? ch.toLowerCase() : ch)
            const baseline = cr.top + f.ascent
            const ink: Ink = [
              baseline - m.actualBoundingBoxAscent - pageBox.top,
              baseline + m.actualBoundingBoxDescent - pageBox.top,
              cr.left - m.actualBoundingBoxLeft - pageBox.left,
              cr.left + m.actualBoundingBoxRight - pageBox.left,
            ]
            const line = lines.find((l) => Math.abs(l.baseline - baseline) < 0.3 * cr.height)
            if (!line) lines.push({ baseline, ink })
            else
              line.ink = [
                Math.min(line.ink[0], ink[0]),
                Math.max(line.ink[1], ink[1]),
                Math.min(line.ink[2], ink[2]),
                Math.max(line.ink[3], ink[3]),
              ]
          }
        }
        at += len
      }
    }
    out[node.dataset.elId!] = {
      box: [r.left - pageBox.left, r.top - pageBox.top, r.width, r.height],
      lines: lines.map((l) => l.ink),
    }
  }
  return out
}

// ── motion review (packages/templates/tools/motion-frames.mjs, docs/spec/motion.md 7.11):
// the page played by the show's own player, paused, so any moment can be captured

let player: Player | null = null

window.__playPage = async (t, pageIndex) => {
  // the hidden state of elements waiting for their entrance, as the show has it
  if (!document.getElementById('animation-css')) {
    const style = document.createElement('style')
    style.id = 'animation-css'
    style.textContent = ANIMATION_CSS
    document.head.append(style)
  }
  await window.__renderPage(t, pageIndex)
  const page = t.pages[pageIndex]
  const doc = t as unknown as ArtboardDocument
  const timeline = buildTimeline(page, pageContext(doc, page))
  player?.finish()
  player = artboardPlayer(document.getElementById('artboard-page')!, timeline, livePieces)
  player.reset()
  void player.playAuto()
  player.seek(0)
  return {
    auto: groupEnd(timeline.auto),
    clicks: timeline.clicks.map((c) => groupEnd(c)),
    loops: timeline.loops?.length ?? 0,
    camera: !!timeline.camera?.length,
  }
}
window.__seek = (ms) => player?.seek(ms)
window.__click = () => player?.next() ?? false

/** the HTML export as self-contained pages (a deck is one page that plays every slide) */
window.__exportHtml = async (t, opts = {}) => {
  const doc = t as unknown as ArtboardDocument
  const kind = resolveKind(doc)
  // a website's two colour schemes as the editor's export passes them (ExportDialog: the
  // document's own, else the design service's)
  const files = await exportHtmlFiles(doc, kind, {
    responsive: opts.responsive,
    ...(opts.scheme ? { scheme: opts.scheme } : {}),
  })
  const names = [...new Set(htmlPageFiles(doc, kind))]
  const shown = presentedExport(files, names)
  // the pages first: they make the tokens of the big files
  const html = names.map((n) => shown.page(n) ?? '')
  // big files are tokens the Present frame makes blob URLs of: here, data URLs, so a page
  // works on its own in another browser tab
  const big = new Map<string, string>()
  for (const [token, blob] of shown.files ?? [])
    big.set(
      token,
      await new Promise<string>((ok) => {
        const r = new FileReader()
        r.onload = () => ok(String(r.result))
        r.readAsDataURL(blob)
      }),
    )
  const fill = (html: string) => {
    for (const [token, url] of big) html = html.split(token).join(url)
    return html
  }
  return { kind, pages: html.map(fill), names }
}

/** a text's height at a width, measured on the page rendered by __renderPage */
function domMeasure(el: TextElement, width: number): number {
  const n = document.querySelector<HTMLElement>(
    `#artboard-page [data-el-id="${CSS.escape(el.id)}"]`,
  )
  if (!n) return estimateTextHeight(el, width)
  const { width: w, height: h } = n.style
  n.style.width = `${width}px`
  n.style.height = 'auto'
  const out = n.getBoundingClientRect().height
  n.style.width = w
  n.style.height = h
  return out
}

window.__convertSite = async (t, opts = {}) => {
  const doc = structuredClone(t)
  const report = []
  const replacedOf: Record<string, string>[] = []
  for (let i = 0; i < t.pages.length; i++) {
    // the original page, rendered with its fonts, is what texts are measured on
    await window.__renderPage(t, i)
    const c = convertPage(
      { ...t.pages[i], height: t.pages[i].height ?? t.height } as never,
      t.width,
      domMeasure,
      { ...opts, landing: i === 0 },
    )
    doc.pages[i] = c.page as never
    replacedOf[i] = c.replaced
    report.push({
      page: t.pages[i].id,
      drift: Math.round(c.drift),
      worst: c.worst,
      stuck: c.stuck.length,
      wrappers: c.wrappers.length,
      moved: c.moved.slice(0, 4),
      stuckIds: c.stuck.slice(0, 4),
    })
  }
  // links to a split section group follow its first band, on every page
  const gone = new Map<string, Record<string, string>>()
  doc.pages.forEach((p, i) => gone.set(p.id, replacedOf[i] ?? {}))
  const relink = (els: Template['pages'][number]['elements']) => {
    for (const e of els as {
      link?: { page?: string; element?: string }
      children?: unknown[]
      type: string
    }[]) {
      const l = e.link
      if (l?.page && l.element) {
        const to = gone.get(l.page)?.[l.element]
        if (to) l.element = to
      }
      if (e.type === 'group') relink(e.children as never)
    }
  }
  for (const p of doc.pages) relink(p.elements)
  return { doc, report }
}

window.__resolveBoxes = async (t, pageIndex, width, opts = {}) => {
  await window.__renderPage(t, pageIndex)
  const { boxes } = resolveLayout(t.pages[pageIndex] as never, width, domMeasure, {
    designWidth: t.width,
    rtl: opts.rtl,
  })
  const out: Record<string, [number, number, number, number]> = {}
  for (const [id, b] of boxes) if (!b.hidden) out[id] = [b.x, b.y, b.width, b.height]
  return out
}

window.__videoFrames = async (doc, opts) => {
  const { planVideo, placementIn, frameTime, pageFrames } =
    await import('../../src/export/video/plan')
  const { openPage } = await import('../../src/export/video/layers')
  const { runFrames } = await import('../../src/export/video/run')
  await ensureDocumentFonts(doc as unknown as Template)
  const plan = planVideo(doc, { pages: [0], perPage: 3000 })
  const page = doc.pages[0]!
  const placement = placementIn(opts, doc.width, doc.height)
  const started = performance.now()
  const session = await openPage(page, doc.width, doc.height, plan.pages[0]!.timeline, {
    scale: placement.scale,
    clicks: plan.pages[0]!.clicks,
    glyphs: opts.glyphs,
    strokes: opts.strokes,
    times: pageFrames(plan, 0, 30),
  })
  const canvas = document.createElement('canvas')
  canvas.width = opts.width
  canvas.height = opts.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const wanted = new Map(opts.times.map((t) => [Math.round((t * 30) / 1000), t] as const))
  const frames: number[][] = opts.times.map(() => [])
  const notes = new Set<string>()
  try {
    await runFrames(
      {
        plan,
        fps: 30,
        width: opts.width,
        height: opts.height,
        placements: [placement],
      },
      {
        page: async () => session.page,
        sample: (_i, layer, local) => session.sample(layer, local),
        release: () => undefined,
      },
      canvas,
      {
        add: async (n) => {
          const t = wanted.get(n)
          if (t === undefined || frameTime(n, 30) > plan.duration) return
          const [x, y, w, h] = opts.area
          frames[opts.times.indexOf(t)] = Array.from(ctx.getImageData(x, y, w, h).data)
        },
        finish: async () => ({ blob: new Blob(), ext: 'raw' }),
        cancel: async () => undefined,
      },
      { onProgress: () => undefined, onNote: (n) => notes.add(n) },
    )
  } finally {
    session.close()
  }
  return { frames, ms: performance.now() - started, notes: [...notes] }
}
