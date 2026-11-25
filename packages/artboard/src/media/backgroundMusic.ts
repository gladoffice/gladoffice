// SPDX-License-Identifier: Apache-2.0
/**
 * Background music (docs/spec/editors.md, Background music): the dialog's options, the
 * samples cut and faded as they ask, and the page's looping audio clip that starts with
 * the page. Pure, so the dialog and the tests share it.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import { bytesToDataUrl, toBase64 } from '@gladoffice/platform/base64'
import { setPlaysWithSlide, nextOrder } from '../animation/effects'
import { decodeDataUrl } from '../export/html/assets'
import type { CanvasElement, MediaElement, MusicTrim } from '../types'
import { createMedia } from './media'

export type { MusicTrim }

export interface MusicOptions {
  /** seconds into the piece where the music starts */
  start: number
  /** seconds into the piece where it ends */
  end: number
  /** 0 to 1 */
  volume: number
  /** seconds */
  fadeIn: number
  /** seconds */
  fadeOut: number
  loop: boolean
}

/** what a shaped or rendered clip is stored as: MP3, with the Music editor's encoder */
export const MUSIC_MIME = 'audio/mpeg'

/** Stereo for the encoder: a mono file plays on both sides, extra channels are left out. */
export function stereo(channels: readonly Float32Array[], sampleRate: number) {
  const left = channels[0] ?? new Float32Array(0)
  return { left, right: channels[1] ?? left, sampleRate }
}

/** the longest fade the dialog offers, in seconds */
export const MAX_FADE = 10
/** the icon's side on the page, in pixels */
export const MUSIC_ICON = 64

export const defaultMusicOptions = (duration: number): MusicOptions => ({
  start: 0,
  end: duration,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  loop: true,
})

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo

/** The options in range for a piece `duration` seconds long: end after start, fades within. */
export function clampMusicOptions(o: MusicOptions, duration: number): MusicOptions {
  const start = clamp(o.start, 0, Math.max(0, duration - 0.1))
  const end = clamp(o.end, Math.min(duration, start + 0.1), duration)
  const length = end - start
  const fadeIn = clamp(o.fadeIn, 0, Math.min(MAX_FADE, length))
  const fadeOut = clamp(o.fadeOut, 0, Math.min(MAX_FADE, length - fadeIn))
  return { start, end, volume: clamp(o.volume, 0, 1), fadeIn, fadeOut, loop: !!o.loop }
}

/** Whether the samples must change: trimmed or faded (volume and loop are the clip's own). */
export function shapesSamples(o: MusicOptions, duration: number): boolean {
  return o.start > 0 || o.end < duration - 0.001 || o.fadeIn > 0 || o.fadeOut > 0
}

/** The channels cut to `start`–`end` with linear fades in and out (new arrays). */
export function shapeSamples(
  channels: readonly Float32Array[],
  sampleRate: number,
  o: Pick<MusicOptions, 'start' | 'end' | 'fadeIn' | 'fadeOut'>,
): Float32Array[] {
  const total = channels[0]?.length ?? 0
  const from = Math.min(total, Math.round(o.start * sampleRate))
  const to = Math.max(from, Math.min(total, Math.round(o.end * sampleRate)))
  const n = to - from
  const fadeIn = Math.min(n, Math.round(o.fadeIn * sampleRate))
  const fadeOut = Math.min(n - fadeIn, Math.round(o.fadeOut * sampleRate))
  return channels.map((channel) => {
    const out = channel.slice(from, to)
    for (let i = 0; i < fadeIn; i++) out[i] = out[i]! * (i / fadeIn)
    for (let i = 0; i < fadeOut; i++) out[n - 1 - i] = out[n - 1 - i]! * (i / fadeOut)
    return out
  })
}

/** The channels as an MP3 data URL, with the Music editor's encoder (loaded on use). */
export async function mp3DataUrl(channels: Float32Array[], sampleRate: number): Promise<string> {
  const { encodeAudio } = await import('@gladoffice/music/audio-encode')
  const bytes = await encodeAudio(stereo(channels, sampleRate), 'mp3')
  return `data:${MUSIC_MIME};base64,${toBase64(bytes)}`
}

/**
 * A score as the page's clip, the one render Apply and the Music tab's Save share: the
 * synthesizer's render, the options clamped to its length (whole without options), cut,
 * faded and encoded; with the trim as it was applied.
 */
export async function renderMusicClip(
  doc: MusicDoc,
  options: Pick<MusicOptions, 'start' | 'end' | 'fadeIn' | 'fadeOut'> | undefined,
  player: {
    render(doc: MusicDoc): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }>
  },
): Promise<{ src: string; mimeType: string; trim: MusicTrim }> {
  const { left, right, sampleRate } = await player.render(doc)
  const length = left.length / sampleRate
  const o = options
    ? clampMusicOptions({ ...options, volume: 1, loop: true }, length)
    : defaultMusicOptions(length)
  const src = await mp3DataUrl(shapeSamples([left, right], sampleRate, o), sampleRate)
  const { start, end, fadeIn, fadeOut } = o
  return { src, mimeType: MUSIC_MIME, trim: { start, end, fadeIn, fadeOut, length } }
}

/** What marks a clip as the page's background music, and where it came from. */
export type MusicSource = NonNullable<MediaElement['music']>

/** the `.gladmusic` file's media type, which a stored score's data URL carries */
export const GLADMUSIC_MIME = 'application/vnd.gladoffice.music+json'

/** a score's `.gladmusic` text as the document stores it (docs/spec/video.md, 1, Score snapshot) */
export const scoreDataUrl = (text: string): string =>
  bytesToDataUrl(new TextEncoder().encode(text), GLADMUSIC_MIME)

/**
 * The score of library music in a document, the one place that reads it (a page's
 * background music, a video's music clip): the score stored with the document (the
 * library's as it was when the music was added, or as edited), else the library piece it
 * came from by its id; null for an upload.
 */
export async function backgroundMusicScore(
  music: Pick<MusicSource, 'score' | 'piece'>,
): Promise<Uint8Array | null> {
  const stored = music.score ? decodeDataUrl(music.score) : null
  if (stored) return stored.bytes
  if (!music.piece) return null
  const { LibraryFiles } = await import('@gladoffice/music-library')
  return new TextEncoder().encode(await new LibraryFiles().piece(music.piece))
}

/**
 * The page's background music: an audio clip in the top right corner, looping when asked,
 * at its volume, with a Play effect with the page.
 */
export function backgroundMusicElement(opts: {
  src: string
  mimeType: string
  source: MusicSource
  options: Pick<MusicOptions, 'volume' | 'loop'>
  pageWidth: number
  page: readonly CanvasElement[]
}): MediaElement {
  const el = createMedia({
    kind: 'audio',
    src: opts.src,
    mimeType: opts.mimeType,
    name: opts.source.name,
    x: opts.pageWidth - MUSIC_ICON - 16,
    y: 16,
    width: MUSIC_ICON,
    height: MUSIC_ICON,
  })
  el.music = { ...opts.source }
  if (opts.options.loop) el.loop = true
  if (opts.options.volume < 1) el.volume = Math.max(0, opts.options.volume)
  setPlaysWithSlide(el, true, nextOrder(opts.page.filter((e) => !isBackgroundMusic(e))))
  return el
}

export const isBackgroundMusic = (el: CanvasElement): el is MediaElement =>
  el.type === 'media' && !!el.music

/** The page's elements with `music` in place of any background music it had. */
export function withBackgroundMusic(
  elements: readonly CanvasElement[],
  music: MediaElement,
): CanvasElement[] {
  return [...elements.filter((e) => !isBackgroundMusic(e)), music]
}
