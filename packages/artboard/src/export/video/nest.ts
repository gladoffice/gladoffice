// SPDX-License-Identifier: Apache-2.0
// Which groups of a frame are drawn as one picture before their own look is put on them
// (docs/spec/editors/design-animation.md, Groups as one picture). CSS gives an element its
// filters, then its clip, its masks, its opacity and its blend, and gives them to the
// finished picture of all that is in it. Where the order does not show, each picture takes
// the looks of all its groups at once, which costs no canvas.
import type { BlendMode } from '../../animation/clip-shape'
import type { DrawOp, FilterFn, SoftMask } from './scene'

/** what is put on a finished picture, in this order: filters, clips, masks, opacity, blend */
export interface Look {
  /** innermost first, their lengths in page px */
  filters?: FilterFn[]
  clips: DrawOp['clips']
  masks?: SoftMask[]
  alpha: number
  blend?: BlendMode
}

/** a target's look on everything in it */
export interface GroupLook extends Look {
  key: string
}

/** left, top, right, bottom */
export type Bounds = [number, number, number, number]

/** a layer before its looks are put together: its targets', outermost first */
export interface Nested {
  op: DrawOp
  looks: (GroupLook & { filters: FilterFn[]; masks: SoftMask[] })[]
  /** its picture is cut at its box as it is drawn (a framed clip) */
  cut: boolean
  /** where its picture lies, page px, `pad` wider; null: anywhere */
  box(pad: number): Bounds | null
}

/** how far past a picture `filters` draw, page px: a blur spreads three times its radius */
export const filterReach = (filters: readonly FilterFn[] = []): number =>
  filters.reduce((sum, f) => {
    if (f[0] === 'blur') return sum + 3 * f[1]
    if (f[0] !== 'drop-shadow') return sum
    return sum + Math.max(Math.abs(f[1]), Math.abs(f[2])) + 3 * f[3]
  }, 0)

const meet = (a: Bounds | null, b: Bounds | null) =>
  !a || !b || (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3])

/** Puts each layer's looks on its op, and on `op.groups` those of the groups drawn as one. */
export function nestLooks(layers: Nested[]): void {
  /** the boxes of the pictures in each see-through, masked or filtered target, until two meet */
  const boxes = new Map<string, (Bounds | null)[]>()
  const [many, over, mixing] = [new Set<string>(), new Set<string>(), new Set<string>()]
  /** targets with pieces, which lie beside their own element and in the groups around it */
  const beside = new Set<string>()
  const seen = new Set<string>()
  for (const { op, looks, box } of layers)
    looks.forEach(({ key, alpha, masks, filters }, i) => {
      const inner = looks.slice(i + 1)
      if (op.pieces && !inner.length) beside.add(key)
      if (seen.has(key) || op.pieces) many.add(key)
      seen.add(key)
      if (inner.some((l) => l.blend)) mixing.add(key)
      if (over.has(key) || (alpha >= 1 && !masks.length && !filters.length)) return
      const mine = op.pieces ? null : box(filterReach(looks.flatMap((l) => l.filters)))
      const others = boxes.get(key)
      if (op.pieces || others?.some((b) => meet(b, mine))) over.add(key)
      if (others) others.push(mine)
      else boxes.set(key, [mine])
    })
  for (const { op, looks, cut } of layers) {
    let at: Look = op
    let shaped = cut
    const groups: GroupLook[] = []
    for (const { key, filters, clips, masks, alpha, blend } of [...looks].reverse()) {
      const spread = filterReach(filters) > 0
      const apart = beside.has(key) || !many.has(key)
      const one = apart ? spread && (shaped || at.alpha < 1) : spread || over.has(key)
      if (one || mixing.has(key)) {
        groups.unshift((at = { key, alpha: 1, clips: [] } as GroupLook))
        shaped = false
      }
      if (filters.length) at.filters = [...(at.filters ?? []), ...filters]
      at.clips.unshift(...clips)
      if (masks.length) at.masks = [...masks, ...(at.masks ?? [])]
      // Chromium fades a picture before its canvas filter, and its shadow would show through it
      if (alpha < 1 && !at.masks && at.filters?.some((f) => f[0] === 'drop-shadow'))
        groups.unshift((at = { key: `${key} faded`, alpha: 1, clips: [] } as GroupLook))
      at.alpha *= alpha
      if (blend) at.blend ??= blend
      shaped ||= clips.length + masks.length > 0
    }
    if (groups.length) op.groups = groups
  }
}

/** how many groups, from the outermost in, two ops are in together */
export function shared(a: DrawOp | undefined, b: DrawOp | undefined): number {
  let n = 0
  while (a?.groups?.[n] && a.groups[n]!.key === b?.groups?.[n]?.key) n++
  return n
}
