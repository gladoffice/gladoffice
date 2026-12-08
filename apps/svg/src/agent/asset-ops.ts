// SPDX-License-Identifier: Apache-2.0
// svg_apply's ops from the editor's panels (docs/spec/svg-editor.md, AI): the Bones panel's
// Motion menu (`applyMotion`) and the Swatches panel (`setSwatch`) on an opened library asset,
// each the panel's own command, and the Properties panel's anchor for `transform`.
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import { RIGS } from '../library'
import { ApplyMotionCommand, motionsFor } from '../library/motion'
import type { MotionBlend } from '../library/motion-blend'
import { compensateTransformForAnchor } from '../model/geometry'
import type { Project, Transform } from '../model/types'
import { SetSwatchCommand } from '../store/swatch-commands'

type Fields = Record<string, unknown>

const notFound = (message: string, id: string, choices: string[]) => {
  const guess = didYouMean(id, choices)
  return new OpError(message, 'target_not_found', guess ? { did_you_mean: guess } : {})
}

/** The swatch references svg_read lists: each id, and each `id.tone`. */
const swatchRefs = (project: Project) =>
  (project.swatches ?? []).flatMap((swatch) => [
    swatch.id,
    ...Object.keys(swatch.tones ?? {}).map((tone) => `${swatch.id}.${tone}`),
  ])

/**
 * transform's anchor (`ax`, `ay`), moved first as the Properties panel's Anchor moves it: the
 * layer stays in place. Untouched without them, so a plain move adds no rounding.
 */
export function anchored(transform: Transform, op: Fields): Transform {
  const { ax, ay } = op as { ax?: number; ay?: number }
  if (ax === undefined && ay === undefined) return transform
  return compensateTransformForAnchor(transform, ax ?? transform.anchorX, ay ?? transform.anchorY)
}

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
    const at = (op.at as number | undefined) ?? 0
    const blend: MotionBlend = {}
    for (const key of ['crossfade', 'weight', 'mask', 'additive'] as const)
      if (op[key] !== undefined) Object.assign(blend, { [key]: op[key] })
    const rig = project.asset && RIGS[project.asset.rig]
    if (!rig) {
      if (Object.keys(blend).length)
        throw new OpError('a pixel asset’s clips take no crossfade, mask, additive or weight')
      return ApplyMotionCommand(motion, at).apply(project)
    }
    const { mask } = blend
    const masks = Object.keys(rig.masks ?? {})
    if (typeof mask === 'string' && !masks.includes(mask))
      throw notFound(`no mask "${mask}" (the rig's masks: ${masks.join(', ')})`, mask, masks)
    for (const id of typeof mask === 'string' ? [] : (mask ?? []))
      if (!Object.hasOwn(rig.bones, id) || !Object.hasOwn(project.bones ?? {}, id))
        throw notFound(`"${id}" is not a bone of the rig`, id, Object.keys(project.bones ?? {}))
    return ApplyMotionCommand(motion, at, blend).apply(project)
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
