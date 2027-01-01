// SPDX-License-Identifier: Apache-2.0
// Photo-first pages (docs/spec/photo-film.md, The pages): each photo as large as it can be
// without losing what it shows, on colours taken from the photos.
import { coverCrop } from '../keep/fill'
import type { CanvasElement, ImageElement } from '../types'
import { createImage, createShape } from '../utils/factory'
import { hexToOklch, oklchToHex } from '../utils/ramp'
import { label, titleFit } from '../video/data-film-kit'
import { sight, type PhotoRead } from './read'

export interface Photo {
  src: string
  alt?: string
  read: PhotoRead
}

interface Size {
  width: number
  height: number
}
type Box = Size & { x: number; y: number }

export interface PhotoPage {
  elements: CanvasElement[]
  photos: ImageElement[]
  /** where in its frame the page's first photo has most to see, % */
  focus: { x: number; y: number }
  /** one photo fills the page */
  full: boolean
}

/** the least of a photo its frame may show */
const KEEP = 0.7
/**
 * Down a photo, where the middle of what is shown rests: heads are high, and a busy floor under a
 * person must not win over a plain face.
 */
const HEAD = [0.38, 1] as const

const kept = (photo: Photo, { width, height }: Size) => {
  const ratio = (photo.read.aspect * height) / width
  return Math.min(ratio, 1 / ratio)
}

function picture(photo: Photo, box: Box): { el: ImageElement; focus: { x: number; y: number } } {
  const { aspect, columns, rows } = photo.read
  const wide = aspect > box.width / box.height
  const share = kept(photo, box)
  const [across, down] = wide ? [share, 1] : [1, share]
  const crop = coverCrop(box, aspect, {
    x: sight(columns, across),
    y: sight(rows, down, ...HEAD),
  })
  // the spot in the photo, then in the part of it the frame shows
  const spot = (at: number, part: number, pan: number) =>
    Math.round(100 * Math.min(0.8, Math.max(0.2, (at - pan * (1 - part)) / part)))
  return {
    el: createImage({
      ...box,
      src: photo.src,
      naturalAspect: aspect,
      ...crop,
      name: 'Photo',
      ...(photo.alt === undefined ? {} : { alt: photo.alt }),
    }),
    focus: {
      x: spot(sight(columns, 0.3), across, crop.cropX),
      y: spot(sight(rows, 0.3, ...HEAD), down, crop.cropY),
    },
  }
}

/** a dark and a light tone of the hue that weighs most in the photos, the ground first */
export function photoColours(photos: readonly Photo[]): { ground: string; ink: string } {
  const inks = photos.flatMap(({ read }) =>
    read.inks.map(({ hex, share }) => {
      const [l, c, h] = hexToOklch(hex)
      return { l, c, h, share }
    }),
  )
  const total = inks.reduce((s, i) => s + i.share, 0) || 1
  const light = inks.reduce((s, i) => s + i.l * i.share, 0) / total > 0.72
  const near = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180) < 30
  const weight = (h: number) => inks.reduce((s, i) => s + (near(i.h, h) ? i.c * i.share : 0), 0)
  let main = { c: 0, h: 0, weight: 0 }
  for (const { c, h } of inks) {
    const w = weight(h)
    if (w > main.weight) main = { c, h, weight: w }
  }
  const dark = oklchToHex([0.2, Math.min(main.c, 0.045), main.h])
  const pale = oklchToHex([0.95, Math.min(main.c, 0.025), main.h])
  return light ? { ground: pale, ink: dark } : { ground: dark, ink: pale }
}

/** how many photos from `i` on share a page: neighbours whose shape is not the page's */
function together(photos: readonly Photo[], i: number, page: Size): number {
  const across = photos[i]!.read.aspect < page.width / page.height
  let run = 0
  for (const p of photos.slice(i)) {
    if (kept(p, page) >= KEEP || p.read.aspect < page.width / page.height !== across) break
    run++
  }
  const fits = [2, 3]
    .filter((n) => n <= run)
    .map((n) => ({
      n,
      // no photo left alone that could have had a neighbour
      alone: run - n === 1 ? 1 : 0,
      least: Math.min(...photos.slice(i, i + n).map((p) => kept(p, part(page, across, n)))),
    }))
    .filter(({ least }) => least >= KEEP)
    .sort((a, b) => a.alone - b.alone || b.least - a.least)
  return fits[0]?.n ?? 1
}

const gapOf = (page: Size) => Math.round(Math.min(page.width, page.height) * 0.012)

/** one of `n` even parts of the page, beside or under one another */
const part = (page: Size, across: boolean, n: number): Size => {
  const gaps = gapOf(page) * (n - 1)
  return across
    ? { width: (page.width - gaps) / n, height: page.height }
    : { width: page.width, height: (page.height - gaps) / n }
}

const whole = ({ x, y, width, height }: Box): Box => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.round(x + width) - Math.round(x),
  height: Math.round(y + height) - Math.round(y),
})

/** the title in `room`, from the top or on its foot */
function heading(text: string, room: Box, page: Size, color: string, foot: boolean) {
  const short = Math.min(page.width, page.height)
  const sizes = [0.13, 0.105, 0.085, 0.068, 0.055].map((k) => Math.round(k * short))
  const t = titleFit(text.replace(/\s+/g, ' '), sizes, room.width, foot ? 3 : 5)
  const tall = t.size * 1.2 * t.lines
  const y = foot ? room.y + room.height - tall : room.y + (room.height - tall) / 2
  return label(
    t.text,
    { x: room.x, y: Math.round(y), width: room.width, size: t.size, lines: t.lines },
    { fontWeight: 700, color, role: 'title', name: 'Title' },
  )
}

/** the first photo with the title: over its foot when it fills the page, else beside or under it */
function titled(photo: Photo, title: string, page: Size, ink: string): PhotoPage {
  const { width, height } = page
  const margin = Math.round(Math.min(width, height) * 0.08)
  if (kept(photo, page) >= KEEP) {
    const { el, focus } = picture(photo, { x: 0, y: 0, width, height })
    const top = Math.round(height * 0.4)
    const foot = createShape({
      x: 0,
      y: top,
      width,
      height: height - top,
      fill: {
        type: 'linear',
        angle: 180,
        stops: [
          { color: 'rgba(0,0,0,0)', offset: 0 },
          { color: 'rgba(0,0,0,0.75)', offset: 1 },
        ],
      },
      name: 'Shade',
    })
    // a phone's own controls lie over the foot of a portrait film
    const under = height > width ? height * 0.12 : margin
    const room = { x: margin, y: top, width: width - 2 * margin, height: height - top - under }
    const words = heading(title, room, page, '#ffffff', true)
    return { elements: [el, foot, words], photos: [el], focus, full: true }
  }
  const beside = photo.read.aspect < width / height
  const box = beside
    ? { width: Math.min(height * photo.read.aspect, width * 0.6), height }
    : { width, height: Math.min(width / photo.read.aspect, height * 0.62) }
  const at = whole({ x: beside ? width - box.width : 0, y: 0, ...box })
  const { el, focus } = picture(photo, at)
  const room = beside
    ? { x: margin, y: margin, width: at.x - 2 * margin, height: height - 2 * margin }
    : {
        x: margin,
        y: at.height + margin / 2,
        width: width - 2 * margin,
        height: height - at.height - margin * 1.5,
      }
  return {
    elements: [el, heading(title, room, page, ink, false)],
    photos: [el],
    focus,
    full: false,
  }
}

/** the photos as pages, in their order */
export function photoPages(
  photos: readonly Photo[],
  page: Size,
  ink: string,
  title?: string,
): PhotoPage[] {
  const out: PhotoPage[] = []
  let i = 0
  if (title && photos[0]) out.push(titled(photos[i++]!, title, page, ink))
  while (i < photos.length) {
    const photo = photos[i]!
    const { aspect } = photo.read
    if (kept(photo, page) >= KEEP) {
      const { el, focus } = picture(photo, { x: 0, y: 0, ...page })
      out.push({ elements: [el], photos: [el], focus, full: true })
      i++
      continue
    }
    const across = aspect < page.width / page.height
    const n = together(photos, i, page)
    // alone: its own shape, in the middle
    const size =
      n > 1
        ? part(page, across, n)
        : across
          ? { width: page.height * aspect, height: page.height }
          : { width: page.width, height: page.width / aspect }
    const made = photos.slice(i, i + n).map((p, k) => {
      const [x, y] = [k * (size.width + gapOf(page)), k * (size.height + gapOf(page))]
      const at =
        n > 1
          ? { x: across ? x : 0, y: across ? 0 : y }
          : { x: (page.width - size.width) / 2, y: (page.height - size.height) / 2 }
      return picture(p, whole({ ...at, ...size }))
    })
    const els = made.map(({ el }) => el)
    out.push({ elements: [...els], photos: els, focus: made[0]!.focus, full: false })
    i += n
  }
  return out
}
