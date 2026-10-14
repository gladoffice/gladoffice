// SPDX-License-Identifier: Apache-2.0
// The theme switch spreads from the toggle in a growing circle, a View Transition
// (docs/spec/shell.md, Theme toggle). Ported from fontpixel.com (same author).

/** Radius that takes a circle centred at (x, y) past the farthest corner of a w×h box. */
export function revealRadius(x: number, y: number, width: number, height: number): number {
  return Math.ceil(Math.hypot(Math.max(x, width - x), Math.max(y, height - y)))
}

/** A circle() radius as a percentage of a w×h reference box, which CSS resolves
 *  against the box's diagonal divided by √2. */
export function revealPercent(radius: number, width: number, height: number): number {
  return (radius / (Math.hypot(width, height) / Math.SQRT2)) * 100
}

/** The translation of a computed `transform` (`matrix(...)` or `matrix3d(...)`), or null. */
export function transformOffset(transform: string): [number, number] | null {
  const m = /^matrix(3d)?\(([^)]*)\)$/.exec(transform.trim())
  if (!m) return null
  const v = m[2]!.split(',').map(Number)
  if (v.some((n) => !Number.isFinite(n))) return null
  if (m[1] ? v.length !== 16 : v.length !== 6) return null
  return m[1] ? [v[12]!, v[13]!] : [v[4]!, v[5]!]
}

/** Until each editor frame shows `theme` (they take it by message), at most 400 ms. */
async function framesShow(theme: string): Promise<void> {
  const deadline = performance.now() + 400
  const behind = () =>
    [...document.querySelectorAll('iframe')].some((frame) => {
      try {
        const root = frame.contentDocument?.documentElement
        return !!root && root.dataset.theme !== theme
      } catch {
        return false // another origin: nothing to wait for
      }
    })
  while (behind() && performance.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 16))
}

/**
 * Run `apply` (which switches the shell to `theme`) inside a View Transition whose new
 * picture grows from `origin`, or from the window's centre. The new picture is taken
 * once the editor frames have the theme too.
 */
export function revealTheme(
  theme: 'light' | 'dark',
  apply: () => Promise<void>,
  origin?: Element | null,
): void {
  const root = document.documentElement
  if (
    typeof document.startViewTransition !== 'function' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    void apply()
    return
  }
  // The circle is a clip-path on ::view-transition-new(root). That box is not always the
  // viewport (on phones it also covers the area under the browser's toolbars), so a 1px
  // marker named `theme-origin` sits on the origin and its group's transform says where
  // that is within the box. Percentages, not px: Chrome paints px lengths in that
  // clip-path at the wrong scale on a 2x display.
  const r = origin?.getBoundingClientRect()
  const x = r ? r.left + r.width / 2 : innerWidth / 2
  const y = r ? r.top + r.height / 2 : innerHeight / 2
  const marker = document.createElement('div')
  marker.className = 'theme-reveal-origin'
  marker.style.left = `${x}px`
  marker.style.top = `${y}px`
  document.body.append(marker)
  root.classList.add('theme-reveal')
  const transition = document.startViewTransition(async () => {
    await apply()
    await framesShow(theme)
  })
  transition.ready
    .then(() => {
      const box = getComputedStyle(root, '::view-transition')
      const w = parseFloat(box.width) || innerWidth
      const h = parseFloat(box.height) || innerHeight
      const [cx, cy] = transformOffset(
        getComputedStyle(root, '::view-transition-group(theme-origin)').transform,
      ) ?? [x, y]
      const at = `at ${(cx / w) * 100}% ${(cy / h) * 100}%`
      const radius = revealPercent(revealRadius(cx, cy, w, h), w, h)
      root.animate(
        { clipPath: [`circle(0% ${at})`, `circle(${radius}% ${at})`] },
        {
          duration: 520,
          easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      )
    })
    .catch(() => {
      /* a skipped transition: the theme is applied regardless */
    })
  void transition.finished.finally(() => {
    marker.remove()
    root.classList.remove('theme-reveal')
  })
}
