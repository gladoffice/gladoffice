// SPDX-License-Identifier: Apache-2.0
// The brush cursor (docs/spec/image-editor.md, Tools › Brush cursor): the pointer itself is
// the brush outline, a CSS cursor drawn from an SVG circle, so it moves with the system
// pointer and never lags. Browsers ignore a cursor image over 128 × 128 px: a larger circle
// is an outline element moved in the pointer event itself (`moveRing`).

/** the largest cursor image browsers take, in CSS px */
export const CURSOR_LIMIT = 128
/** under this diameter (screen px) the cursor is a crosshair with the circle round its middle */
const TINY = 8

/** an SVG as a CSS cursor with its hotspot at (h, h), the crosshair where images are not taken */
const cursorOf = (svg: string, h: number) => `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${h} ${h}, crosshair`

/** a thin dark circle inside a thin light one, so it shows on any colour */
const ring = (c: number, r: number) =>
  `<circle cx="${c}" cy="${c}" r="${r + 0.5}" fill="none" stroke="#fff" stroke-opacity=".9"/>` +
  `<circle cx="${c}" cy="${c}" r="${Math.max(0.5, r - 0.5)}" fill="none" stroke="#000" stroke-opacity=".85"/>`

/**
 * The CSS cursor of a brush `diameter` screen px wide (the brush's size times the zoom), or
 * null when the circle with its rings is larger than browsers take a cursor image.
 */
export function brushCursor(diameter: number): string | null {
  const r = Math.max(0.5, diameter / 2)
  if (diameter < TINY) {
    // a small crosshair, the brush's circle round its middle
    const s = 21
    const c = 10.5
    const arm = (d: string) => `<path d="${d}" stroke="#fff" stroke-width="3"/><path d="${d}" stroke="#000"/>`
    const cross = ['M10.5 1v6', 'M10.5 14v6', 'M1 10.5h6', 'M14 10.5h6'].map(arm).join('')
    return cursorOf(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}">${cross}${ring(c, r)}</svg>`, 10)
  }
  const size = Math.ceil(diameter) + 4
  if (size > CURSOR_LIMIT) return null
  return cursorOf(ringSvg(size), Math.floor(size / 2))
}

/** the double ring centred in a square SVG `size` px wide, of a circle 4 px narrower */
const ringSvg = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${ring(size / 2, (size - 4) / 2)}</svg>`

/** the outline element's picture: the cursor's double ring for a brush `diameter` screen px wide, 4 px larger */
export const ringImage = (diameter: number) => `url("data:image/svg+xml,${encodeURIComponent(ringSvg(Math.ceil(diameter) + 4))}")`

/** places the outline element of a large brush (`diameter` screen px) centred on the viewport point (x, y): a transform, no layout */
export function moveRing(el: HTMLElement, x: number, y: number, diameter: number): void {
  const half = (Math.ceil(diameter) + 4) / 2
  el.style.transform = `translate(${x - half}px, ${y - half}px)`
  el.style.visibility = 'visible'
}

/**
 * The canvas's attachment that keeps a large brush's outline element on the pointer: moved
 * in `pointerrawupdate` where the browser has it (the soonest event), else `pointermove`,
 * with no redraw of the canvas and no framework update.
 */
export function followRing(ed: { ringEl?: HTMLElement | undefined; brushRing: number | null }) {
  return (canvas: HTMLCanvasElement) => {
    const type = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'
    const follow = (e: Event) => {
      const { ringEl, brushRing } = ed
      if (!ringEl || brushRing === null) return
      const r = canvas.getBoundingClientRect()
      const p = e as PointerEvent
      moveRing(ringEl, p.clientX - r.left, p.clientY - r.top, brushRing)
    }
    canvas.addEventListener(type, follow)
    return () => canvas.removeEventListener(type, follow)
  }
}
