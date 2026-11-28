// SPDX-License-Identifier: Apache-2.0
// `js/stage-canvas.js` of an exported deck or website (docs/spec/slides-stage.md, 10.5): the
// canvas kind driven by the stage runtime, its decorations' markup read from the stage data.
import { kind } from '../canvas/index'
import { setCanvasArt } from '../canvas/paint'
import { readStageBlocks, startStage } from './runtime'
import { linkedLayers } from '../layers/hook'

const art: Record<string, string> = {}
for (const { data } of readStageBlocks()) Object.assign(art, data.art)
setCanvasArt({ svg: (d) => art[d.element.id] ?? '' })
// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/stage-layers.js before this runtime
startStage(kind, linkedLayers, 'canvas')
