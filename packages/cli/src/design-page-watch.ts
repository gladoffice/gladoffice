// SPDX-License-Identifier: Apache-2.0
// A screen recording watched for where things happen (docs/spec/video.md, 15) on the CLI's design
// page: formats/design-zooms.ts hands the file in and runs `gladofficeWatchClip`.
import { watchFrames } from '@gladoffice/artboard/video/watch-frames'
import { exportProgress, startExport, takeFileIn } from './design-page-export'

Object.assign(globalThis, {
  gladofficeWatchClip: () => {
    const file = new Blob([takeFileIn().slice()])
    startExport()
    return watchFrames(file, (share) => exportProgress(share, 1))
  },
})
