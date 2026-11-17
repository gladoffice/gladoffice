// SPDX-License-Identifier: Apache-2.0
// The conversion map's choosing (docs/spec/conversions.md, 10.8; knowledge-site.md, Conversion
// diagrams), shared by the Knowledge site's maps and the Batch convert page's map. Plain
// JavaScript with no imports: the Knowledge site's map script is this file with its `export`s
// dropped followed by its own part, and the app imports it as a module.
//
// The map is a `.cmap` element holding an `svg.cmap-arrows` (with a `#cmap-head` marker) and
// one `.cmap-node[data-ext]` per format inside a `.cmap-box`, the format's button inside it.
// Choosing a format marks it `is-src` (its button `aria-pressed`), its targets `is-to` and the
// map `data-sel`, and draws an arrow to each target in another box that is at least `minLength`
// away (edge to edge); on a narrow screen it draws none. With `route` (convert-map-route.js)
// it draws one routed arrow per box that holds a target instead. The host adds the rest (links,
// lists, the live line, Escape) through the callbacks.

/**
 * @param {{
 *   map: HTMLElement,
 *   targets: (ext: string) => string[],
 *   narrow: MediaQueryList,
 *   twoWay?: (from: string, to: string) => boolean,
 *   tint?: boolean,
 *   minLength?: number,
 *   route?: (
 *     map: HTMLElement,
 *     src: HTMLElement,
 *     goals: HTMLElement[],
 *     fallback: number,
 *   ) => { box: HTMLElement, d: string, length: number }[],
 *   pick?: (ext: string) => boolean,
 *   onChoose?: (ext: string, quiet: boolean) => void,
 *   onClear?: (quiet: boolean) => void,
 * }} o
 */
export function mountConvertMap(o) {
  const NS = 'http://www.w3.org/2000/svg'
  const map = o.map
  const svg = map.querySelector('.cmap-arrows')
  const node = (ext) => map.querySelector(`.cmap-node[data-ext="${ext}"]`)
  let chosen = null

  const draw = () => {
    svg.querySelectorAll('path.a').forEach((p) => p.remove())
    // one column: the arrows would run down the whole page; the host lists the targets instead
    if (!chosen || o.narrow.matches) return
    const box = map.getBoundingClientRect()
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`)
    const own = node(chosen).closest('.cmap-box')
    const src = node(chosen).getBoundingClientRect()
    const x1 = src.left + src.width / 2 - box.left
    const y1 = src.top + src.height / 2 - box.top
    if (o.tint !== false) svg.style.color = getComputedStyle(own.querySelector('h3')).color
    const arrow = (d, both) => {
      const p = document.createElementNS(NS, 'path')
      p.setAttribute('class', 'a')
      p.setAttribute('d', d)
      p.setAttribute('marker-end', 'url(#cmap-head)')
      if (both) p.setAttribute('marker-start', 'url(#cmap-head)')
      svg.append(p)
    }
    if (o.route) {
      // one arrow per box that holds a target, never to the chosen format's own box
      const goals = new Map()
      for (const to of o.targets(chosen)) {
        const t = node(to)
        const b = t?.closest('.cmap-box')
        if (!b || b === own || (t.checkVisibility && !t.checkVisibility())) continue
        goals.set(b, (goals.get(b) ?? false) || !!o.twoWay?.(chosen, to))
      }
      const min = o.minLength ?? 0
      for (const { box: b, d, length } of o.route(map, node(chosen), [...goals.keys()], min))
        // too short to read: the targets' highlight says it alone
        if (length > 0 && length >= min) arrow(d, goals.get(b))
      return
    }
    for (const to of o.targets(chosen)) {
      const t = node(to)
      // a neighbour in the same box has its ring; an arrow there would hide under the chips
      if (!t || t.closest('.cmap-box') === own) continue
      // a target in a folded part of the map (a closed <details>) is not drawn to
      if (t.checkVisibility && !t.checkVisibility()) continue
      const r = t.getBoundingClientRect()
      if (!r.width) continue
      const cx = r.left + r.width / 2 - box.left
      const cy = r.top + r.height / 2 - box.top
      const dx = cx - x1
      const dy = cy - y1
      const len = Math.hypot(dx, dy) || 1
      // stop at the target's edge
      const cut = Math.min(r.width, r.height) / 2 + 6
      const both = !!o.twoWay?.(chosen, to)
      const lead = Math.min(src.width, src.height) / 2 + (both ? 6 : 2)
      // too close for a readable arrow: the target's highlight says it alone
      if (len - lead - cut < (o.minLength ?? 0)) continue
      const x2 = cx - (dx / len) * cut
      const y2 = cy - (dy / len) * cut
      const x0 = x1 + (dx / len) * lead
      const y0 = y1 + (dy / len) * lead
      // short arrows run straight; long ones bend so arrows to one row do not overlap
      const bend = len < 160 ? 0 : Math.min(80, len / 6)
      const mx = (x0 + x2) / 2 - (dy / len) * bend
      const my = (y0 + y2) / 2 + (dx / len) * bend
      arrow(`M${x0},${y0} Q${mx},${my} ${x2},${y2}`, both)
    }
  }

  const clear = (quiet) => {
    if (!chosen) return
    node(chosen)?.querySelector('button')?.setAttribute('aria-pressed', 'false')
    map.querySelectorAll('.is-src, .is-to').forEach((n) => n.classList.remove('is-src', 'is-to'))
    map.removeAttribute('data-sel')
    chosen = null
    o.onClear?.(!!quiet)
    draw()
  }

  const choose = (ext, quiet) => {
    clear(true)
    chosen = ext
    const n = node(ext)
    n.classList.add('is-src')
    n.querySelector('button').setAttribute('aria-pressed', 'true')
    map.setAttribute('data-sel', ext)
    for (const to of o.targets(ext)) node(to)?.classList.add('is-to')
    o.onChoose?.(ext, !!quiet)
    draw()
  }

  const click = (e) => {
    const b = e.target.closest('button[data-ext]')
    if (!b || !map.contains(b)) return
    const ext = b.dataset.ext
    if (o.pick?.(ext)) return
    if (chosen === ext) clear(false)
    else choose(ext, false)
  }
  map.addEventListener('click', click)
  addEventListener('resize', draw)

  return {
    choose,
    clear,
    draw,
    get chosen() {
      return chosen
    },
    destroy() {
      map.removeEventListener('click', click)
      removeEventListener('resize', draw)
    },
  }
}
