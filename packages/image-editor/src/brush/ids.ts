// SPDX-License-Identifier: Apache-2.0
// The ids of the brush's bitmap tips and papers and the tips' dab spacing (docs/spec/
// image-editor.md, Brush engine › Tip masks, Paper grain): apart from the loader
// (./media.ts), so the stroke and the field table, which the editor's first open needs,
// carry no file URL.
import type { GrayMap } from './grain'

export const TIP_IDS = [
  'bristle-round',
  'bristle-split',
  'bristle-flat',
  'knife',
  'chalk',
  'charcoal',
  'pencil',
  'splash',
  'wash',
] as const
export type TipId = (typeof TIP_IDS)[number]

/** the picture's paper (`texture.paper`); smooth is the default */
export const PAPER_IDS = ['smooth', 'xuan', 'watercolour', 'pastel', 'canvas'] as const
export type PaperId = (typeof PAPER_IDS)[number]

export const isTipId = (shape: unknown): shape is TipId =>
  (TIP_IDS as readonly unknown[]).includes(shape)
export const isPaperId = (id: unknown): id is PaperId =>
  (PAPER_IDS as readonly unknown[]).includes(id)

/** the tips and papers loaded so far (./media.ts; the command line's drawn ones), for a stroke to take at once */
export const readyMedia = new Map<TipId | PaperId, readonly GrayMap[]>()

/**
 * Dab distance as a share of the size for each bitmap tip: a hair's streak stays unbroken only
 * with dabs close together, while a blob or a wash needs fewer.
 */
export const TIP_SPACING: Record<TipId, number> = {
  'bristle-round': 0.05,
  'bristle-split': 0.04,
  'bristle-flat': 0.05,
  // the wedge's thin end is under a tenth of the size across: further apart, it ticks
  knife: 0.02,
  chalk: 0.08,
  charcoal: 0.08,
  pencil: 0.15,
  splash: 1,
  wash: 0.12,
}
