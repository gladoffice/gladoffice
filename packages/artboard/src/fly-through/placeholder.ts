// SPDX-License-Identifier: Apache-2.0
// A stand-in kind while a kind is being built: a plain layer, a transparent still and a
// cross-fade. Deleted when the three kinds are built.
import { between, type FlyThroughKindModule } from './kind'

const BLANK =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

export const placeholderKind: FlyThroughKindModule = {
  mount(host) {
    const layer = host.ownerDocument.createElement('div')
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none'
    host.append(layer)
    return {
      ready: Promise.resolve(),
      draw() {},
      resize() {},
      update() {},
      destroy: () => layer.remove(),
    }
  },
  still: async () => BLANK,
  planes(track, t) {
    const [a, b] = between(track, t)
    const p = t - a
    if (a === b || p <= 0) return [{ index: a, transform: 'none', opacity: 1, z: 1 }]
    return [
      { index: a, transform: 'none', opacity: 1 - p, z: 1 },
      { index: b, transform: 'none', opacity: p, z: 2 },
    ]
  },
}
