// SPDX-License-Identifier: Apache-2.0
// The MP4 export of the CLI's design page (docs/spec/video.md, 6, MP4 from the CLI and MCP):
// the app's own `exportVideo` (frame capture, WebCodecs encoder and MP4 writer, sound mix,
// caption burn-in) with the Export dialog's start values, run by formats/design-export.ts
// through the headless export (design-page-export.ts, formats/headless-export.ts).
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
import { exportProgress, keepExport, startExport } from './design-page-export'

interface Mp4Options {
  fps: number
  resolution: number | 'page'
  quality?: VideoQuality
  /** the sound, when the document has any */
  sound: boolean
  /** the captions burned in, when the document has any */
  captions: boolean
}

/** Exports `doc` as an MP4 (or the export's fallback); what was written, the bytes kept. */
async function exportMp4(doc: ArtboardDocument, o: Mp4Options) {
  startExport()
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
    { onProgress: exportProgress },
  )
  return {
    bytes: keepExport(new Uint8Array(await out.blob.arrayBuffer())),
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

Object.assign(globalThis, { gladofficeExportMp4: exportMp4 })
