// SPDX-License-Identifier: Apache-2.0
// `js/stage-fixed.js` of an exported deck or website (docs/spec/slides-stage.md, 13.5): the
// fixed camera driven by the stage runtime, its looks' markup read from the stage data by key.
import { kind } from '../fixed/index'
import { setCanvasArt } from '../canvas/paint'
import { readStageBlocks, startStage } from './runtime'

const art: Record<string, string> = {}
for (const { data } of readStageBlocks()) Object.assign(art, data.art)
setCanvasArt({ svg: (_d, key) => art[key] ?? '' })
startStage(kind, undefined, 'fixed')
