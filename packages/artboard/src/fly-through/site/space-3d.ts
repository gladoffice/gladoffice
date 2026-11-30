// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-space-3d.js` of an exported deck or website (docs/spec/fly-through.md, 9.7): the
// space kind with its WebGL part (three.js) for a space with 3D objects or a WebGL
// environment, one self-contained module (./asset.ts).
import { kind, setSpaceGl } from '../space/index'
import * as gl from '../space/webgl'
import { startFlyThrough } from './runtime'
import { linkedLayers } from '../layers/hook'
import { siteBoards } from './boards'

setSpaceGl(async () => gl)
// the background layers ride the scroll timeline where there is one (12.6), when the page runs
// js/fly-through-layers.js before this runtime; the site's sections are the space's boards (2.5)
startFlyThrough(kind, linkedLayers, 'space-3d', document, siteBoards)
