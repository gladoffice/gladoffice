import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { join, tempDir } from '@tauri-apps/api/path'
import { mkdir, remove, writeFile } from '@tauri-apps/plugin-fs'

/**
 * Desktop-only video export. The frames are rasterized in the webview, staged
 * as PNGs in a temp directory the Rust side later deletes, and encoded by the
 * system ffmpeg through the `encode_video` command.
 *
 * Loaded lazily from the export dialog so the browser bundle never pulls the
 * Tauri runtime in.
 */

export type VideoFormat = 'mp4' | 'gif'

/** `writing` is the frontend staging frames; the rest come from ffmpeg. */
export type VideoStage = 'writing' | 'palette' | 'encoding'

export interface VideoProgress { stage: VideoStage; done: number; total: number }

export interface FfmpegInfo { available: boolean; path: string | null; version: string | null }

export interface VideoOutcome { outPath: string; width: number; height: number; frames: number }

export type VideoErrorKind = 'ffmpeg-missing' | 'ffmpeg-failed' | 'cancelled' | 'invalid-request' | 'io'

/** Mirrors the `VideoError` the Rust command rejects with. */
export class VideoExportError extends Error {
  readonly kind: VideoErrorKind
  readonly detail: string | null

  constructor(kind: VideoErrorKind, message: string, detail: string | null = null) {
    super(message)
    this.name = 'VideoExportError'
    this.kind = kind
    this.detail = detail
  }
}

const PROGRESS_EVENT = 'video-export:progress'
const TEMP_DIR_PREFIX = 'svg-editor-export-'

function isErrorPayload(value: unknown): value is { kind: VideoErrorKind; message: string; detail?: string | null } {
  return typeof value === 'object' && value !== null && 'kind' in value && 'message' in value
}

function asVideoError(error: unknown): VideoExportError {
  if (error instanceof VideoExportError) return error
  if (isErrorPayload(error)) return new VideoExportError(error.kind, error.message, error.detail ?? null)
  return new VideoExportError('io', error instanceof Error ? error.message : String(error))
}

function frameName(index: number): string {
  return `frame-${String(index + 1).padStart(5, '0')}.png`
}

/**
 * A per-export directory under the OS temp directory. The name prefix is the
 * same one the Rust cleanup checks, so nothing outside an export can be erased.
 */
async function createFramesDirectory(): Promise<string> {
  const unique = `${TEMP_DIR_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const directory = await join(await tempDir(), unique)
  await mkdir(directory, { recursive: true })
  return directory
}

async function removeQuietly(directory: string): Promise<void> {
  try {
    await remove(directory, { recursive: true })
  } catch {
    // The command deletes the directory itself on the happy path; a second
    // delete failing here means it is already gone.
  }
}

/** Whether video export can work at all on this machine. */
export function checkFfmpeg(): Promise<FfmpegInfo> {
  return invoke<FfmpegInfo>('check_ffmpeg')
}

export interface EncodeVideoRequest {
  frames: Uint8Array[]
  fps: number
  format: VideoFormat
  /** Destination the user picked; ffmpeg writes straight to it. */
  outPath: string
  width: number
  height: number
  signal?: AbortSignal
  onProgress?(progress: VideoProgress): void
}

/** Stages the frames, runs ffmpeg and reports every step to `onProgress`. */
export async function encodeVideo(request: EncodeVideoRequest): Promise<VideoOutcome> {
  const { frames, signal, onProgress } = request
  if (frames.length === 0) throw new VideoExportError('invalid-request', 'There are no frames to encode.')

  const framesDir = await createFramesDirectory()
  let unlisten: UnlistenFn | null = null
  const cancelEncoder = () => {
    void invoke('cancel_video_encode').catch(() => undefined)
  }

  try {
    onProgress?.({ stage: 'writing', done: 0, total: frames.length })
    for (let index = 0; index < frames.length; index += 1) {
      if (signal?.aborted) throw new VideoExportError('cancelled', 'The export was cancelled.')
      await writeFile(await join(framesDir, frameName(index)), frames[index])
      onProgress?.({ stage: 'writing', done: index + 1, total: frames.length })
    }
    if (signal?.aborted) throw new VideoExportError('cancelled', 'The export was cancelled.')

    unlisten = await listen<VideoProgress>(PROGRESS_EVENT, (event) => onProgress?.(event.payload))
    signal?.addEventListener('abort', cancelEncoder)
    return await invoke<VideoOutcome>('encode_video', {
      framesDir,
      fps: request.fps,
      format: request.format,
      outPath: request.outPath,
      width: request.width,
      height: request.height,
    })
  } catch (error) {
    throw asVideoError(error)
  } finally {
    signal?.removeEventListener('abort', cancelEncoder)
    unlisten?.()
    await removeQuietly(framesDir)
  }
}
