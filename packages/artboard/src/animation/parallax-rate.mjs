// SPDX-License-Identifier: Apache-2.0
// How far a scroll parallax moves (docs/spec/motion.md, 6.3). Shared by the effect, the
// choreographer, the template validator and its clean-up tool; no imports.

/** the least visible parallax: px moved per px of scroll (12 px per 100 px) */
export const PARALLAX_MIN_RATE = 0.12
/** the effect's default strength: a ground picture (depth −1) moves at 0.3 of the scroll */
export const PARALLAX_STRENGTH = 0.3
/** a far picture pans inside its frame scaled by at most this much (30 % of its height of travel) */
const MAX_SCALE = 1.3
/** the nominal viewport's height over the page's width (900 px at 1440) */
const VIEWPORT = 0.625

/**
 * The move over the band's passage through the viewport: `travel` page px in all and
 * `rate`, px per px of scroll. The element moves at |depth| × strength of the scroll,
 * within limits: a far picture (`inFrame`) by at most 30 % of its frame's height, anything
 * else no further than its band's edges (`up`, `down`: its room above and below in it).
 * @param {{ depth: number | null | undefined, strength: number, height: number,
 *   band: { height: number, up: number, down: number }, pageWidth: number, inFrame: boolean }} o
 * @returns {{ travel: number, rate: number }}
 */
export function parallaxMove(o) {
  const passage = Math.max(1, o.band.height + VIEWPORT * o.pageWidth)
  const speed = Math.abs(o.depth || 0) * Math.max(0, Number(o.strength) || 0)
  const cap = o.inFrame
    ? (MAX_SCALE - 1) * Math.max(0, o.height)
    : 2 * Math.max(0, Math.min(o.band.up, o.band.down))
  const travel = Math.min(speed * passage, cap)
  return { travel, rate: Math.round((travel / passage) * 1e4) / 1e4 }
}

/**
 * A picture's depth when it has none of its own (docs/spec/motion.md, 5.2): a ground or
 * full-bleed picture −1, a large one −0.5, else the page plane.
 * @param {{ x: number, y: number, width: number, height: number, deco?: string }} el
 * @param {{ width: number, height: number }} page
 */
export function pictureDepth(el, page) {
  if (el.deco === 'ground') return -1
  const fullWidth = el.x <= 1 && el.x + el.width >= page.width - 1
  const fullHeight = el.y <= 1 && el.y + el.height >= page.height - 1
  if (fullWidth || fullHeight) return -1
  if (el.width * el.height >= 0.15 * page.width * page.height) return -0.5
  return 0
}

/**
 * Every scroll parallax of a page as the timeline plays it: its element, its animation and
 * its rate (parallaxMove), with the element's depth (its own, else inferred as depthOf
 * does; `depths` overrides it) and its band (the smallest section holding its centre, else
 * itself with the page's room around it). `probe`: elements given a default parallax as well.
 * @param {{ elements: any[] }} page
 * @param {{ width: number, height: number }} size
 * @param {{ depths?: Map<string, number>, probe?: Set<string> }} [o]
 * @returns {{ el: any, a: any, rate: number }[]}
 */
export function parallaxRates(page, size, { depths, probe } = {}) {
  const sections = page.elements.filter((s) => s.role === 'section' && !s.hidden)
  /** @type {{ el: any, a: any, rate: number }[]} */
  const out = []
  /** @param {any[]} els @param {number} dx @param {number} dy */
  const walk = (els, dx, dy) => {
    for (const el of els) {
      if (el.hidden) continue
      const x = el.x + dx
      const y = el.y + dy
      const all = [
        ...(el.animation ? [el.animation] : []),
        ...(el.animations ?? []),
        ...(probe?.has(el.id) ? [{ effect: 'scroll-parallax' }] : []),
      ]
      for (const a of all) {
        if (a?.effect !== 'scroll-parallax') continue
        const mid = y + el.height / 2
        const band = sections
          .filter((s) => s.y <= mid && s.y + s.height >= mid)
          .sort((p, q) => p.height - q.height)[0]
        const depth = depths?.get(el.id) ?? depthOf(el, { ...el, x, y }, size)
        const strength = a.params?.strength ?? PARALLAX_STRENGTH
        const { rate } = parallaxMove({
          depth,
          strength,
          height: el.height,
          band: band
            ? { height: band.height, up: y - band.y, down: band.y + band.height - y - el.height }
            : { height: el.height, up: y, down: size.height - y - el.height },
          pageWidth: size.width,
          inFrame: el.type === 'image' && depth !== null && depth < 0,
        })
        out.push({ el, a, rate })
      }
      if (el.type === 'group' && Array.isArray(el.children)) walk(el.children, x, y)
    }
  }
  walk(page.elements, 0, 0)
  return out
}

/** depth.ts depthOf's magnitude for an element at its page box (the sign of ornaments aside) */
function depthOf(/** @type {any} */ el, /** @type {any} */ box, /** @type {any} */ size) {
  if (el.depth !== undefined) return el.depth
  if (el.master || el.deco === 'texture' || el.role === 'footer' || el.role === 'page-number')
    return null
  if (el.deco === 'ornament') return el.ornamentKind === 'edge' ? -0.2 : 0.2
  return el.type === 'image' ? pictureDepth(box, size) : 0
}
