// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/items/review-sheets.ts — one HTML page that draws every option of every item
 * library on a small specimen, for Tom's review (docs/spec/stylepick.md 4.4). Written to
 * packages/stylepick/review/ (not committed).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as lucide from 'lucide'
import {
  DRAWN_FOOTPRINT,
  drawnGeometry,
  drawnToneColor,
  maskOutline,
  shapeGeometry,
} from '@gladoffice/artboard/model'
import type { ColourValues } from '../../src/items/colour'
import type { LayoutValues } from '../../src/items/layout'
import type { MotionValues } from '../../src/items/motion'
import type { OrnamentValues } from '../../src/items/ornaments'
import { textureTile, type TextureValues } from '../../src/items/texture'
import { ITEMS, type ColourRole, type Item, type ItemOption } from '../../src/items/types'
import { ROOT, readJson } from '../lib/data'
import { colourFromStyle } from '../lib/colour'
import { loadItem } from '../lib/items'

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const label = (o: ItemOption<unknown>) => o.name.zh ?? o.name.en ?? o.id

const ITEM_NAMES: Record<Item, string> = {
  colour: '配色',
  fonts: '字体搭配',
  lines: '线条与边框',
  shapes: '形状与图框',
  layout: '版式',
  motion: '动画',
  texture: '纹理',
  ornaments: '装饰元素',
  icons: '图标风格',
  charts: '图表风格',
  photos: '照片处理',
}

// One sample palette colours every specimen that is not about colour.
const colours = loadItem<ColourValues>('colour', ROOT)!
let SAMPLE = (colours.find((o) => o.id === 'indigo-dye') ?? colours[0]!).values.light
const role = (r: ColourRole | undefined) => SAMPLE[r ?? 'text']

// Which styles use an option (as default first), by Chinese name.
const styles = new Map(
  readJson<{ id: string; name: { zh: string } }[]>('data/styles.json').map((s) => [
    s.id,
    s.name.zh,
  ]),
)
const defaults = readJson<Record<string, Partial<Record<Item, string[]>>>>('data/defaults.json')
function usedBy(item: Item, id: string): string {
  const first: string[] = []
  const alt: string[] = []
  for (const [style, d] of Object.entries(defaults)) {
    const list = d[item] ?? []
    if (list[0] === id) first.push(style)
    else if (list.includes(id)) alt.push(style)
  }
  const names = [...first, ...alt].slice(0, 3).map((s) => styles.get(s) ?? s)
  return names.length ? `常用于：${names.join('、')}` : ''
}

const card = (item: Item, o: ItemOption<unknown>, specimen: string, wide = false) =>
  `<figure class="card${wide ? ' wide' : ''}"><div class="specimen">${specimen}</div><figcaption><b>${esc(label(o))}</b><code>${esc(o.id)}</code><small>${esc(usedBy(item, o.id))}</small></figcaption></figure>`

// ── specimens ────────────────────────────────────────────────────────────────────
function colourSpecimen(v: ColourValues): string {
  const set = (s: ColourValues['light']) =>
    `<div class="pal" style="background:${s.ground};color:${s.text}"><span class="t">Aa 字</span><span style="color:${s.muted}">正文</span><i style="background:${s.primary}"></i><i style="background:${s.accent}"></i><i style="background:${s.accent2}"></i><i style="background:${s.surface};outline:1px solid ${s.line}"></i></div>`
  return set(v.light) + set(v.dark)
}

interface Face {
  family: string
  weight: number
}
const fontFaces = new Map<string, Set<number>>()
const useFace = (f: Face | undefined) => {
  if (!f) return
  fontFaces.set(f.family, (fontFaces.get(f.family) ?? new Set()).add(f.weight))
}
function fontSpecimen(v: {
  heading: Face
  body: Face
  scripts: Record<string, { heading: Face; body: Face }>
}): string {
  for (const f of [
    v.heading,
    v.body,
    v.scripts['zh-Hans']?.heading,
    v.scripts.ja?.heading,
    v.scripts.ko?.heading,
  ])
    useFace(f)
  const face = (f: Face | undefined, text: string, size: number) =>
    f
      ? `<div style="font-family:'${f.family}',serif;font-weight:${f.weight};font-size:${size}px">${text}</div>`
      : ''
  return `<div class="fontspec">${face(v.heading, 'Harbour Lights', 26)}${face(v.body, 'A quiet room by the water, open daily.', 14)}${face(v.scripts['zh-Hans']?.heading, '秋日展览', 22)}${face(v.scripts.ja?.heading, '秋の展覧会', 18)}${face(v.scripts.ko?.heading, '가을 전시', 18)}</div>`
}

const WAVE = 'M10 26 C 80 6, 190 46, 270 18'
const DASH: Record<string, string> = { dashed: '8 6', dotted: '1 6', 'dash-dot': '10 5 2 5' }
function lineSpecimen(v: {
  strokeKind?: string
  strokeStyle: string
  strokeCompound?: string
  strokeParams?: Record<string, number>
  width: { border: number }
  role: ColourRole
  glow?: boolean
}): string {
  // the line role is too faint on a small specimen; draw those in the text colour
  const c = v.role === 'line' ? SAMPLE.text : role(v.role)
  const w = Math.max(v.width.border, 0.75)
  if (v.width.border === 0)
    return '<svg viewBox="0 0 280 40"><text x="140" y="25" text-anchor="middle" class="muted">无线条</text></svg>'
  if (v.strokeKind) {
    // the band width the option names, drawn as the engine writes it: the thread narrowed by
    // the kind's footprint, never below 1.6 (docs/spec/stylepick.md 5.8.5)
    const footprint = DRAWN_FOOTPRINT[v.strokeKind as keyof typeof DRAWN_FOOTPRINT] ?? 1
    const g = drawnGeometry({
      id: 'review',
      kind: v.strokeKind as never,
      params: v.strokeParams as never,
      width: Math.max(1.6, w / footprint),
      d: WAVE,
    })
    return `<svg viewBox="0 0 280 40">${g.layers
      .map((l) => {
        const fill = drawnToneColor(c, l.tone)
        return l.paths
          .map((d) => `<path d="${d}" fill="${fill}" fill-opacity="${g.opacity * l.alpha}"/>`)
          .join('')
      })
      .join('')}</svg>`
  }
  const dash = DASH[v.strokeStyle] ? ` stroke-dasharray="${DASH[v.strokeStyle]}"` : ''
  const glow = v.glow ? ` filter="drop-shadow(0 0 4px ${c})"` : ''
  const base = `<path d="${WAVE}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${dash}${glow}/>`
  const gap = v.strokeCompound
    ? `<path d="${WAVE}" fill="none" stroke="${SAMPLE.ground}" stroke-width="${w / (v.strokeCompound === 'tri' ? 1.6 : 2.6)}"/>`
    : ''
  const mid =
    v.strokeCompound === 'tri'
      ? `<path d="${WAVE}" fill="none" stroke="${c}" stroke-width="${w / 5}"/>`
      : ''
  return `<svg viewBox="0 0 280 40">${base}${gap}${mid}</svg>`
}

// Two stimulus thumbnails from a byeskills checkout stand in for the user's pictures.
const THUMBS =
  process.env.STIMULI_THUMBS ??
  join(homedir(), 'githubprojects/glad-ai/byeskills/public/design/stimuli/img/thumb')
const thumb = (name: string) => {
  try {
    return `data:image/webp;base64,${readFileSync(join(THUMBS, name)).toString('base64')}`
  } catch {
    return ''
  }
}
let thumbs: string[] | null = null
const pictures = () => (thumbs ??= [thumb('ukiyo-e--still.webp'), thumb('photo-film--scene.webp')])

function shapeSpecimen(
  id: string,
  v: {
    radius?: number
    mask: string
    shadow?: {
      x: number
      y: number
      blur: number
      role: ColourRole
      alpha: number
      inner?: boolean
    }
    glow?: { role: ColourRole; size: number }
    outline?: { width: number; role: ColourRole; style?: string }
  },
): string {
  const W = 150
  const H = 100
  const r = (v.radius ?? 0) * Math.min(W, H)
  const outline = maskOutline({
    mask: v.mask === 'none' ? undefined : v.mask,
    width: W,
    height: H,
  } as never)
  const clip = outline
    ? `<path d="${outline.d}"${outline.fillRule ? ` clip-rule="${outline.fillRule}"` : ''}/>`
    : `<rect width="${W}" height="${H}" rx="${r}"/>`
  const sh =
    v.shadow && !v.shadow.inner
      ? `filter:drop-shadow(${v.shadow.x}px ${v.shadow.y}px ${v.shadow.blur / 2}px ${role(v.shadow.role)}${Math.round(
          v.shadow.alpha * 255,
        )
          .toString(16)
          .padStart(2, '0')})`
      : ''
  const glow = v.glow ? `filter:drop-shadow(0 0 ${v.glow.size / 2}px ${role(v.glow.role)})` : ''
  const stroke = v.outline
    ? outline
      ? `<path d="${outline.d}" fill="none" stroke="${role(v.outline.role)}" stroke-width="${v.outline.width}"${v.outline.style ? ' stroke-dasharray="4 3"' : ''}/>`
      : `<rect width="${W}" height="${H}" rx="${r}" fill="none" stroke="${role(v.outline.role)}" stroke-width="${v.outline.width}"${v.outline.style ? ' stroke-dasharray="4 3"' : ''}/>`
    : ''
  return `<svg viewBox="-12 -12 ${W + 24} ${H + 24}" style="${sh || glow}"><defs><clipPath id="m-${id}">${clip}</clipPath></defs><use href="#pic0" clip-path="url(#m-${id})"/>${stroke}</svg>`
}

let duoFilters = ''
function photoSpecimen(
  id: string,
  v: {
    filters?: Record<string, number>
    recolor?: { kind: string; dark?: ColourRole; light?: ColourRole; threshold?: number }
  },
): string {
  const f = v.filters ?? {}
  const css = [
    f.brightness !== undefined ? `brightness(${f.brightness}%)` : '',
    f.contrast !== undefined ? `contrast(${f.contrast}%)` : '',
    f.saturate !== undefined ? `saturate(${f.saturate}%)` : '',
    f.sepia ? `sepia(${f.sepia}%)` : '',
    f.grayscale ? `grayscale(${f.grayscale}%)` : '',
    f.hueRotate ? `hue-rotate(${f.hueRotate}deg)` : '',
    f.blur ? `blur(${f.blur}px)` : '',
  ]
    .join(' ')
    .trim()
  let filter = css
  if (v.recolor) {
    const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    if (v.recolor.kind === 'duotone-from-palette') {
      const [d, l] = [hex(role(v.recolor.dark)), hex(role(v.recolor.light))]
      duoFilters += `<filter id="f-${id}"><feColorMatrix type="saturate" values="0"/><feComponentTransfer>${['R', 'G', 'B'].map((ch, i) => `<feFunc${ch} type="table" tableValues="${d[i]!.toFixed(3)} ${l[i]!.toFixed(3)}"/>`).join('')}</feComponentTransfer></filter>`
    } else
      duoFilters += `<filter id="f-${id}"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="discrete" tableValues="0 1"/><feFuncG type="discrete" tableValues="0 1"/><feFuncB type="discrete" tableValues="0 1"/></feComponentTransfer></filter>`
    filter = `url(#f-${id})`
  }
  return [0, 1]
    .map((i) => `<div class="ph ph${i}" style="filter:${filter || 'none'}"></div>`)
    .join('')
}

function motionSpecimen(v: MotionValues): string {
  const part = (p: 'heading' | 'text' | 'picture', cls: string, i: number) => {
    const e = v.entrance[p]
    return `<div class="m ${cls}" data-effect="${e ?? ''}" style="--d:${v.duration[p]}ms;--delay:${i * v.stagger}ms"></div>`
  }
  const t = v.transition ? `翻页：${v.transition.effect} ${v.transition.duration}ms` : '翻页：无'
  return `<div class="motion">${part('heading', 'mh', 0)}${part('text', 'mt', 1)}${part('picture', 'mp', 2)}</div><small class="muted">${esc(t)}${v.emphasis ? `，强调：${v.emphasis}` : ''}</small><button type="button" class="play">播放</button>`
}

function textureSpecimen(v: TextureValues): string {
  const tile = textureTile(v, role(v.role), 7)
  const bg = tile
    ? `background:${SAMPLE.ground} url("${tile.src}") repeat;background-size:${tile.tile.width}px`
    : `background:${SAMPLE.ground}`
  return `<div class="tex" style="${esc(bg)}"></div>`
}

function layoutSpecimen(v: LayoutValues): string {
  const W = 160
  const H = 110
  const m = 6 + v.whitespace * 22
  const blocks = v.density === 'sparse' ? 2 : v.density === 'medium' ? 4 : 7
  const pic = v.pictureShare
  const iw = W - 2 * m
  const ih = H - 2 * m
  const picW = iw * Math.sqrt(pic)
  const x0 = v.align === 'center' ? m + (iw - iw * 0.6) / 2 : m
  const jitter = (i: number) =>
    v.grid === 'free' ? ((i * 37) % 11) - 5 : v.grid === 'loose' ? ((i * 23) % 5) - 2 : 0
  let s = `<rect x="${m + iw - picW}" y="${m}" width="${picW}" height="${ih * Math.sqrt(pic)}" fill="${SAMPLE.primary}" fill-opacity="0.35"/>`
  s += `<rect x="${x0}" y="${m}" width="${iw * 0.6}" height="8" fill="${SAMPLE.text}"/>`
  for (let i = 0; i < blocks; i++)
    s += `<rect x="${x0 + jitter(i)}" y="${m + 14 + i * ((ih - 16) / blocks)}" width="${iw * (v.align === 'mixed' && i % 2 ? 0.35 : 0.5)}" height="3" fill="${SAMPLE.muted}"/>`
  return `<svg viewBox="0 0 ${W} ${H}" style="background:${SAMPLE.ground}">${s}</svg>`
}

function ornamentSpecimen(v: OrnamentValues): string {
  const piece = (kind: keyof OrnamentValues['pieces'], w: number, h: number) => {
    const p = v.pieces[kind]
    if (!p) return ''
    if ('shape' in p) {
      const g = shapeGeometry({ shapeId: p.shape, width: h, height: h })
      return `<svg class="o-${kind}" viewBox="0 0 ${h} ${h}" style="height:${h}px"><path d="${g.d}" fill="${role(p.role)}"/></svg>`
    }
    return `<span class="o-${kind}" style="display:inline-block;height:${h}px;aspect-ratio:${p.aspect}">${p.svg.replace('<svg ', '<svg style="width:100%;height:100%" ')}</span>`
  }
  return `<div class="orn">${piece('corner', 48, 48)}${piece('sticker', 44, 44)}${piece('frame', 90, 64)}${piece('divider', 220, 18)}${piece('edge', 220, 14)}</div>`
}

const ICONS = [
  ['house', 'house'],
  ['search', 'magnifying-glass'],
  ['mail', 'envelope-simple'],
  ['settings', 'gear'],
  ['heart', 'heart'],
  ['calendar', 'calendar-blank'],
] as const
const LUCIDE_STROKE: Record<string, number> = { thin: 1, light: 1.5, regular: 2, bold: 2.75 }
const pascal = (k: string) => k.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase())
function iconSpecimen(v: {
  library: string
  weight: string
  role: ColourRole
  accentRole?: ColourRole
}): string {
  const c = role(v.role)
  return ICONS.map(([l, p]) => {
    if (v.library === 'lucide') {
      const node =
        (lucide as unknown as Record<string, [string, Record<string, string>][]>)[pascal(l)] ?? []
      const body = node
        .map(
          ([tag, a]) =>
            `<${tag} ${Object.entries(a)
              .map(([k, val]) => `${k}="${val}"`)
              .join(' ')}/>`,
        )
        .join('')
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="${LUCIDE_STROKE[v.weight] ?? 2}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
    }
    const file = join(
      ROOT,
      '../../node_modules/@phosphor-icons/core/assets',
      v.weight,
      `${p}${v.weight === 'regular' ? '' : `-${v.weight}`}.svg`,
    )
    const svg = readFileSync(file, 'utf8').replace('fill="currentColor"', `fill="${c}"`)
    return v.accentRole
      ? svg.replace(/opacity="0\.2"/g, `opacity="0.35" fill="${role(v.accentRole)}"`)
      : svg
  }).join('')
}

function chartSpecimen(v: {
  seriesRoles: ColourRole[]
  lineWidth: number
  barRadius: number
  gridlines: boolean
  gridRole: ColourRole
  fontRole: ColourRole
  fontSize: number
  dataLabels: boolean
  marker: string
}): string {
  const data = [
    [5, 8, 6, 9],
    [3, 5, 7, 6],
  ]
  const fs = v.fontSize / 2
  let s = ''
  if (v.gridlines)
    for (let i = 1; i <= 3; i++)
      s += `<line x1="20" x2="200" y1="${100 - i * 25}" y2="${100 - i * 25}" stroke="${role(v.gridRole)}" stroke-width="0.6"/>`
  data[0]!.forEach((val, i) => {
    const h = val * 9
    const x = 30 + i * 42
    const r = v.barRadius * 16
    s += `<rect x="${x}" y="${100 - h}" width="16" height="${h}" rx="${r}" fill="${role(v.seriesRoles[0])}"/>`
    if (v.dataLabels)
      s += `<text x="${x + 8}" y="${96 - h}" font-size="${fs}" text-anchor="middle" fill="${role(v.fontRole)}">${val}</text>`
  })
  const pts = data[1]!.map((val, i) => [46 + i * 42, 100 - val * 9] as const)
  s += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${role(v.seriesRoles[1])}" stroke-width="${v.lineWidth / 2}"/>`
  if (v.marker !== 'none')
    for (const [x, y] of pts)
      s +=
        v.marker === 'circle'
          ? `<circle cx="${x}" cy="${y}" r="3" fill="${role(v.seriesRoles[1])}"/>`
          : v.marker === 'square'
            ? `<rect x="${x - 3}" y="${y - 3}" width="6" height="6" fill="${role(v.seriesRoles[1])}"/>`
            : `<path d="M${x} ${y - 4}L${x + 4} ${y}L${x} ${y + 4}L${x - 4} ${y}Z" fill="${role(v.seriesRoles[1])}"/>`
  ;['一', '二', '三', '四'].forEach(
    (t, i) =>
      (s += `<text x="${38 + i * 42}" y="112" font-size="${fs}" text-anchor="middle" fill="${role(v.fontRole)}">${t}</text>`),
  )
  return `<svg viewBox="0 0 210 116" style="background:${SAMPLE.ground}">${s}</svg>`
}

// ── page ─────────────────────────────────────────────────────────────────────────
function specimen(item: Item, o: ItemOption<unknown>): { html: string; wide?: boolean } {
  const v = o.values as never
  switch (item) {
    case 'colour':
      return { html: colourSpecimen(v) }
    case 'fonts':
      return { html: fontSpecimen(v) }
    case 'lines':
      return { html: lineSpecimen(v) }
    case 'shapes':
      return { html: shapeSpecimen(o.id, v) }
    case 'photos':
      return { html: photoSpecimen(o.id, v), wide: true }
    case 'motion':
      return { html: motionSpecimen(v) }
    case 'texture':
      return { html: textureSpecimen(v) }
    case 'layout':
      return { html: layoutSpecimen(v) }
    case 'ornaments':
      return { html: ornamentSpecimen(v), wide: true }
    case 'icons':
      return { html: `<div class="icons">${iconSpecimen(v)}</div>` }
    case 'charts':
      return { html: chartSpecimen(v) }
  }
}

function section(item: Item): string {
  const options = loadItem<unknown>(item, ROOT)
  if (!options) return ''
  const cards = options.map((o) => {
    const { html, wide } = specimen(item, o)
    return card(item, o, html, wide)
  })
  return `<section id="${item}"><h2>${ITEM_NAMES[item]}<span>${options.length} 个选项</span></h2><div class="grid grid-${item}">${cards.join('')}</div></section>`
}

// ── spot check: the whole default bundle of the most used styles, in their own colours ──
const SPOT_ITEMS: Item[] = [
  'fonts',
  'lines',
  'shapes',
  'texture',
  'ornaments',
  'icons',
  'charts',
  'layout',
]
function spotCheck(n: number): string {
  const uses = new Map<string, number>()
  const dir = join(ROOT, '../templates/templates')
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')))
    for (const st of (JSON.parse(readFileSync(join(dir, f), 'utf8')) as { styles?: string[] })
      .styles ?? [])
      uses.set(st, (uses.get(st) ?? 0) + 1)
  const top = [...uses]
    .filter(([id]) => defaults[id])
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
  const byItem = new Map(
    ITEMS.map((i) => [i, new Map((loadItem<unknown>(i, ROOT) ?? []).map((o) => [o.id, o]))]),
  )
  const sample = SAMPLE
  const rows = top.map(([id, count]) => {
    const own = colourFromStyle(id, ROOT).values.light
    SAMPLE = own
    const d = defaults[id] ?? {}
    const vars = Object.entries(own)
      .map(([k, v]) => `--role-${k}:${v}`)
      .join(';')
    const cell = (item: Item) => {
      const o = byItem.get(item)!.get(d[item]?.[0] ?? '')
      return o
        ? `<figure class="cell"><div class="specimen" style="background:${own.ground};color:${own.text};${vars}">${specimen(item, o).html}</div><figcaption>${ITEM_NAMES[item]}：${esc(label(o))}</figcaption></figure>`
        : ''
    }
    const motion = byItem.get('motion')!.get(d.motion?.[0] ?? '')
    const photo = byItem.get('photos')!.get(d.photos?.[0] ?? '')
    const swatches = (['ground', 'surface', 'text', 'primary', 'accent', 'accent2'] as const)
      .map((r) => `<i style="background:${own[r]}"></i>`)
      .join('')
    return `<article class="bundle"><h3>${esc(styles.get(id) ?? id)}<code>${esc(id)}</code><small>${count} 个模板</small></h3><div class="sw">${swatches}<span>动画：${esc(motion ? label(motion) : '—')} · 照片：${esc(photo ? label(photo) : '—')}</span></div><div class="cells">${SPOT_ITEMS.map(cell).join('')}</div></article>`
  })
  SAMPLE = sample
  return `<section id="spot"><h2>风格抽查<span>模板里最常用的 ${n} 个风格的整套默认搭配，用各自的配色</span></h2>${rows.join('')}</section>`
}

const sections = spotCheck(20) + ITEMS.map(section).join('')
const families = [...fontFaces].sort(([a], [b]) => (a < b ? -1 : 1))
const text = encodeURIComponent(
  'Harbour Lights A quiet room by the water, open daily.秋日展览秋の展覧会가을 전시',
)
const fontLinks: string[] = []
for (let i = 0; i < families.length; i += 25)
  fontLinks.push(
    `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${families
      .slice(i, i + 25)
      .map(
        ([f, w]) =>
          `family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@${[...w].sort((a, b) => a - b).join(';')}`,
      )
      .join('&')}&text=${text}&display=swap">`,
  )
const roleVars = Object.entries(SAMPLE)
  .map(([k, v]) => `--role-${k}:${v}`)
  .join(';')

const html = `<title>风格选项审阅</title>
<meta name="claude:viewport-fit-sides" content="cover">
${fontLinks.join('\n')}
<style>
/* Layout: a sticky item index over a wrapping grid of specimen cards, one section per item. */
:root{--bg:#f6f5f2;--panel:#ffffff;--ink:#1f2328;--muted:#6a6f76;--rule:#dcdad4;--accent:#2f5d8a;--sans:"Noto Sans SC",system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;${roleVars}}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){--bg:#17191c;--panel:#202328;--ink:#e8e6e1;--muted:#9aa0a6;--rule:#33373d;--accent:#8db4dc;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#17191c;--panel:#202328;--ink:#e8e6e1;--muted:#9aa0a6;--rule:#33373d;--accent:#8db4dc;color-scheme:dark}
body{background:var(--bg);color:var(--ink);font-family:var(--sans);padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:0 48px}
header{padding-block:24px 8px;max-width:72ch}
h1{font-size:1.6rem;margin:0 0 6px;text-wrap:balance}
header p{color:var(--muted);margin:0;line-height:1.6}
nav{position:sticky;top:env(safe-area-inset-top,0px);background:var(--bg);display:flex;flex-wrap:wrap;gap:6px 14px;padding-block:10px;border-bottom:1px solid var(--rule);z-index:2}
nav a{color:var(--accent);text-decoration:none;font-size:.9rem}
nav a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
section{padding-top:28px}
h2{font-size:1.15rem;display:flex;gap:10px;align-items:baseline;margin:0 0 12px}
h2 span{color:var(--muted);font-size:.85rem;font-weight:400}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
.grid-photos,.grid-ornaments{grid-template-columns:repeat(auto-fill,minmax(300px,1fr))}
.card{margin:0;background:var(--panel);border:1px solid var(--rule);border-radius:6px;padding:10px;display:flex;flex-direction:column;gap:8px;min-width:0}
.specimen{min-height:70px;display:flex;flex-direction:column;justify-content:center;gap:6px;overflow:hidden}
.specimen svg{width:100%;height:auto;max-height:130px}
figcaption{display:flex;flex-direction:column;gap:2px;font-size:.85rem}
figcaption code{font-family:var(--mono);font-size:.72rem;color:var(--muted)}
figcaption small{color:var(--muted);font-size:.75rem;line-height:1.4}
.muted{color:var(--muted);fill:var(--muted);font-size:.75rem}
.pal{display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:4px}
.pal .t{font-weight:700;margin-right:auto}
.pal i{width:14px;height:14px;border-radius:50%;display:inline-block}
.fontspec{background:${SAMPLE.ground};color:${SAMPLE.text};padding:8px;border-radius:4px;line-height:1.25}
.ph{width:48%;aspect-ratio:3/2;border-radius:3px;background-size:cover;background-position:center}.ph0{background-image:url(${pictures()[0]})}.ph1{background-image:url(${pictures()[1]})}
.specimen:has(.ph){flex-direction:row;gap:4%}
.tex{height:90px;border-radius:4px}
.orn{display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:${SAMPLE.ground};padding:8px;border-radius:4px}
.orn .o-divider,.orn .o-edge{flex-basis:100%}
.icons{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;background:${SAMPLE.ground};padding:8px;border-radius:4px}
.icons svg{width:100%;height:auto}
.motion{display:grid;grid-template-columns:2fr 1fr;grid-template-rows:auto auto;gap:6px;background:${SAMPLE.ground};padding:8px;border-radius:4px;height:70px}
.m{border-radius:2px}.mh{background:${SAMPLE.text};height:12px}.mt{background:${SAMPLE.muted};height:22px}.mp{background:${SAMPLE.primary};grid-row:1/3;grid-column:2}
.bundle{background:var(--panel);border:1px solid var(--rule);border-radius:6px;padding:12px;margin-bottom:14px}
.bundle h3{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin:0 0 8px;font-size:1rem}
.bundle h3 code{font-family:var(--mono);font-size:.72rem;color:var(--muted)}.bundle h3 small{color:var(--muted);font-weight:400;font-size:.78rem}
.sw{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;font-size:.8rem;color:var(--muted)}.sw i{width:18px;height:18px;border-radius:3px;outline:1px solid var(--rule)}.sw span{margin-left:6px}
.cells{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}.cell{margin:0;min-width:0}.cell .specimen{border-radius:4px;padding:6px;min-height:90px}.cell .fontspec,.cell .orn,.cell .icons{background:transparent;color:inherit}.cell figcaption{font-size:.75rem;color:var(--muted);margin-top:4px}
.play{align-self:flex-start;font:inherit;font-size:.8rem;padding:3px 10px;border:1px solid var(--rule);background:var(--panel);color:var(--ink);border-radius:4px;cursor:pointer}
.play:focus-visible{outline:2px solid var(--accent)}
.run [data-effect]{animation-duration:var(--d);animation-delay:var(--delay);animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.2,1)}
.run [data-effect="fade"]{animation-name:fade}.run [data-effect="fly-up"]{animation-name:up}.run [data-effect="fly-down"]{animation-name:down}.run [data-effect="fly-left"]{animation-name:left}.run [data-effect="fly-right"]{animation-name:right}.run [data-effect="zoom"]{animation-name:zoom}.run [data-effect="wipe"]{animation-name:wipe}.run [data-effect="typewriter"]{animation-name:type;animation-timing-function:steps(12)}
@keyframes fade{from{opacity:0}}@keyframes up{from{opacity:0;transform:translateY(16px)}}@keyframes down{from{opacity:0;transform:translateY(-16px)}}@keyframes left{from{opacity:0;transform:translateX(24px)}}@keyframes right{from{opacity:0;transform:translateX(-24px)}}@keyframes zoom{from{opacity:0;transform:scale(.6)}}@keyframes wipe{from{clip-path:inset(0 100% 0 0)}}@keyframes type{from{clip-path:inset(0 100% 0 0)}}
@media (prefers-reduced-motion: reduce){.run [data-effect]{animation-name:fade!important}}
</style>
<header><h1>风格选项审阅</h1><p>GladOffice 风格系统第 2 步的 11 个选项库。每张卡片是一个选项的小样，下方注明它是哪些风格的默认或备选。配色以外的小样都用同一套示例配色“${esc(label(colours.find((o) => o.id === 'indigo-dye') ?? colours[0]!))}”。</p></header>
<nav><a href="#spot">风格抽查</a>${ITEMS.map((i) => `<a href="#${i}">${ITEM_NAMES[i]}</a>`).join('')}</nav>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><image id="pic0" href="${pictures()[0]}" width="150" height="100" preserveAspectRatio="xMidYMid slice"/></defs>${duoFilters}</svg>
${sections}
<script>
document.querySelectorAll('.play').forEach(function (b) {
  b.addEventListener('click', function () {
    var box = b.parentElement.querySelector('.motion')
    box.classList.remove('run'); void box.offsetWidth; box.classList.add('run')
  })
})
</script>
`

mkdirSync(join(ROOT, 'review'), { recursive: true })
writeFileSync(join(ROOT, 'review/stylepick-items.html'), html)
console.log(
  `wrote review/stylepick-items.html (${Math.round(html.length / 1024)} KB, ${families.length} font families)`,
)
