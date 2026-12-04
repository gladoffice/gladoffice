// SPDX-License-Identifier: Apache-2.0
/**
 * A test as on a browser without an AAC encoder (Firefox, Chromium without proprietary
 * codecs), so the bundled AAC encoder writes the sound (docs/spec/video.md, 4 › The bundled
 * AAC encoder) on every browser: the page's `AudioEncoder` refuses AAC (an init script), and
 * so does every Worker's (the same lines put before each Worker script, which the export and
 * the editors' encode Workers probe again in their own scope). The test file blocks the
 * service worker (`test.use({ serviceWorkers: 'block' })`), so the routes see each Worker
 * script. A Worker that refused AAC says so with a request for `/__without-native-aac`
 * (answered 404 by the preview, harmless), so a test can tell that the Worker that wrote the
 * sound could not have used a browser encoder; the page's fetch of the encoder's `.wasm` tells
 * that the bundled encoder was loaded.
 */
import type { Page } from '@playwright/test'

const REFUSE_AAC = `;(() => {
  const worker = typeof document === 'undefined'
  const say = () => fetch('/__without-native-aac').catch(() => {})
  // a Worker with no AudioEncoder at all has no AAC encoder of its own either
  if (typeof AudioEncoder === 'undefined') return void (worker && say())
  if (AudioEncoder.withoutNativeAac) return
  const ask = AudioEncoder.isConfigSupported.bind(AudioEncoder)
  AudioEncoder.isConfigSupported = async (config) => {
    if (!config.codec.startsWith('mp4a')) return ask(config)
    if (worker) say()
    return { supported: false, config }
  }
  AudioEncoder.withoutNativeAac = true
})();
`

/** a built Worker script: `worker-…`, `audio-worker-…`, `video.worker-…`, `aac-worker-…` */
const WORKER_SCRIPT = /(?:^|[/.-])worker-[^/]+\.js(?:\?.*)?$/

export async function withoutNativeAac(
  page: Page,
): Promise<{ bundledAacRan(): boolean; workerRefusedAac(): boolean }> {
  let fetched = false
  let refused = false
  page.context().on('request', (request) => {
    const url = request.url()
    if (/\/fdk_aac[^/]*\.wasm(?:\?.*)?$/.test(url)) fetched = true
    if (url.endsWith('/__without-native-aac')) refused = true
  })
  await page.addInitScript(REFUSE_AAC)
  await page.context().route(WORKER_SCRIPT, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: REFUSE_AAC + (await response.text()) })
  })
  return { bundledAacRan: () => fetched, workerRefusedAac: () => refused }
}
