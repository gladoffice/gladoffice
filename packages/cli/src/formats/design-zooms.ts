// SPDX-License-Identifier: Apache-2.0
// The clips a batch's zoomPath ops without stops name (docs/spec/video.md, 15), watched on the
// CLI's design page in a local browser (src/design-page-watch.ts) before the batch runs.
import { watchClips } from '@gladoffice/artboard/agent/video-zoom'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import type { Watched } from '@gladoffice/artboard/video/clip-zooms'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { BROWSER_INSTALL_HINT, unavailable } from '../result'
import { findBrowser } from './diagrams'
import { handFileIn, launchDesignPage, runPageExport } from './headless-export'

export async function watchedClips(ops: unknown[], doc: ArtboardDocument, env: NodeJS.ProcessEnv) {
  let browser: Awaited<ReturnType<typeof launchDesignPage>> | undefined
  try {
    return await watchClips(ops, doc, async (src) => {
      browser ??= await launchDesignPage(
        'zoomPath',
        () => findBrowser(env),
        () =>
          unavailable(
            'finding the places in a clip needs Chrome, Chromium or Edge, and none was found; give stops, or install one',
            'browser',
            { install_hint: BROWSER_INSTALL_HINT },
          ),
        true,
      )
      await handFileIn(browser, dataUrlBytes(src))
      const call = 'gladofficeWatchClip()'
      return (await runPageExport<Watched & { bytes?: undefined }>(browser, call)).made
    })
  } finally {
    await browser?.close()
  }
}
