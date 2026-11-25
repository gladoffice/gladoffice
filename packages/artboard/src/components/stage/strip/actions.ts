// SPDX-License-Identifier: Apache-2.0
// The platformer panel's edits (docs/spec/slides-stage.md, 4.3), each one undo step through
// `editor.mapDocument` with the functions of `stage/edit.ts`.
import type { MessageKey } from '../../../i18n/en'
import { editor } from '../../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../../types'
import type { StripItem, StripRole, StripStage } from '../../../types-stage'
import { uid } from '../../../utils/id'
import {
  addStripItem,
  removeStripItem,
  setStage,
  setStripItem,
  stageOf,
  type StageTarget,
} from '../../../stage/edit'
import { chooseHero, chooseTheme } from '../../../stage/strip/choose'
import { groundShare, pieceSize } from '../../../stage/strip/world'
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
export const PIECE_MIME = 'application/x-gladoffice-stage-piece'

export interface PalettePiece {
  role: StripRole
  /** a library asset id; absent: the theme's piece for the role (steps and gaps have none) */
  asset?: string
}

/** the target's strip stage, or undefined */
export function stripOf(doc: ArtboardDocument, target: StageTarget): StripStage | undefined {
  const stage = stageOf(doc, target)
  return stage?.kind === 'strip' ? stage : undefined
}

/** a new stage edited from the current one, written in one undo step */
async function rewrite(target: StageTarget, next: (stage: StripStage) => Promise<StripStage>) {
  const stage = stripOf(editor.doc, target)
  if (!stage) return
  // the document is immutable (`$state.raw`): the choosers build a new stage from it
  const changed = await next(stage)
  editor.mapDocument((d) => setStage(d, changed, target))
}

export const setTheme = (target: StageTarget, theme: string) =>
  rewrite(target, (stage) => chooseTheme(stage, theme, readAsset))

export const setHero = (target: StageTarget, hero: string | null) =>
  rewrite(target, (stage) => chooseHero(stage, hero, readAsset))

/** the ground line, a share of the frame's height (0.5–0.95) */
export function setGround(target: StageTarget, share: number) {
  editor.mapDocument((d) => {
    const stage = stripOf(d, target)
    if (stage) stage.ground = Math.min(0.95, Math.max(0.5, Math.round(share * 100) / 100))
  })
}

/**
 * Place a piece dropped at (x, y) on a frame `height` tall (page px from the frame's top
 * left), in the stop `stop`: centred on the point, a coin (or a block held well up) at that
 * height, anything else on the ground. The new item's id, or null.
 */
export async function placePiece(
  target: StageTarget,
  stop: string,
  piece: PalettePiece,
  at: { x: number; y: number },
  height: number,
): Promise<string | null> {
  const stage = stripOf(editor.doc, target)
  if (!stage) return null
  const svg = piece.asset && !stage.assets?.[piece.asset] ? await readAsset(piece.asset) : undefined
  const probe = svg ? { ...stage, assets: { ...stage.assets, [piece.asset!]: svg } } : stage
  const size = pieceSize(probe, piece.role, piece.asset, height)
  const lift = groundShare(stage) * height - at.y - size.h / 2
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
export function moveItem(target: StageTarget, id: string, dx: number, dy: number) {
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

export function deleteItem(target: StageTarget, id: string) {
  editor.mapDocument((d) => void removeStripItem(d, id, target))
}
