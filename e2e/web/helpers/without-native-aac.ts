// SPDX-License-Identifier: Apache-2.0
/**
 * A test as on a browser without an AAC encoder (Firefox, Chromium without proprietary
 * codecs), so the bundled AAC encoder writes the sound (docs/spec/video.md, 4 › The bundled
 * AAC encoder) on every browser: the page's `AudioEncoder` refuses AAC (an init script), and
 * so does every Worker's (the same lines put before each Worker script, which the export and
 * the editors' encode Workers probe again in their own scope). The test file blocks the
 * service worker (`test.use({ serviceWorkers: 'block' })`), so the routes see each Worker
 * script. Returns whether the bundled encoder's `.wasm` was fetched, which tells that it
 * wrote the sound.
 */
import type { Page } from '@playwright/test'

const REFUSE_AAC = `;(() => {
  if (typeof AudioEncoder === 'undefined' || AudioEncoder.withoutNativeAac) return
  const ask = AudioEncoder.isConfigSupported.bind(AudioEncoder)
  AudioEncoder.isConfigSupported = async (config) =>
    config.codec.startsWith('mp4a') ? { supported: false, config } : ask(config)
  AudioEncoder.withoutNativeAac = true
})();
`

/** a built Worker script: `worker-…`, `audio-worker-…`, `video.worker-…`, `aac-worker-…` */
const WORKER_SCRIPT = /(?:^|[/.-])worker-[^/]+\.js(?:\?.*)?$/

export async function withoutNativeAac(page: Page): Promise<{ bundledAacRan(): boolean }> {
  let fetched = false
  page.context().on('request', (request) => {
    if (/\/fdk_aac[^/]*\.wasm(?:\?.*)?$/.test(request.url())) fetched = true
  })
  await page.addInitScript(REFUSE_AAC)
  await page.context().route(WORKER_SCRIPT, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: REFUSE_AAC + (await response.text()) })
  })
  return { bundledAacRan: () => fetched }
}
