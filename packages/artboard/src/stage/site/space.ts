// SPDX-License-Identifier: Apache-2.0
// `js/stage-space.js` of an exported deck or website (docs/spec/slides-stage.md, 9.7): the
// space kind without WebGL driven by the stage runtime, one self-contained module (./asset.ts).
import { kind } from '../space/index'
import { startStage } from './runtime'

startStage(kind, undefined, 'space')
