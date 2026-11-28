// SPDX-License-Identifier: Apache-2.0
// `js/fly-through-layers.js` of an exported deck or website (docs/spec/fly-through.md, 12.6): the
// background layers' code, written only for a fly-through with layers and run before its kind's
// runtime, which finds it through the hook. One self-contained module (./asset.ts).
import * as part from '../layers/part'
import { setLayersPart } from '../layers/hook'

setLayersPart(part)
