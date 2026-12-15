// SPDX-License-Identifier: Apache-2.0
// A video file as a GIF (docs/spec/viewers.md, Video › CLI and MCP): the Video viewer's own
// `videoGif` on the CLI's design page. formats/video-gif.ts hands the file in (`handFileIn`),
// runs `gladofficeVideoGif` and reads the GIF back as the headless export's kept file
// (design-page-export.ts).
import { videoGif, type VideoGif } from '@gladoffice/viewer-video/video-gif'
import { exportProgress, keepExport, startExport, takeFileIn } from './design-page-export'

/** `start`, `end` (s) and `width`, `fps`, each optional; the GIF's size in bytes and what it holds */
async function gifIn(args: {
  start?: number
  end?: number
  width?: number
  fps?: number
}): Promise<(Omit<VideoGif, 'bytes'> & { bytes: number }) | { failure: string }> {
  const url = URL.createObjectURL(new Blob([takeFileIn().slice()]))
  startExport()
  try {
    const { bytes, ...made } = await videoGif(url, args, args, exportProgress)
    return { bytes: keepExport(bytes), ...made }
  } catch (err) {
    return { failure: err instanceof Error ? err.message : String(err) }
  } finally {
    URL.revokeObjectURL(url)
  }
}

Object.assign(globalThis, { gladofficeVideoGif: gifIn })
