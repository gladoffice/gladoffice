// SPDX-License-Identifier: Apache-2.0
// Where the kinds find the background layers' code (docs/spec/fly-through.md, 12.3): tiny, so
// a runtime of a fly-through without layers carries none of it. The editor registers `./part`
// (`fly-through/load.ts`); an exported page with layers runs `js/fly-through-layers.js` before its kind's
// runtime, which registers it the same way. The two are separate bundles, so the part lives on
// the global object. Without it, a kind draws no layers.
import type { Track } from '../track'

export type LayersPart = typeof import('./part')

const KEY = '__gladofficeFlyThroughLayers'
type Holder = { [KEY]?: LayersPart }

/** register the layers' code */
export const setLayersPart = (part: LayersPart) => void ((globalThis as Holder)[KEY] = part)

/** the layers' code, or null when no layers can be drawn here */
export const layersPart = (): LayersPart | null => (globalThis as Holder)[KEY] ?? null

/** the runtime's scroll hook for a kind's layers (12.6): the part's, when it is registered */
export const linkedLayers = (
  host: HTMLElement,
  track: Track,
  tops: readonly number[],
  max: number,
): boolean => layersPart()?.layersScrollCss(host, track, tops, max) ?? false
