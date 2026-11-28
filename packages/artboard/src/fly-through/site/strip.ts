// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-strip.js` of an exported deck or website (docs/spec/fly-through.md, 5): the strip
// kind driven by the fly-through runtime, one self-contained module (built by ./asset.ts).
import { kind } from '../strip/index'
import { startFlyThrough } from './runtime'
import { stripScrollCss } from './scroll-css'

// the parallax layers and the ground ride the scroll timeline where there is one (2.5)
startFlyThrough(kind, stripScrollCss, 'strip')
