#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Moves websites' topbar links to nav states (docs/spec/motion.md, 9.30; AUTHORING.md,
 * Websites): removes the template's own active-page marker (a line or box under or behind
 * the active link), resets the active link's underline, weight and colour to the other
 * links', drops `hover-underline` from the links and gives each a `navState` in a style
 * chosen from the family.
 *   node tools/nav-states.mjs [<slug>…] [--write]
 * Without slugs: every website. Without --write: counts only.
 */
import { tsImport } from 'tsx/esm/api'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { activeTopbarLink, pageBoxes, topbarLinks } from '../scripts/validate-rules.mjs'

const { familyOf } = await tsImport('../../artboard/src/animation/families.ts', import.meta.url)

const ROOT = new URL('../templates/', import.meta.url).pathname

/**
 * Two styles per family, picked by the template id; neighbouring families differ
 * (AUTHORING.md, Websites › Nav states).
 */
export const FAMILY_STYLES = {
  // painting
  gouache: ['pill', 'dot'],
  watercolour: ['color', 'swash'],
  'oil-paint': ['bar', 'weight'],
  'ink-wash': ['color', 'slash'],
  impressionist: ['dot', 'color'],
  'classical-painting': ['weight', 'capsule'],
  'pastel-crayon': ['swash', 'dot'],
  // drawing
  pencil: ['capsule', 'swash'],
  'pen-line': ['bracket', 'swash'],
  chalk: ['swash', 'bracket'],
  'doodle-cartoon': ['swash', 'pill'],
  comics: ['invert', 'swash'],
  technical: ['bracket', 'bar'],
  cartographic: ['dot', 'slash'],
  'natural-history': ['weight', 'dot'],
  // printmaking
  'relief-print': ['invert', 'bracket'],
  'screen-print': ['bar', 'pill'],
  intaglio: ['weight', 'capsule'],
  'newsprint-xerox': ['invert', 'slash'],
  // paper and craft
  'paper-layers': ['pill', 'capsule'],
  'collage-scrapbook': ['swash', 'invert'],
  'fold-cut': ['capsule', 'pill'],
  'stitch-textile': ['dot', 'bracket'],
  'weave-knit': ['pill', 'bar'],
  'dye-cloth': ['pill', 'dot'],
  'tile-glass-ceramic': ['capsule', 'dot'],
  'toy-clay': ['pill', 'dot'],
  'folk-painting': ['swash', 'pill'],
  // photography
  'photo-editorial': ['weight', 'bar'],
  'photo-studio': ['capsule', 'color'],
  'photo-aerial': ['dot', 'capsule'],
  'photo-film': ['slash', 'bracket'],
  'photo-process': ['color', 'dot'],
  // graphic and digital
  'vector-flat': ['pill', 'weight'],
  'vector-3d': ['pill', 'capsule'],
  swiss: ['bar', 'weight'],
  constructivist: ['invert', 'slash'],
  'pop-maximal': ['invert', 'pill'],
  'art-nouveau': ['weight', 'capsule'],
  'geometric-ornament': ['bracket', 'dot'],
  signage: ['invert', 'bar'],
  architecture: ['bar', 'capsule'],
  ephemera: ['bracket', 'pill'],
  'quiet-minimal': ['color', 'capsule'],
  atmosphere: ['color', 'dot'],
  professional: ['weight', 'bar'],
}
const DEFAULT_STYLES = ['weight', 'pill']
/** styles that colour the word itself: their accent must read as text */
const TEXT_STYLES = new Set(['weight', 'color', 'bracket', 'slash'])

const fnv1a = (s) => {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h
}

const hex = (c) => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typeof c === 'string' ? c.trim() : '')
  if (!m) return null
  const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1]
  return `#${h.toLowerCase()}`
}
const lum = (c) => {
  const n = parseInt(c.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const paint = (el) => hex(el.type === 'line' ? el.stroke : (el.fill ?? el.stroke))

const removeIds = (els, ids) =>
  els
    .filter((el) => !ids.has(el.id))
    .map((el) => (el.type === 'group' ? { ...el, children: removeIds(el.children, ids) } : el))

const overlapX = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))

/** a line or thin shape under the link, or a box behind it (both as page boxes) */
function markerKind(el, m, link) {
  // a shape with a link is a hit area, not a mark
  if ((el.type !== 'line' && el.type !== 'shape') || el.link) return null
  const thin = el.type === 'line' || m.height <= 8
  if (thin) {
    const under =
      overlapX(m, link) >= 0.6 * Math.max(1, m.width) &&
      m.width <= link.width + 40 &&
      m.y >= link.y + link.height * 0.5 &&
      m.y <= link.y + link.height + 30
    return under ? 'line' : null
  }
  const cx = link.x + link.width / 2
  const cy = link.y + link.height / 2
  const behind =
    m.width <= link.width + 100 &&
    m.height <= link.height + 50 &&
    m.x <= cx &&
    m.x + m.width >= cx &&
    m.y <= cy &&
    m.y + m.height >= cy
  return behind ? 'box' : null
}

const look = (m) => JSON.stringify([m.type, paint(m), m.opacity ?? 1, m.width, m.height])

/** the page's active-page markers: drawn under or behind links, differing on the active one */
function findMarkers(page, links, boxes) {
  const els = [...boxes.keys()].filter((e) => e.type === 'line' || e.type === 'shape')
  const active = links.find((l) => l.link.page === page.id)
  const byLink = new Map(
    links.map((l) => [l, els.filter((m) => markerKind(m, boxes.get(m), boxes.get(l)))]),
  )
  if (!active) return []
  const mine = byLink.get(active)
  if (!mine.length) return []
  // the same mark under every link is the bar's design, not a state
  const others = links.filter((l) => l !== active)
  const same = (l) =>
    byLink.get(l).length === mine.length &&
    byLink
      .get(l)
      .map(look)
      .every((x, i) => x === mine.map(look)[i])
  if (others.length && others.every(same)) return []
  return [...new Set([...byLink.values()].flat())]
}

/** the colour behind a link: the top plain-colour shape over its centre, else the page's */
function backdrop(page, link, skip, boxes) {
  const cx = link.x + link.width / 2
  const cy = link.y + link.height / 2
  let bg = hex(page.background) ?? '#ffffff'
  for (const [el, b] of boxes)
    if (
      el.type === 'shape' &&
      !skip.has(el.id) &&
      b.width >= 300 &&
      hex(el.fill) &&
      (el.opacity ?? 1) > 0.9 &&
      b.x <= cx &&
      b.x + b.width >= cx &&
      b.y <= cy &&
      b.y + b.height >= cy
    )
      bg = /** @type {string} */ (hex(el.fill))
  return bg
}

/** the accent, as written: the first candidate that reads on the bar and differs from the text */
function accent(style, candidates, bg, text) {
  const need = TEXT_STYLES.has(style) ? 3 : 1.6
  return candidates.find((c) => {
    const h = hex(c)
    return h && contrast(h, bg) >= need && contrast(h, text) >= 1.25
  })
}

let categories
/** a style's stylepick taxonomy category, for templates whose motion names no family */
const styleCategory = (id) => {
  categories ??= new Map(
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', 'stylepick', 'data', 'styles.json'),
        'utf8',
      ),
    ).map((st) => [st.id, st.category]),
  )
  return categories.get(id)
}

/** the styles a template's family picks from, and the one for this template */
export function navStyleFor(t) {
  const family = t.motion?.family ?? familyOf(t, styleCategory).family
  const pair = FAMILY_STYLES[family] ?? DEFAULT_STYLES
  return pair[fnv1a(t.id) % pair.length]
}

/** each element of a page by id (ids are unique in a template page) */
const byId = (page) => {
  const out = new Map()
  const walk = (els) => {
    for (const el of els ?? []) {
      out.set(el.id, el)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  return out
}

/**
 * Moves one website's topbar links to nav states; returns what it did, or null. It reads
 * `t` and writes `out`, the same template parsed keeping its number literals (`readRaw`),
 * so a rewrite changes only what it must.
 */
export function applyNavStates(t, out = t) {
  if (t.category !== 'website' || !Array.isArray(t.pages)) return null
  let style = navStyleFor(t)
  const report = { style, markers: 0, links: 0 }
  // the accent is decided once for the site, on the first page with links
  let color
  let decided = false
  t.pages.forEach((page, i) => {
    const boxes = pageBoxes(page)
    const links = topbarLinks(page, boxes)
    if (!links.length) return
    const markers = findMarkers(page, links, boxes)
    const skip = new Set(markers.map((m) => m.id))
    const active = activeTopbarLink(t, page, links, boxes)
    const ref = links.find((l) => l !== active) ?? links[0]
    if (!decided) {
      decided = true
      const bg = backdrop(page, boxes.get(ref), skip, boxes)
      const text = hex(ref.color) ?? '#000000'
      const candidates = [
        ...markers
          .filter((m) => !active || markerKind(m, boxes.get(m), boxes.get(active)))
          .map((m) => (m.type === 'line' ? m.stroke : (m.fill ?? m.stroke))),
        ...(active ? [active.color] : []),
        ...(t.palette ?? []),
      ].filter((c) => typeof c === 'string')
      color = accent(style, candidates, bg, text)
      // colour alone needs a colour to change to
      if (!color && style === 'color') style = report.style = 'weight'
    }
    const target = out.pages[i]
    if (markers.length) {
      target.elements = removeIds(target.elements, skip)
      report.markers += markers.length
    }
    const els = byId(target)
    const [act, rf] = [active && els.get(active.id), els.get(ref.id)]
    // the active link drawn like the others; the state draws the difference
    if (act && ref !== active) {
      act.underline = false
      act.fontWeight = rf.fontWeight
      act.color = rf.color
      for (const p of act.paragraphs ?? [])
        for (const r of p.runs ?? []) {
          delete r.underline
          delete r.fontWeight
          delete r.color
        }
    }
    for (const link of links) {
      const l = els.get(link.id)
      l.underline = false
      if (Array.isArray(l.animations)) {
        l.animations = l.animations.filter((a) => a.effect !== 'hover-underline')
        if (!l.animations.length) delete l.animations
      }
      if (l.animation?.effect === 'hover-underline') delete l.animation
      l.navState = {
        style,
        ...(link === active ? { active: true } : {}),
        ...(color ? { color } : {}),
      }
      report.links++
    }
  })
  return report.links ? report : null
}

/** a template parsed keeping each number as written (`1.0` stays `1.0` when written back) */
export const readRaw = (text) =>
  JSON.parse(text, (_, v, ctx) =>
    typeof v === 'number' && ctx?.source !== undefined && ctx.source !== String(v)
      ? JSON.rawJSON(ctx.source)
      : v,
  )

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const slugs = args.filter((a) => !a.startsWith('--'))
  const files = slugs.length
    ? slugs.map((s) => `${s.replace(/\.json$/, '')}.json`)
    : readdirSync(ROOT).filter((f) => f.endsWith('.json'))
  const counts = {}
  let markers = 0
  let sites = 0
  for (const f of files) {
    const path = join(ROOT, f)
    const raw = readFileSync(path, 'utf8')
    if (!raw.includes('"website"')) continue
    const t = JSON.parse(raw)
    const out = readRaw(raw)
    const r = applyNavStates(t, out)
    if (!r) continue
    sites++
    markers += r.markers
    counts[r.style] = (counts[r.style] ?? 0) + 1
    // the file's own indent; prettier formats the rest
    const indent = /\n( +)"/.exec(raw)?.[1].length ?? 2
    if (write) writeFileSync(path, `${JSON.stringify(out, null, indent)}\n`)
  }
  console.log(`${sites} websites, ${markers} active markers removed`)
  console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]))
}
