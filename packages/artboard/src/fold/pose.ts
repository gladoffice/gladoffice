// SPDX-License-Identifier: Apache-2.0
// How far each panel of a folded sheet has turned (docs/spec/leaflets.md, Folded preview).
import type { PageFold } from '../types-fold'

export interface PanelBox {
  x: number
  y: number
  width: number
  height: number
}

/** a shift, or a turn about the line `at` across x or y; the first step is the outermost */
export type FoldStep =
  { move: [number, number, number] } | { turns: 'x' | 'y'; at: number; deg: number }

const span = { x: 'width', y: 'height' } as const

/**
 * The sheet seen from its inside, `closed` from 0 (flat) to 1: the steps of each panel of
 * `foldLayout`'s inside. The second panel stays where it is, with the back cover or a later
 * panel behind it; the first one closes over it towards the reader and shows the cover. `gap` is
 * the space between two sheets of the closed stack, so that none is drawn through another.
 */
export function foldPose(
  fold: PageFold,
  panels: readonly PanelBox[],
  size: { width: number; height: number },
  closed: number,
  gap: number,
): FoldStep[][] {
  const along = fold.direction === 'horizontal' ? 'y' : 'x'
  const cross = fold.type === 'cross'
  const count = cross ? panels.length / 2 : panels.length
  const flaps = fold.type === 'roll' || fold.type === 'gate'
  const first = Math.min(1, closed * 2)
  const last = Math.max(0, closed * 2 - 1)

  /** `child` turned about the edge it shares with `parent`: a valley closes the inside */
  const hinge = (
    child: PanelBox,
    parent: PanelBox,
    line: 'x' | 'y',
    valley: boolean,
    share: number,
  ): FoldStep => {
    const before = child[line] < parent[line]
    const sign = (line === 'x') === before ? 1 : -1
    return {
      turns: line === 'x' ? 'y' : 'x',
      at: before ? parent[line] : child[line],
      deg: 180 * share * (valley ? sign : -sign),
    }
  }

  // sheets above the second panel in the closed stack: a roll's and a gate's flaps lie on it, an
  // accordion's panels follow behind it, and a map has two sheets in each, one way up then the other
  const above = (i: number) =>
    fold.type === 'gate'
      ? Number(i !== 1)
      : fold.type === 'roll'
        ? [2, 0, 1][i]!
        : cross
          ? 2 * (1 - i) + Number(i % 2 === 0)
          : 1 - i
  const share = (i: number) =>
    fold.type === 'roll' ? (i === 2 ? first : last) : cross ? last : closed

  const still = panels[cross ? count + 1 : 1]!
  const shift = (line: 'x' | 'y') =>
    closed * (size[span[line]] / 2 - still[line] - still[span[line]] / 2)

  return panels.map((panel, index) => {
    const upper = cross && index < count
    const i = index % count
    const row = panels.slice(index - i)
    const steps: FoldStep[] = [{ move: [shift('x'), shift('y'), above(i) * gap * share(i)] }]
    if (i === 0) steps.push(hinge(row[0]!, row[1]!, along, true, share(0)))
    else if (flaps && i === 2) steps.push(hinge(row[2]!, row[1]!, along, true, share(2)))
    else
      for (let n = 2; n <= i; n++)
        steps.push(hinge(row[n]!, row[n - 1]!, along, n % 2 === 1, share(n)))
    // a map closes its upper row over the lower one before its columns
    if (upper)
      steps.push(
        { move: [0, 0, gap * first] },
        hinge(panel, panels[index + count]!, along === 'x' ? 'y' : 'x', true, first),
      )
    return steps
  })
}

/** the steps as CSS, for an element whose transform origin is the sheet's corner */
export const foldTransform = (steps: readonly FoldStep[]): string =>
  steps
    .map((step) => {
      if ('move' in step) return `translate3d(${step.move.map((v) => `${v}px`).join(', ')})`
      const axis = step.turns === 'y' ? 'X' : 'Y'
      return `translate${axis}(${step.at}px) rotate${step.turns.toUpperCase()}(${step.deg}deg) translate${axis}(${-step.at}px)`
    })
    .join(' ')
