// SPDX-License-Identifier: Apache-2.0
/**
 * The fixed camera stage kind (docs/spec/slides-stage.md, 12): one scene in a locked frame,
 * its objects tweened between their states at each stop; a DOM layer, SVG stills and the
 * slides cross-fading as Morph fades what they do not share.
 */
import type { FixedStage } from '../../types-stage'
import type { StageKindModule } from '../kind'
import { svgDataUrl } from '../../utils/generated-icon'
import { mountFixed } from './layer'
import { fixedStillSvg } from './paint'
import { fixedPlanes } from './scene'

export const kind: StageKindModule = {
  mount: mountFixed,
  async still(stage, track, t, size) {
    return svgDataUrl(await fixedStillSvg(stage as FixedStage, track, t, size))
  },
  planes: fixedPlanes,
}
