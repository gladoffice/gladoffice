// SPDX-License-Identifier: Apache-2.0
// `js/stage-road.js` of an exported deck or website (docs/spec/slides-stage.md, 5): the road
// kind driven by the stage runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../road/index'
import { startStage } from './runtime'

startStage(kind, undefined, 'road')
