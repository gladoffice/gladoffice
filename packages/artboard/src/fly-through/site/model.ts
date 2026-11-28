// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-model.js` of an exported deck or website (docs/spec/fly-through.md, 5): the model
// kind driven by the fly-through runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../model/index'
import { startFlyThrough } from './runtime'

startFlyThrough(kind, undefined, 'model')
