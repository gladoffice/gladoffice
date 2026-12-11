// SPDX-License-Identifier: Apache-2.0
// A text kept for its picture where that picture leaves it (editors/design-styles.md, Light and
// dark in the web export; QA scan 4, E10; Alpha trial, 2026-12-11).
import type { ColorScheme, Page, TextElement } from '../../types'
import { contrastRatio, parseColor } from '../../utils/color'
import { backdropOf, firstColour, isPicture, shownSet, type Placed } from '../../utils/scheme'
import { allRuns, isPlainColor } from '../../text/runs'
import { effectiveElement, overrideAt, type Width } from '../../layout/breakpoints'
import type { OtherColour } from './scheme'

const BPS: Width[] = ['desktop', 'tablet', 'phone']

/**
 * A text that keeps its colour for the picture it lies on (the scheme export) is on what lies
 * behind that picture where the picture is hidden or placed in flow. Per breakpoint, whether
 * the picture has left it, and the colour it takes there: the first that reads at 3:1 on what
 * lies behind in both schemes of its own colour as a role colour (`schemeCss` writes it as its
 * variable), its own colour as it is (null: no rule, as on a band that keeps its colour; the
 * trial's hero title read cream on cream as `--gc-ground`), and the scheme's text colour.
 */
export function pictureLeaves(
  placed: Placed[],
  el: TextElement,
  page: Page,
  { colours, other }: { colours: ColorScheme; other: OtherColour },
): { leaves: boolean[]; color: string | null } | null {
  const at = placed.findIndex((q) => q.el === el)
  const b = at >= 0 ? backdropOf(placed, at) : null
  if (!b || !isPicture(b) || !b.layout?.absolute || !isPlainColor(el.color)) return null
  if (allRuns(el).some((r) => r.color !== undefined && r.color !== el.color)) return null
  const leaves = BPS.map(
    (bp, i) =>
      !!i &&
      ((overrideAt(b.responsive, bp).hidden ?? !!b.hidden) ||
        !effectiveElement(b, bp).layout?.absolute),
  )
  if (!leaves.some(Boolean)) return null
  const under = backdropOf(
    placed,
    placed.findIndex((q) => q.el === b),
  )
  const fill = under?.type === 'shape' && parseColor(firstColour(under.fill)) ? under : null
  const ground = fill ? firstColour(fill.fill) : page.background
  if (typeof ground !== 'string' || !parseColor(ground)) return { leaves, color: el.color }
  const back = other(fill?.id ?? null, false, ground)
  const reads = (here: string, there: string) =>
    contrastRatio(here, ground) >= 3 && contrastRatio(there, back) >= 3
  const color = reads(el.color, other('', true, el.color))
    ? el.color
    : reads(el.color, el.color)
      ? null
      : colours[shownSet(colours)].text
  return { leaves, color }
}
