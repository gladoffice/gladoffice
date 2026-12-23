// SPDX-License-Identifier: Apache-2.0
/**
 * The Export video dialog (docs/spec/scene3d.md, Phase 2: video export): the editor loads
 * this module on use and mounts the dialog into its own element. The encoders load only
 * when Export is pressed.
 */
import { mount, unmount } from 'svelte'
import type { FramePlayer, RenderSource } from '@gladoffice/scene3d-core/render'
import type { Video, VideoRequest } from './encode'
import { exportFormats, videoEnv, type ExportFormat } from './plan'
import type { VideoStrings } from './strings.en'
import VideoDialog from './VideoDialog.svelte'

export type { VideoStrings } from './strings.en'

export interface VideoDialogOptions {
  /** the element the dialog covers (positioned: the dialog is `position: absolute`) */
  target: HTMLElement
  strings: VideoStrings
  /** what to render, read when Export is pressed */
  source: RenderSource | (() => RenderSource)
  /** the document's player (`new Player(doc)` of `./anim`); put back at its time afterwards */
  player: FramePlayer
  /** the document's frame rate (`describeAnimation().fps`), the dialog's default; 30 otherwise */
  fps?: number
  /** the finished video; the dialog closes once this returns or resolves */
  onVideo: (bytes: Uint8Array, mimeType: string, extension: string) => void | Promise<void>
  onClose: () => void
  /** the export runs, or ended */
  onBusy?: (running: boolean) => void
  /** the formats offered at a size for a part of `seconds` (tests pass their own) */
  formats?: (width: number, height: number, seconds: number) => Promise<ExportFormat[]>
  /** renders and writes the video (tests pass their own); `exportVideo` of `./encode` by default */
  exportVideo?: (source: RenderSource, player: FramePlayer, request: VideoRequest) => Promise<Video>
}

const probe = (width: number, height: number, seconds: number) =>
  exportFormats(videoEnv(width, height), seconds)

const encode = async (source: RenderSource, player: FramePlayer, request: VideoRequest) =>
  (await import('./encode')).exportVideo(
    source,
    player,
    request,
    videoEnv(request.width, request.height),
  )

export function openVideoDialog(options: VideoDialogOptions): { close: () => void } {
  const run = options.exportVideo ?? encode
  let open = true
  const close = () => {
    if (!open) return
    open = false
    void unmount(component)
    options.onClose()
  }
  const component = mount(VideoDialog, {
    target: options.target,
    props: {
      strings: options.strings,
      source: options.source,
      player: options.player,
      fps: options.fps ?? 30,
      onVideo: options.onVideo,
      formats: options.formats ?? probe,
      exportVideo: (...args) => {
        options.onBusy?.(true)
        return run(...args).finally(() => options.onBusy?.(false))
      },
      onClose: close,
    },
  })
  return { close }
}
