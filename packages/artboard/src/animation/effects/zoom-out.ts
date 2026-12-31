// SPDX-License-Identifier: Apache-2.0
// Zoom out (docs/spec/editors.md, Emphasis and exit animations): shrinks to 0.6, fading.
import { exitTo } from './exit-to'

export const zoomOut = exitTo('zoom-out', { opacity: 0, scale: 0.6 }, { effect: 'zoomOut' })
