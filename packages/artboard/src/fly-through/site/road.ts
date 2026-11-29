// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-road.js` of an exported deck or website (docs/spec/fly-through.md, 5): the road
// kind driven by the fly-through runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../road/index'
import { startFlyThrough } from './runtime'
import { linkedLayers } from '../layers/hook'
import { siteBoards } from './boards'

// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/fly-through-layers.js before this runtime; a website's sections are the road's boards (2.5)
startFlyThrough(kind, linkedLayers, 'road', document, siteBoards)
