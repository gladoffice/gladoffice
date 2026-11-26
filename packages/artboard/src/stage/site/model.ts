// SPDX-License-Identifier: Apache-2.0
// `js/stage-model.js` of an exported deck or website (docs/spec/slides-stage.md, 5): the model
// kind driven by the stage runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../model/index'
import { startStage } from './runtime'

startStage(kind, undefined, 'model')
