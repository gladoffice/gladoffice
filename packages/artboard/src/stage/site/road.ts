// SPDX-License-Identifier: Apache-2.0
// `js/stage-road.js` of an exported deck or website (docs/spec/slides-stage.md, 5): the road
// kind driven by the stage runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../road/index'
import { startStage } from './runtime'
import { linkedLayers } from '../layers/hook'

// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/stage-layers.js before this runtime
startStage(kind, linkedLayers, 'road')
