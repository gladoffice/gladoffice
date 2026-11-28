// SPDX-License-Identifier: Apache-2.0
// `js/stage-space-3d.js` of an exported deck or website (docs/spec/slides-stage.md, 9.7): the
// space kind with its WebGL part (three.js) for a space with 3D objects or a WebGL
// environment, one self-contained module (./asset.ts).
import { kind, setSpaceGl } from '../space/index'
import * as gl from '../space/webgl'
import { startStage } from './runtime'
import { layersScrollCss } from './scroll-css'

setSpaceGl(async () => gl)
// the background layers ride the scroll timeline where there is one (11.6)
startStage(kind, layersScrollCss, 'space-3d')
