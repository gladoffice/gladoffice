// SPDX-License-Identifier: Apache-2.0
// `js/stage-strip.js` of an exported deck or website (docs/spec/slides-stage.md, 5): the strip
// kind driven by the stage runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../strip/index'
import { startStage } from './runtime'
import { stripScrollCss } from './scroll-css'

// the parallax layers and the ground ride the scroll timeline where there is one (2.5)
startStage(kind, stripScrollCss, 'strip')
