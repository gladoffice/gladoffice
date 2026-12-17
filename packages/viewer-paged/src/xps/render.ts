// SPDX-License-Identifier: Apache-2.0
/**
 * An XPS FixedPage as SVG, built with DOM calls from the page's markup (docs/spec/viewers.md,
 * Fixed-page documents): Canvas, Path and Glyphs with their transforms, opacity, clips and
 * brushes, resource dictionaries in the page and in remote parts, and links. Page markup is
 * never inserted as HTML; only attributes computed here are set. Pictures and fonts come
 * from the caller, which resolves them inside the package only.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { abbreviated, matrix, numbers, pathGeometry, type Geometry } from './geometry'
import { glyphText } from './package'

const SVG = 'http://www.w3.org/2000/svg'
/** a picture that cannot be shown (JPEG XR, a missing part) and a colour that cannot be read */
const GREY = '#a0a0a0'

export interface PictureSource {
  url: string
  /** the picture's size in 1/96 inch */
  width: number
  height: number
}

export interface PageResources {
  /** the picture of a part, or null when it cannot be shown */
  picture(part: string): PictureSource | null
  /** the CSS font family of a font part, or null */
  font(part: string): string | null
  /** the root element of a remote resource dictionary part, or null */
  dictionary(part: string): Element | null
  /** a part name for `uri` relative to `base`, or null when it is outside the package */
  resolve(base: string, uri: string): string | null
}

type Scope = Map<string, Element>

interface Context {
  doc: Document
  part: string
  defs: SVGDefsElement
  resources: PageResources
  scopes: Scope[]
  nextId: () => string
  /** visual brushes drawn in this page so far */
  visuals: number
}

// brushes whose visuals fill with each other grow exponentially, on the main thread
const MAX_VISUALS = 256

function svg<K extends keyof SVGElementTagNameMap>(
  ctx: Context,
  name: K,
  attrs: Record<string, string | number | null | undefined> = {},
): SVGElementTagNameMap[K] {
  const el = ctx.doc.createElementNS(SVG, name)
  for (const [key, value] of Object.entries(attrs))
    if (value !== null && value !== undefined && value !== '') el.setAttribute(key, String(value))
  return el
}

const keyOf = (el: Element) =>
  Array.from(el.attributes).find((a) => a.localName === 'Key')?.value ?? null

/** the property `name` of `el`: its attribute, or the first element of `<El.name>` */
function prop(el: Element, name: string): string | Element | null {
  const attr = el.getAttribute(name)
  if (attr !== null) return attr
  const child = Array.from(el.children).find((c) => c.localName === `${el.localName}.${name}`)
  return child?.firstElementChild ?? null
}

/** `{StaticResource key}` resolved through the scopes; other values as they are */
function resolve(ctx: Context, value: string | Element | null): string | Element | null {
  if (typeof value !== 'string') return value
  const ref = /^\{\s*StaticResource\s+([^}\s]+)\s*\}$/.exec(value)
  if (!ref) return value
  for (let i = ctx.scopes.length - 1; i >= 0; i--) {
    const found = ctx.scopes[i]!.get(ref[1]!)
    if (found) return found
  }
  return null
}

/** the scope of an element's `<El.Resources>`: inline entries and a remote dictionary */
function scopeOf(ctx: Context, el: Element): Scope | null {
  const holder = Array.from(el.children).find((c) => c.localName === `${el.localName}.Resources`)
  const dict = holder?.firstElementChild
  if (!dict) return null
  const scope: Scope = new Map()
  const source = dict.getAttribute('Source')
  const remotePart = source ? ctx.resources.resolve(ctx.part, source) : null
  const remote = remotePart ? ctx.resources.dictionary(remotePart) : null
  for (const entry of Array.from((remote ?? dict).children)) {
    const key = keyOf(entry)
    if (key) scope.set(key, entry)
  }
  return scope
}

// ── colours and brushes ──

const channel = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255)
const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)

/** an XPS colour (`#RRGGBB`, `#AARRGGBB`, `sc#a,r,g,b`, `sc#r,g,b`) as an SVG colour and alpha */
function colour(value: string): { color: string; alpha: number } {
  const v = value.trim()
  const hex = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.exec(v)?.[1]
  if (hex) {
    const alpha = hex.length === 8 ? parseInt(hex.slice(0, 2), 16) / 255 : 1
    return { color: `#${hex.slice(-6).toLowerCase()}`, alpha }
  }
  if (/^sc#/i.test(v)) {
    const n = numbers(v.slice(3))
    const [a, r, g, b] = n.length >= 4 ? n : [1, ...n]
    const rgb = [r, g, b].map((c) => channel(toSrgb(c ?? 0)))
    return { color: `rgb(${rgb.join(',')})`, alpha: Math.min(1, Math.max(0, a ?? 1)) }
  }
  // ContextColor and anything else: a neutral grey with the colour's alpha where given
  const alpha = /^ContextColor\s+\S+\s+([\d.]+)/i.exec(v)?.[1]
  return { color: GREY, alpha: alpha ? Math.min(1, Number(alpha)) : 1 }
}

type Fill =
  | { kind: 'paint'; paint: string; opacity: number }
  | {
      kind: 'content'
      /** the brush's picture placed at its viewport, in the brush's space */
      content: () => SVGElement
      tiled: boolean
      viewport: number[]
      transform: string | null
      opacity: number
    }

const opacityOf = (el: Element) => {
  const o = Number(el.getAttribute('Opacity') ?? 1)
  return Number.isFinite(o) ? Math.min(1, Math.max(0, o)) : 1
}

function brushTransform(ctx: Context, brush: Element): string | null {
  const t = resolve(ctx, prop(brush, 'Transform'))
  if (typeof t === 'string') return matrix(t)
  return t ? matrix(t.getAttribute('Matrix')) : null
}

function gradient(ctx: Context, brush: Element, linear: boolean): Fill {
  const id = ctx.nextId()
  const transform = brushTransform(ctx, brush)
  const relative = brush.getAttribute('MappingMode') === 'RelativeToBoundingBox'
  const spread =
    { Reflect: 'reflect', Repeat: 'repeat' }[brush.getAttribute('SpreadMethod') ?? ''] ?? 'pad'
  let el: SVGElement
  if (linear) {
    const [x1, y1] = numbers(brush.getAttribute('StartPoint'))
    const [x2, y2] = numbers(brush.getAttribute('EndPoint'))
    el = svg(ctx, 'linearGradient', { id, x1, y1, x2, y2, gradientTransform: transform })
  } else {
    const [cx = 0, cy = 0] = numbers(brush.getAttribute('Center'))
    const [fx = cx, fy = cy] = numbers(brush.getAttribute('GradientOrigin'))
    const rx = Number(brush.getAttribute('RadiusX')) || 0
    const ry = Number(brush.getAttribute('RadiusY')) || rx
    const squash =
      rx && ry !== rx ? `translate(${cx} ${cy}) scale(1 ${ry / rx}) translate(${-cx} ${-cy})` : ''
    const gradientTransform = [transform, squash].filter(Boolean).join(' ')
    el = svg(ctx, 'radialGradient', { id, cx, cy, fx, fy, r: rx, gradientTransform })
  }
  el.setAttribute('gradientUnits', relative ? 'objectBoundingBox' : 'userSpaceOnUse')
  el.setAttribute('spreadMethod', spread)
  const stops = Array.from(brush.getElementsByTagNameNS('*', 'GradientStop'))
  for (const stop of stops) {
    const { color, alpha } = colour(stop.getAttribute('Color') ?? '#000000')
    el.append(
      svg(ctx, 'stop', {
        offset: Number(stop.getAttribute('Offset')) || 0,
        'stop-color': color,
        'stop-opacity': alpha === 1 ? null : alpha,
      }),
    )
  }
  ctx.defs.append(el)
  return { kind: 'paint', paint: `url(#${id})`, opacity: opacityOf(brush) }
}

/** the brush's viewbox placed at its viewport, holding `inner` */
function placed(ctx: Context, viewbox: number[], viewport: number[], inner: SVGElement) {
  const [x = 0, y = 0, width = 0, height = 0] = viewport
  const box = svg(ctx, 'svg', {
    x,
    y,
    width,
    height,
    viewBox: viewbox.length === 4 ? viewbox.join(' ') : null,
    preserveAspectRatio: 'none',
    overflow: 'hidden',
  })
  box.append(inner)
  return box
}

const greyBox = (ctx: Context, viewport: number[]) =>
  placed(ctx, [], viewport, svg(ctx, 'rect', { width: '100%', height: '100%', fill: GREY }))

function contentBrush(ctx: Context, brush: Element): Fill {
  const viewport = numbers(brush.getAttribute('Viewport'))
  const viewbox = numbers(brush.getAttribute('Viewbox'))
  const tiled = !!brush.getAttribute('TileMode') && brush.getAttribute('TileMode') !== 'None'
  const transform = brushTransform(ctx, brush)
  let content: () => SVGElement
  if (brush.localName === 'ImageBrush') {
    const source = brush.getAttribute('ImageSource') ?? ''
    const part = /^\{/.test(source) ? null : ctx.resources.resolve(ctx.part, source)
    const picture = part ? ctx.resources.picture(part) : null
    content = () => {
      if (!picture) return greyBox(ctx, viewport)
      const image = svg(ctx, 'image', {
        width: picture.width,
        height: picture.height,
        preserveAspectRatio: 'none',
      })
      image.setAttribute('href', picture.url)
      return placed(ctx, viewbox, viewport, image)
    }
  } else {
    const visual = resolve(ctx, prop(brush, 'Visual'))
    content = () => {
      if (++ctx.visuals > MAX_VISUALS) return greyBox(ctx, viewport)
      const g = svg(ctx, 'g')
      if (visual instanceof Element) renderElement(ctx, visual, g)
      return placed(ctx, viewbox, viewport, g)
    }
  }
  return { kind: 'content', content, tiled, viewport, transform, opacity: opacityOf(brush) }
}

/** a brush property (`Fill`, `Stroke`) as a fill; null where there is none */
function brushOf(ctx: Context, el: Element, name: string): Fill | null {
  const value = resolve(ctx, prop(el, name))
  if (!value) return null
  if (typeof value === 'string') {
    const { color, alpha } = colour(value)
    return { kind: 'paint', paint: color, opacity: alpha }
  }
  switch (value.localName) {
    case 'SolidColorBrush': {
      const { color, alpha } = colour(value.getAttribute('Color') ?? '#000000')
      return { kind: 'paint', paint: color, opacity: alpha * opacityOf(value) }
    }
    case 'LinearGradientBrush':
      return gradient(ctx, value, true)
    case 'RadialGradientBrush':
      return gradient(ctx, value, false)
    case 'ImageBrush':
    case 'VisualBrush':
      return contentBrush(ctx, value)
  }
  return null
}

/** a content brush as a pattern paint, one tile per viewport */
function patternPaint(ctx: Context, fill: Extract<Fill, { kind: 'content' }>): string {
  const id = ctx.nextId()
  const [x = 0, y = 0, width = 0, height = 0] = fill.viewport
  const pattern = svg(ctx, 'pattern', {
    id,
    patternUnits: 'userSpaceOnUse',
    x,
    y,
    width,
    height,
    patternTransform: fill.transform,
  })
  const inner = fill.content()
  inner.setAttribute('x', '0')
  inner.setAttribute('y', '0')
  pattern.append(inner)
  ctx.defs.append(pattern)
  return `url(#${id})`
}

const paintOf = (ctx: Context, fill: Fill) =>
  fill.kind === 'paint' ? fill.paint : patternPaint(ctx, fill)

// ── elements ──

function geometryOf(ctx: Context, value: string | Element | null): Geometry | null {
  const v = resolve(ctx, value)
  if (!v) return null
  if (typeof v === 'string') return abbreviated(v)
  if (v.localName !== 'PathGeometry') return null
  const t = resolve(ctx, prop(v, 'Transform'))
  const transform = typeof t === 'string' ? matrix(t) : t ? matrix(t.getAttribute('Matrix')) : null
  return pathGeometry(v, transform)
}

/** the common attributes of Canvas, Path and Glyphs: transform, opacity, clip, link */
function common(ctx: Context, el: Element, node: SVGElement): SVGElement {
  const t = resolve(ctx, prop(el, 'RenderTransform'))
  const transform = typeof t === 'string' ? matrix(t) : t ? matrix(t.getAttribute('Matrix')) : null
  const opacity = opacityOf(el)
  const clip = geometryOf(ctx, prop(el, 'Clip'))
  let out = node
  if (clip) {
    const id = ctx.nextId()
    const clipPath = svg(ctx, 'clipPath', { id })
    clipPath.append(
      svg(ctx, 'path', { d: clip.d, 'clip-rule': clip.fillRule, transform: clip.transform }),
    )
    ctx.defs.append(clipPath)
    // the clip is in the element's space: inside the transform
    out = svg(ctx, 'g', { 'clip-path': `url(#${id})` })
    out.append(node)
  }
  if (transform || opacity < 1) {
    const g = svg(ctx, 'g', { transform, opacity: opacity < 1 ? opacity : null })
    g.append(out)
    out = g
  }
  const uri = el.getAttribute('FixedPage.NavigateUri')
  if (uri && /^https?:\/\//i.test(uri.trim())) {
    const a = svg(ctx, 'a', { target: '_blank', rel: 'noopener noreferrer' })
    a.setAttribute('href', uri.trim())
    a.append(out)
    out = a
  }
  return out
}

const CAPS: Record<string, string> = { Round: 'round', Square: 'square', Triangle: 'round' }
const JOINS: Record<string, string> = { Round: 'round', Bevel: 'bevel' }

function renderPath(ctx: Context, el: Element): SVGElement | null {
  const geometry = geometryOf(ctx, prop(el, 'Data'))
  if (!geometry?.d) return null
  const fill = brushOf(ctx, el, 'Fill')
  const stroke = brushOf(ctx, el, 'Stroke')
  const thickness = Number(el.getAttribute('StrokeThickness') ?? 1) || 1
  const dashes = numbers(el.getAttribute('StrokeDashArray')).map((n) => n * thickness)
  const strokeAttrs = stroke
    ? {
        stroke: paintOf(ctx, stroke),
        'stroke-opacity': stroke.opacity < 1 ? stroke.opacity : null,
        'stroke-width': thickness,
        'stroke-linecap': CAPS[el.getAttribute('StrokeStartLineCap') ?? ''] ?? null,
        'stroke-linejoin': JOINS[el.getAttribute('StrokeLineJoin') ?? ''] ?? null,
        'stroke-miterlimit': el.getAttribute('StrokeMiterLimit'),
        'stroke-dasharray': dashes.length ? dashes.join(' ') : null,
      }
    : {}
  const base = { d: geometry.d, 'fill-rule': geometry.fillRule, transform: geometry.transform }
  if (fill?.kind === 'content' && !fill.tiled) {
    // an untiled picture: the picture clipped to the path, the stroke drawn over it
    const id = ctx.nextId()
    const clipPath = svg(ctx, 'clipPath', { id })
    clipPath.append(svg(ctx, 'path', { ...base, 'clip-rule': geometry.fillRule }))
    ctx.defs.append(clipPath)
    const g = svg(ctx, 'g')
    const picture = svg(ctx, 'g', {
      'clip-path': `url(#${id})`,
      opacity: fill.opacity < 1 ? fill.opacity : null,
    })
    const inBrushSpace = svg(ctx, 'g', { transform: fill.transform })
    inBrushSpace.append(fill.content())
    picture.append(inBrushSpace)
    g.append(picture)
    if (stroke) g.append(svg(ctx, 'path', { ...base, fill: 'none', ...strokeAttrs }))
    return g
  }
  return svg(ctx, 'path', {
    ...base,
    fill: fill ? paintOf(ctx, fill) : 'none',
    'fill-opacity': fill && fill.opacity < 1 ? fill.opacity : null,
    ...strokeAttrs,
  })
}

/** the x of each character from `Indices` advances (1/100 em), as far as they are given */
function glyphPositions(originX: number, emSize: number, indices: string, count: number): number[] {
  const xs = [originX]
  const entries = indices ? indices.split(';') : []
  for (let i = 0; i < count - 1; i++) {
    const entry = entries[i]
    if (entry === undefined || entry.includes('(')) break
    const advance = entry.split(',')[1]
    if (advance === undefined || advance.trim() === '' || !Number.isFinite(Number(advance))) break
    xs.push(xs[i]! + (Number(advance) * emSize) / 100)
  }
  return xs
}

function renderGlyphs(ctx: Context, el: Element): SVGElement | null {
  const content = glyphText(el.getAttribute('UnicodeString') ?? '')
  const fill = brushOf(ctx, el, 'Fill')
  if (!content || !fill) return null
  const size = Number(el.getAttribute('FontRenderingEmSize')) || 0
  const x = Number(el.getAttribute('OriginX')) || 0
  const y = Number(el.getAttribute('OriginY')) || 0
  const fontPart = ctx.resources.resolve(ctx.part, el.getAttribute('FontUri') ?? '')
  const family = (fontPart && ctx.resources.font(fontPart)) || 'sans-serif'
  const simulation = el.getAttribute('StyleSimulations') ?? ''
  const rtl = Number(el.getAttribute('BidiLevel') ?? 0) % 2 === 1
  const chars = Array.from(content)
  const xs = rtl ? [x] : glyphPositions(x, size, el.getAttribute('Indices') ?? '', chars.length)
  const text = svg(ctx, 'text', {
    x: xs.join(' '),
    y,
    'font-family': family,
    'font-size': size,
    'font-weight': /Bold/.test(simulation) ? 'bold' : null,
    'font-style': /Italic/.test(simulation) ? 'italic' : null,
    direction: rtl ? 'rtl' : null,
    fill: paintOf(ctx, fill),
    'fill-opacity': fill.opacity < 1 ? fill.opacity : null,
    style: 'white-space:pre',
  })
  text.textContent = content
  return text
}

function renderElement(ctx: Context, el: Element, parent: SVGElement): void {
  let node: SVGElement | null = null
  const scope = scopeOf(ctx, el)
  if (scope) ctx.scopes.push(scope)
  try {
    switch (el.localName) {
      case 'Canvas': {
        const g = svg(ctx, 'g')
        renderChildren(ctx, el, g)
        node = g
        break
      }
      case 'Path':
        node = renderPath(ctx, el)
        break
      case 'Glyphs':
        node = renderGlyphs(ctx, el)
        break
    }
    if (node) parent.append(common(ctx, el, node))
  } finally {
    if (scope) ctx.scopes.pop()
  }
}

function renderChildren(ctx: Context, el: Element, parent: SVGElement): void {
  for (const child of Array.from(el.children))
    if (!child.localName.includes('.')) renderElement(ctx, child, parent)
}

/** the FixedPage markup of `part` as an SVG element of the page's size, scaled by the caller */
export function renderPage(
  doc: Document,
  markup: string,
  part: string,
  size: { width: number; height: number },
  resources: PageResources,
  idPrefix: string,
): SVGSVGElement {
  const page = new DOMParser().parseFromString(
    trustedHtml(markup),
    'application/xml',
  ).documentElement
  let n = 0
  const root = doc.createElementNS(SVG, 'svg')
  root.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`)
  root.setAttribute('width', String(size.width))
  root.setAttribute('height', String(size.height))
  const defs = doc.createElementNS(SVG, 'defs')
  root.append(defs)
  const ctx: Context = {
    doc,
    part,
    defs,
    resources,
    scopes: [],
    nextId: () => `${idPrefix}-${n++}`,
    visuals: 0,
  }
  if (page?.localName === 'FixedPage') {
    const scope = scopeOf(ctx, page)
    if (scope) ctx.scopes.push(scope)
    renderChildren(ctx, page, root)
  }
  return root
}

/** the font and picture parts a page names, to load before it is drawn */
export function pageReferences(markup: string): {
  fonts: string[]
  pictures: string[]
  dictionaries: string[]
} {
  const all = (attr: string) =>
    [...markup.matchAll(new RegExp(`\\s${attr}\\s*=\\s*"([^"]*)"`, 'g'))].map((m) => m[1]!)
  return {
    fonts: [...new Set(all('FontUri'))],
    pictures: [...new Set(all('ImageSource'))].filter((s) => !s.startsWith('{')),
    dictionaries: [...new Set(all('Source'))],
  }
}
