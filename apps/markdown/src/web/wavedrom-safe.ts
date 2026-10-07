// SPDX-License-Identifier: Apache-2.0
/** Render already-parsed WaveJSON only; omit WaveDrom's legacy eval-based DOM loaders. */
import renderAny from '@gladoffice/wavedrom-render-any'
import stringify from '@gladoffice/wavedrom-stringify'
import waveSkin from 'wavedrom/skins/default.js'
export { renderAny, waveSkin }
export const onml = { stringify }
