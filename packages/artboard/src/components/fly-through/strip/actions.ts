// SPDX-License-Identifier: Apache-2.0
// The platformer panel's edits (docs/spec/fly-through.md, 4.3), each one undo step through
// `editor.mapDocument` with the functions of `fly-through/edit.ts`.
import type { MessageKey } from '../../../i18n/en'
import { editor } from '../../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../../types'
import type { StripItem, StripRole, StripFlyThrough } from '../../../types-fly-through'
import { uid } from '../../../utils/id'
import {
  addStripItem,
  removeStripItem,
  setFlyThrough,
  setStripItem,
  flyThroughOf,
  type FlyThroughTarget,
} from '../../../fly-through/edit'
import { chooseHero, chooseTheme } from '../../../fly-through/strip/choose'
import { groundShare, pieceSize } from '../../../fly-through/strip/world'
import { readAsset } from './library'

/** a piece's name by its role */
export const PIECE_NAMES: Record<StripRole, MessageKey> = {
  block: 'Block|platformer piece',
  hazard: 'Hazard|platformer piece',
  coin: 'Coin|platformer piece',
  prop: 'Prop|platformer piece',
  step: 'Step|platformer piece',
  gap: 'Gap|platformer piece',
}

/** the drag payload of a palette piece */
export const PIECE_MIME = 'application/x-gladoffice-fly-through-piece'

export interface PalettePiece {
  role: StripRole
  /** a library asset id; absent: the theme's piece for the role (steps and gaps have none) */
  asset?: string
}

/** the target's strip fly-through, or undefined */
export function stripOf(
  doc: ArtboardDocument,
  target: FlyThroughTarget,
): StripFlyThrough | undefined {
  const flyThrough = flyThroughOf(doc, target)
  return flyThrough?.kind === 'strip' ? flyThrough : undefined
}

/** a new fly-through edited from the current one, written in one undo step */
async function rewrite(
  target: FlyThroughTarget,
  next: (flyThrough: StripFlyThrough) => Promise<StripFlyThrough>,
) {
  const flyThrough = stripOf(editor.doc, target)
  if (!flyThrough) return
  // the document is immutable (`$state.raw`): the choosers build a new fly-through from it
  const changed = await next(flyThrough)
  editor.mapDocument((d) => setFlyThrough(d, changed, target))
}

/** a new platformer of `theme`, chosen as the theme picker chooses it (3.1, 4.1; one undo step) */
export async function newStrip(target: FlyThroughTarget, theme: string) {
  const next = await chooseTheme(undefined, theme, readAsset)
  editor.mapDocument((d) => setFlyThrough(d, next, target))
}

export const setTheme = (target: FlyThroughTarget, theme: string) =>
  rewrite(target, (flyThrough) => chooseTheme(flyThrough, theme, readAsset))

export const setHero = (target: FlyThroughTarget, hero: string | null) =>
  rewrite(target, (flyThrough) => chooseHero(flyThrough, hero, readAsset))

/** the ground line, a share of the frame's height (0.5–0.95) */
export function setGround(target: FlyThroughTarget, share: number) {
  editor.mapDocument((d) => {
    const flyThrough = stripOf(d, target)
    if (flyThrough) flyThrough.ground = Math.min(0.95, Math.max(0.5, Math.round(share * 100) / 100))
  })
}

/**
 * Place a piece dropped at (x, y) on a frame `height` tall (page px from the frame's top
 * left), in the stop `stop`: centred on the point, a coin (or a block held well up) at that
 * height, anything else on the ground. The new item's id, or null.
 */
export async function placePiece(
  target: FlyThroughTarget,
  stop: string,
  piece: PalettePiece,
  at: { x: number; y: number },
  height: number,
): Promise<string | null> {
  const flyThrough = stripOf(editor.doc, target)
  if (!flyThrough) return null
  const svg =
    piece.asset && !flyThrough.assets?.[piece.asset] ? await readAsset(piece.asset) : undefined
  const probe = svg
    ? { ...flyThrough, assets: { ...flyThrough.assets, [piece.asset!]: svg } }
    : flyThrough
  const size = pieceSize(probe, piece.role, piece.asset, height)
  const lift = groundShare(flyThrough) * height - at.y - size.h / 2
  const item: StripItem = { id: uid(), stop, dx: Math.round(at.x - size.w / 2), role: piece.role }
  if (piece.asset) item.asset = piece.asset
  if (piece.role === 'coin' || (piece.role === 'block' && lift > size.h / 2))
    item.y = Math.max(0, Math.round(lift))
  let placed = false
  editor.mapDocument((d) => {
    const draft = stripOf(d, target)
    if (!draft) return
    if (svg) draft.assets = { ...draft.assets, [piece.asset!]: svg }
    placed = addStripItem(d, item, target)
  })
  return placed ? item.id : null
}

/** move an item by (dx, dy) page px (y down); steps and gaps only sideways */
export function moveItem(target: FlyThroughTarget, id: string, dx: number, dy: number) {
  const item = stripOf(editor.doc, target)?.items?.find((i) => i.id === id)
  if (!item || (dx === 0 && dy === 0)) return
  const sideways = item.role === 'step' || item.role === 'gap'
  editor.mapDocument((d) =>
    setStripItem(
      d,
      id,
      {
        dx: Math.round(item.dx + dx),
        y: sideways ? undefined : Math.max(0, Math.round((item.y ?? 0) - dy)) || null,
      },
      target,
    ),
  )
}

export function deleteItem(target: FlyThroughTarget, id: string) {
  editor.mapDocument((d) => void removeStripItem(d, id, target))
}
