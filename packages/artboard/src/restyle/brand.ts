// SPDX-License-Identifier: Apache-2.0
import { setPlainText } from '../text/runs'
import type { ArtboardDocument, CanvasElement, ImageElement, Page, TextElement } from '../types'
import { contrastRatio, firstColour, formatColor } from '../utils/color'
import { createImage } from '../utils/factory'
import { findContainer } from '../utils/pages'
import { hexToOklch, oklchToHex } from '../utils/ramp'
import { backdropOf, placedElements, type Placed } from '../utils/scheme'

/**
 * A brand kit (docs/spec/stylepick.md 8.1, A brand kit): a logo, the colours read from it and
 * two font families, as the DESIGN.md that `importDesignMd` applies; then the logo goes where
 * the design shows a logo or its brand's name.
 */
export interface BrandKit {
  /** the logo as a data URL */
  src: string
  name?: string
  headingFont?: string
  bodyFont?: string
}

export interface LogoPixels {
  w: number
  h: number
  data: Uint8ClampedArray | Uint8Array
}

/** what a logo's pixels say of it */
export interface Logo {
  /** width / height */
  aspect: number
  /** its colours with a hue, the largest first, at most three */
  colours: string[]
  /** every colour that covers a visible part of it, greys included, with its share */
  inks: { hex: string; share: number }[]
  /** it has clear pixels, so what it lies on shows through */
  clear: boolean
}

const SAMPLES = 40_000
/** OKLCH chroma under which a colour counts as a grey */
const GREY = 0.04
/** colours nearer than this in OKLab are one colour of the logo */
const SAME = 0.1
/** the share of the logo a colour needs: less is an edge's blend */
const SHARE = 0.03
/** a colour of the logo under this contrast is lost on what it lies on */
const VISIBLE = 1.6
/** a logo that loses more than this share of itself does not show */
const LOST = 1 / 3
/** a logo wider than this against its height has the name in it */
const WORDMARK = 1.5

type Box = Pick<CanvasElement, 'x' | 'y' | 'width' | 'height'>

export function readLogo({ w, h, data }: LogoPixels): Logo {
  const bins = new Map<number, [n: number, r: number, g: number, b: number]>()
  const step = Math.max(1, Math.floor((w * h) / SAMPLES))
  let total = 0
  let clear = 0
  for (let p = 0; p < w * h; p += step) {
    const i = p * 4
    if (data[i + 3]! < 128) {
      clear++
      continue
    }
    const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const bin = bins.get(key) ?? [0, 0, 0, 0]
    bins.set(key, [bin[0] + 1, bin[1] + r, bin[2] + g, bin[3] + b])
    total++
  }
  const found: { hex: string; lab: number[]; chroma: number; n: number }[] = []
  for (const [n, r, g, b] of [...bins.values()].sort((a, b) => b[0] - a[0])) {
    const hex = formatColor({ r: r / n, g: g / n, b: b / n, a: 1 })
    const [l, chroma, hue] = hexToOklch(hex)
    const turn = (hue * Math.PI) / 180
    const lab = [l, chroma * Math.cos(turn), chroma * Math.sin(turn)]
    const same = found.find((f) => Math.hypot(...f.lab.map((v, k) => v - lab[k]!)) < SAME)
    if (same) same.n += n
    else found.push({ hex, lab, chroma, n })
  }
  const seen = found.filter((f) => f.n >= total * SHARE).sort((a, b) => b.n - a.n)
  return {
    aspect: w / h,
    colours: seen
      .filter((f) => f.chroma >= GREY)
      .slice(0, 3)
      .map((f) => f.hex),
    inks: seen.map((f) => ({ hex: f.hex, share: f.n / total })),
    clear: clear > total * 0.01,
  }
}

/** the kit as a DESIGN.md: the brand's colours as they are, on white, text in a dark of the first */
export function brandMarkdown(kit: Omit<BrandKit, 'src'>, logo: Logo): string {
  const [primary = '#1a1a1a', secondary, accent] = logo.colours
  const [, chroma, hue] = hexToOklch(primary)
  const family = (s?: string) => s && `"${s}"`
  const tokens = {
    'color-bg': '#ffffff',
    'color-text': oklchToHex([0.22, Math.min(chroma, 0.03), hue]),
    'color-primary': primary,
    'color-secondary': secondary,
    'color-accent': accent,
    'font-heading': family(kit.headingFont),
    'font-body': family(kit.bodyFont),
  }
  const lines = Object.entries(tokens).flatMap(([k, v]) => (v ? [`  --${k}: ${v};`] : []))
  const title = kit.name ? [`# ${kit.name.replace(/\s+/g, ' ')}`, ''] : []
  return [...title, '```css', ':root {', ...lines, '}', '```'].join('\n')
}

/** what `placeBrand` did, for the result line and the agent */
export interface BrandPlaced {
  /** logos put in */
  logos: number
  /** brand names written */
  names: number
  /** places left as they were: the logo would not show on their ground */
  unreadable: number
}

const isBrand = (el: CanvasElement): el is TextElement => el.type === 'text' && el.role === 'brand'

/** the text most brand elements show: the brand's name, not a running title beside it */
function brandName(pages: Page[]): string | undefined {
  const n = new Map<string, number>()
  for (const page of pages)
    for (const { el } of placedElements(page.elements))
      if (isBrand(el) && el.text.trim()) n.set(el.text.trim(), (n.get(el.text.trim()) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0]
}

/** whether enough of the logo shows on `ground`; a picture's colours ('') are not known here */
const shows = (logo: Logo, ground: string) =>
  !ground ||
  !logo.clear ||
  logo.inks.reduce((s, i) => s + (contrastRatio(i.hex, ground) < VISIBLE ? i.share : 0), 0) <= LOST

const area = ({ el }: Placed) => el.width * el.height
const overlap = (a: Placed, b: Placed) =>
  a.x < b.x + b.el.width &&
  b.x < a.x + a.el.width &&
  a.y < b.y + b.el.height &&
  b.y < a.y + a.el.height

/** the logo in the box of `el`: whole, at a text's own side, at least as tall as its line */
function logoFor(el: CanvasElement, box: Box, kit: BrandKit, aspect: number): ImageElement {
  const text = el.type === 'text' ? el : undefined
  const height = Math.min(
    text ? Math.max(box.height, text.fontSize * 1.6) : box.height,
    box.width / aspect,
  )
  const width = height * aspect
  const side =
    box !== el ? 0 : !text || text.align === 'center' ? 0.5 : text.align === 'right' ? 1 : 0
  // a width that fills or hugs would crop it
  const { width: _w, height: _h, grow: _g, ...layout } = el.layout ?? {}
  const { id, rotation, opacity, link, responsive, locked, hidden, master, time } = el
  const kept = { link, layout: el.layout && layout, responsive, locked, hidden, master, time }
  return createImage({
    ...(Object.fromEntries(
      Object.entries(kept).filter(([, v]) => v !== undefined),
    ) as Partial<ImageElement>),
    id,
    rotation,
    opacity,
    role: 'logo',
    src: kit.src,
    alt: kit.name ?? 'Logo',
    naturalAspect: aspect,
    x: box.x + (box.width - width) * side,
    y: box.y + (box.height - height) / 2,
    width,
    height,
  })
}

/**
 * The box of a mark and the brand's name beside it, the place of a logo that writes the name
 * itself; a square logo takes the mark's own box, and the name stays.
 */
function lockup(el: CanvasElement, name: CanvasElement | undefined): Box {
  if (!name) return el
  const [x, y] = [Math.min(el.x, name.x), Math.min(el.y, name.y)]
  return {
    x,
    y,
    width: Math.max(el.x + el.width, name.x + name.width) - x,
    height: Math.max(el.y + el.height, name.y + name.height) - y,
  }
}

/**
 * The kit's logo in every logo of the document; on a page without one, in place of the brand's
 * name. A name beside a logo, or where the logo would not show, becomes the kit's. Changes `doc`.
 */
export function placeBrand(doc: ArtboardDocument, kit: BrandKit, logo: Logo): BrandPlaced {
  const pages = [...doc.pages, ...(doc.masters ?? []).map((m) => m.page)]
  const was = brandName(pages)
  // the panel names the options after what they came from
  const items: ('colour' | 'fonts')[] =
    kit.headingFont || kit.bodyFont ? ['colour', 'fonts'] : ['colour']
  for (const item of items) {
    const own = doc.design?.imported?.[item]
    if (own) own.id = doc.design!.items[item] = own.id.replace(/^designmd:/, 'brand:')
  }
  const done: BrandPlaced = { logos: 0, names: 0, unreadable: 0 }
  const rename = (el: TextElement) => {
    if (!kit.name) return
    setPlainText(el, kit.name)
    done.names++
  }
  for (const page of pages) {
    const all = placedElements(page.elements)
    const marks = all.filter(({ el }) => el.role === 'logo').sort((a, b) => area(b) - area(a))
    // a mark drawn of several pieces has the role on each: the largest stands for it
    const own = marks.filter((m, i) => !marks.slice(0, i).some((o) => overlap(m, o)))
    const names = all.filter(({ el }) => isBrand(el) && el.text.trim() === was)
    const ground = (el: CanvasElement) => {
      const under = backdropOf(
        all,
        all.findIndex((p) => p.el === el),
      )
      if (!under) return page.backgroundImage ? '' : firstColour(page.background)
      return under.type === 'shape' && !under.fillImage ? firstColour(under.fill) : ''
    }
    const remove = (el: CanvasElement) => {
      const at = findContainer(page, el.id)
      if (at) at.list.splice(at.index, 1)
    }
    for (const place of own.length ? own : names) {
      const { el } = place
      if (!shows(logo, ground(el))) {
        if (isBrand(el)) rename(el)
        done.unreadable++
        continue
      }
      const { list } = findContainer(page, el.id)!
      const name =
        own.length && logo.aspect > WORDMARK
          ? names.find(
              (n) =>
                list.includes(n.el) && n.el.y < el.y + el.height && el.y < n.el.y + n.el.height,
            )
          : undefined
      if (name) {
        remove(name.el)
        names.splice(names.indexOf(name), 1)
      }
      for (const part of marks) if (!own.includes(part) && overlap(part, place)) remove(part.el)
      const made = logoFor(el, lockup(el, name?.el), kit, logo.aspect)
      if (!made.link && name?.el.link) made.link = name.el.link
      list[list.indexOf(el)] = made
      done.logos++
    }
    if (own.length) for (const { el } of names) rename(el as TextElement)
  }
  return done
}
