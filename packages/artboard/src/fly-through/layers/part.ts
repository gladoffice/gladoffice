// SPDX-License-Identifier: Apache-2.0
// The background layers' code the kinds take from the hook (docs/spec/fly-through.md, 12.3):
// laid out, written, moved and drawn. The editor registers it with the kinds
// (`fly-through/load.ts`); an export writes it as `js/fly-through-layers.js` only for a fly-through with layers,
// so a runtime without layers carries none of it (`./hook.ts`).
export { coverageOf, driftMatrix, IDENTITY, placeLayers, standingLayers } from './place'
export { bindLayers, fillLayerBoxes, layerBox, perT, spaceGroups } from './dom'
export { layersMarkup, StripIds } from './svg'
export { drawLayers, withStandingLayers } from './canvas2d'
export { layersScrollCss } from '../site/layers-scroll'
export { canvasLayerLean, canvasLayerMatrix, canvasLayers } from '../canvas/back'
