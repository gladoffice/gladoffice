// SPDX-License-Identifier: Apache-2.0
/**
 * The rulers' ticks and the guides' readout (docs/spec/editors.md, Slides rail and views):
 * inches from the page centre, as PowerPoint, at the document's px to the inch
 * (`pxPerInch`: a deck's 144, every other kind's the CSS inch, 96).
 */

/** a tick every eighth of an inch along `length` page px; an inch label every inch */
export function rulerTicks(length: number, perInch: number) {
  const half = length / 2 / perInch
  const out: { at: number; label: string | null; major: boolean }[] = []
  for (let i = -Math.floor(half * 8); i <= Math.floor(half * 8); i++) {
    const inch = i / 8
    out.push({
      at: length / 2 + inch * perInch,
      label: i % 8 === 0 ? String(Math.abs(inch)) : null,
      major: i % 4 === 0,
    })
  }
  return out
}

/** a guide's distance from the page centre along `length`, in inches to 0.01 */
export const guideInches = (pos: number, length: number, perInch: number) =>
  (Math.abs(pos - length / 2) / perInch).toFixed(2)
