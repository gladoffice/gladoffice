// SPDX-License-Identifier: Apache-2.0
// The video and animated picture exports of the CLI's design page (docs/spec/video.md, 6, MP4
// from the CLI and MCP; docs/spec/conversions.md, Headless exports): the app's own
// `exportVideo` (frame capture, WebCodecs encoder and MP4 or WebM writer, the GIF, APNG and
// WebP writers, sound mix, caption burn-in) with the Export dialog's start values, run by
// formats/design-export.ts through the headless export (design-page-export.ts,
// formats/headless-export.ts).
import type { ArtboardDocument, CodeElement, Page } from '@gladoffice/artboard/types'
import { codeFrames } from '@gladoffice/artboard/export/video/code'
import { runnable } from '@gladoffice/artboard/code/model'
import { forEachElement } from '@gladoffice/artboard/utils/pages'
import { elementShown } from '@gladoffice/artboard/video/model'
import { exportSettingsFor, type VideoQuality } from '@gladoffice/platform/export-settings'
import { shownPages } from '@gladoffice/artboard/export/print'
import { exportVideo } from '@gladoffice/artboard/export/video/index'
import { planAudio } from '@gladoffice/artboard/export/video/audio-plan'
import { frameCount, outputSize, planVideo } from '@gladoffice/artboard/export/video/plan'
import {
  browserEncoders,
  chooseAudioCodec,
  chooseEncoder,
} from '@gladoffice/artboard/export/video/encoder'
import { talkVideo } from '@gladoffice/artboard/talk/talk-video'
import { motionDefaults, PER_PAGE_MS } from '@gladoffice/artboard/export/dialog-exports'
import { exportProgress, keepExport, startExport } from './design-page-export'

interface MotionOptions {
  format: 'mp4' | 'webm' | 'gif' | 'apng' | 'webp'
  fps: number
  /** the seconds each page shows (the dialog's Seconds per page) */
  perPage?: number
  /** `--pages`: the page indexes asked (headless-export.ts), else every page but the hidden ones */
  pages?: number[]
  /** the frame's short side in px, or the page's size; an animated picture's default is the dialog's width */
  resolution?: number | 'page'
  quality?: VideoQuality
  /** the sound, when the document has any (a video only) */
  sound: boolean
  /** the captions burned in, when the document has any */
  captions: boolean
  /** `--run-code`: every code element that can run does (docs/spec/code-layer.md, 8) */
  runCode?: boolean
  /** `--recording`: the deck's recorded talk (design-slide-tools.md, Record a talk) */
  recording?: boolean
}

/** Exports `doc` as a video or an animated picture (or the export's fallback); what was written, the bytes kept. */
async function exportMotion(source: ArtboardDocument, o: MotionOptions) {
  startExport()
  const doc = o.recording ? talkVideo(source) : source
  if (!doc) throw new Error('none of the recorded slides is in the presentation any more')
  const longest = o.recording ? Infinity : undefined
  const picture = o.format !== 'mp4' && o.format !== 'webm'
  const pages = (!o.recording && o.pages) || shownPages(doc)
  const perPage = o.perPage ? o.perPage * 1000 : PER_PAGE_MS
  const plan = planVideo(doc, { pages, perPage, longest, holds: true })
  const defaults = motionDefaults(doc, plan, planAudio)
  // an animated picture is the dialog's Animated GIF: its width, the document's aspect kept
  const resolution =
    o.resolution ??
    Math.round((exportSettingsFor('gif').width! * Math.min(doc.width, doc.height)) / doc.width)
  const size = outputSize(doc.width, doc.height, resolution)
  // the codecs the export will pick, for the result (the export asks the same questions)
  const env = await browserEncoders(size.width, size.height, o.fps)
  const choice = picture ? null : await chooseEncoder(o.format as 'mp4' | 'webm', env)
  const sound = !picture && o.sound && defaults.sound
  const captions = o.captions && defaults.captions
  const audio =
    sound && choice?.kind === 'webcodecs' ? await chooseAudioCodec(choice.container, env) : null
  const out = await exportVideo(
    doc,
    {
      format: o.format,
      resolution,
      fps: o.fps,
      perPage,
      pages,
      longest,
      sound,
      captions,
      ...(o.quality && !picture ? { quality: o.quality } : {}),
      ...(o.runCode ? { runCode: () => true } : {}),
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

/**
 * With `--run-code` (`gladofficeRunCode`), the code elements of `page` shown at `t` ms drawn
 * by their own code in place of their posters (docs/spec/code-layer.md, 8); true when one
 * kept its poster.
 */
export async function drawCode(host: HTMLElement, page: Page, t: number): Promise<boolean> {
  if ((globalThis as { gladofficeRunCode?: boolean }).gladofficeRunCode !== true) return false
  const shown: CodeElement[] = []
  forEachElement(page, (el) => void (el.type === 'code' && elementShown(el, t) && shown.push(el)))
  // side by side: each element's own watchdog, not their sum, bounds the wait
  const drawn = await Promise.all(
    shown.map(async (el) => {
      const node = host.querySelector(`[data-el-id="${CSS.escape(el.id)}"]`)
      if (!node || !runnable(el)) return false
      const frames = codeFrames(el, 2)
      try {
        const frame = await frames.draw(t / 1000)
        if (!frame) return false
        const canvas = document.createElement('canvas')
        canvas.width = frame.image.width
        canvas.height = frame.image.height
        canvas.getContext('2d')!.drawImage(frame.image, 0, 0)
        frame.image.close()
        // the code's see-through parts show what is under the element, not its poster
        for (const child of node.children) (child as HTMLElement).style.visibility = 'hidden'
        canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
        node.append(canvas)
        return true
      } finally {
        frames.close()
      }
    }),
  )
  return drawn.includes(false)
}

Object.assign(globalThis, { gladofficeExportMotion: exportMotion })
