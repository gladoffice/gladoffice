// SPDX-License-Identifier: Apache-2.0
// The MP4 export of the CLI's design page (docs/spec/video.md, 6, MP4 from the CLI and MCP):
// the app's own `exportVideo` (frame capture, WebCodecs encoder and MP4 writer, sound mix,
// caption burn-in) with the Export dialog's start values, run in the headless Chrome of
// formats/design-export.ts. The file stays in the page; the CLI reads it back in chunks.
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { exportVideo } from '@gladoffice/artboard/export/video/index'
import { planAudio } from '@gladoffice/artboard/export/video/audio-plan'
import { frameCount, outputSize, planVideo } from '@gladoffice/artboard/export/video/plan'
import {
  browserEncoders,
  chooseAudioCodec,
  chooseEncoder,
} from '@gladoffice/artboard/export/video/encoder'
import { motionDefaults, PER_PAGE_MS } from '@gladoffice/artboard/export/dialog-exports'
import { toBase64 } from '@gladoffice/platform/base64'

interface Mp4Options {
  fps: number
  resolution: number | 'page'
  quality?: VideoQuality
  /** the sound, when the document has any */
  sound: boolean
  /** the captions burned in, when the document has any */
  captions: boolean
}

let file: Uint8Array | undefined
let progress = { done: 0, total: 0 }

/** Exports `doc` as an MP4 (or the export's fallback); what was written, the bytes kept. */
async function exportMp4(doc: ArtboardDocument, o: Mp4Options) {
  file = undefined
  progress = { done: 0, total: 0 }
  const pages = doc.pages.map((_, i) => i)
  const plan = planVideo(doc, { pages, perPage: PER_PAGE_MS })
  const defaults = motionDefaults(doc, plan, planAudio)
  const size = outputSize(doc.width, doc.height, o.resolution)
  // the codecs the export will pick, for the result (the export asks the same questions)
  const env = await browserEncoders(size.width, size.height, o.fps)
  const choice = await chooseEncoder('mp4', env)
  const sound = o.sound && defaults.sound
  const captions = o.captions && defaults.captions
  const audio =
    sound && choice?.kind === 'webcodecs' ? await chooseAudioCodec(choice.container, env) : null
  const out = await exportVideo(
    doc,
    {
      format: 'mp4',
      resolution: o.resolution,
      fps: o.fps,
      perPage: PER_PAGE_MS,
      pages,
      sound,
      captions,
      ...(o.quality ? { quality: o.quality } : {}),
    },
    { onProgress: (done, total) => (progress = { done, total }) },
  )
  file = new Uint8Array(await out.blob.arrayBuffer())
  return {
    bytes: file.length,
    ext: out.ext,
    notes: out.notes,
    simplified: out.simplified,
    skipped: out.skipped,
    width: size.width,
    height: size.height,
    frames: frameCount(plan, o.fps),
    duration: plan.duration,
    video: choice?.kind === 'webcodecs' ? choice.codec : (choice?.kind ?? null),
    audio: out.notes.includes('no-sound') ? null : audio,
    captions,
  }
}

/** `length` bytes of the exported file from `start`, in base64 */
const exportChunk = (start: number, length: number): string =>
  toBase64(file!.subarray(start, start + length))

Object.assign(globalThis, {
  gladofficeExportMp4: exportMp4,
  gladofficeExportChunk: exportChunk,
  gladofficeExportProgress: () => progress,
})
