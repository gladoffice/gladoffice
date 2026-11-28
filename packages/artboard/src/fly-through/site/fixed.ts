// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-fixed.js` of an exported deck or website (docs/spec/fly-through.md, 13.5): the
// fixed camera driven by the fly-through runtime, its looks' markup read from the fly-through data by key.
import { kind } from '../fixed/index'
import { setCanvasArt } from '../canvas/paint'
import { readFlyThroughBlocks, startFlyThrough } from './runtime'

const art: Record<string, string> = {}
for (const { data } of readFlyThroughBlocks()) Object.assign(art, data.art)
setCanvasArt({ svg: (_d, key) => art[key] ?? '' })
startFlyThrough(kind, undefined, 'fixed')
