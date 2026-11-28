// SPDX-License-Identifier: Apache-2.0
/**
 * The fixed camera stage kind (docs/spec/slides-stage.md, 13): one scene in a locked frame,
 * its objects tweened between their states at each stop; a DOM layer, SVG stills and the
 * slides cross-fading as Morph fades what they do not share.
 */
import type { FixedStage } from '../../types-stage'
import type { StageKindModule } from '../kind'
import { svgDataUrl } from '../../utils/generated-icon'
import { standingLayers } from '../layers/place'
import { mountFixed } from './layer'
import { fixedBackdropCss, fixedStillSvg } from './paint'
import { fixedPlanes } from './scene'

export const kind: StageKindModule = {
  mount: mountFixed,
  async still(stage, track, t, size) {
    const scene = stage as FixedStage
    // the background layers stand round the scene, over its backdrop (13.4)
    const placed = standingLayers(scene, track)
    // without a document (the CLI) the layers cannot be drawn: the scene alone, its backdrop too
    if (!placed.length || typeof document === 'undefined')
      return svgDataUrl(await fixedStillSvg(scene, track, t, size))
    const picture = svgDataUrl(await fixedStillSvg(scene, track, t, track, { backdrop: false }))
    const { withStandingLayers } = await import('../layers/canvas2d')
    return withStandingLayers(placed, picture, track, fixedBackdropCss(scene) || undefined)
  },
  planes: fixedPlanes,
}
