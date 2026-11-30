// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-space.js` of an exported deck or website (docs/spec/fly-through.md, 9.7): the
// space kind without WebGL driven by the fly-through runtime, one self-contained module (./asset.ts).
import { kind } from '../space/index'
import { startFlyThrough } from './runtime'
import { linkedLayers } from '../layers/hook'
import { siteBoards } from './boards'

// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/fly-through-layers.js before this runtime; the site's sections are the space's boards (2.5)
startFlyThrough(kind, linkedLayers, 'space', document, siteBoards)
