// SPDX-License-Identifier: Apache-2.0
// svg_apply's ops on an opened library asset (docs/spec/svg-editor.md, AI, Assets): the
// Bones panel's Motion menu (`applyMotion`) and the Swatches panel (`setSwatch`), each the
// panel's own command applied to the project.
import { OpError } from '@gladoffice/platform/op-catalog'
import { ApplyMotionCommand, motionsFor } from '../library/motion'
import type { Project } from '../model/types'
import { SetSwatchCommand } from '../store/swatch-commands'

type Fields = Record<string, unknown>

/** The swatch references svg_read lists: each id, and each `id.tone`. */
const swatchRefs = (project: Project) =>
  (project.swatches ?? []).flatMap((swatch) => [
    swatch.id,
    ...Object.keys(swatch.tones ?? {}).map((tone) => `${swatch.id}.${tone}`),
  ])

export const ASSET_APPLY = {
  applyMotion(project: Project, op: Fields): Project {
    const motion = String(op.motion)
    const ids = motionsFor(project).map((entry) => entry.id)
    if (!ids.includes(motion))
      throw new OpError(
        ids.length
          ? `no motion "${motion}" for this drawing (its motions: ${ids.join(', ')})`
          : 'this drawing has no motions: only a rigged library asset (svg_asset_insert, then open it) or a pixel asset with clips has them',
        'target_not_found',
      )
    return ApplyMotionCommand(motion, (op.at as number | undefined) ?? 0).apply(project)
  },
  setSwatch(project: Project, op: Fields): Project {
    const swatch = String(op.swatch)
    const refs = swatchRefs(project)
    if (!refs.includes(swatch))
      throw new OpError(
        refs.length
          ? `no swatch "${swatch}" (the swatches: ${refs.join(', ')})`
          : 'this drawing has no swatches: only an opened library asset has them',
        'target_not_found',
      )
    return SetSwatchCommand(swatch, String(op.color)).apply(project)
  },
}
