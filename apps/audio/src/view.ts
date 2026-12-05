// SPDX-License-Identifier: Apache-2.0
/** The timeline's arithmetic (docs/spec/audio.md, Editor): kept apart from the canvases. */
import { peaks, type Track } from '@gladoffice/audio-core'

/**
 * The waveform as [top, height] per column, silence a 1 px zero line. A track without clips
 * draws nothing, so its hint sits on no line (docs/spec/audio.md, Where am I).
 */
export function waveBars(
  track: Track,
  scroll: number,
  zoom: number,
  columns: number,
  tall: number,
): Float32Array {
  if (!track.clips.length) return new Float32Array(0)
  const p = peaks(track.clips, scroll, scroll + columns * zoom, columns)
  const middle = tall / 2
  const out = new Float32Array(columns * 2)
  for (let x = 0; x < columns; x++) {
    const top = middle - p[2 * x + 1]! * middle
    out[2 * x] = top
    out[2 * x + 1] = Math.max(1, middle - p[2 * x]! * middle - top)
  }
  return out
}

/** where the track's clips meet, as x in the view (Split shows there) */
export function clipEdges(track: Track, scroll: number, zoom: number, width: number): number[] {
  return track.clips
    .map((clip) => Math.round((clip.at - scroll) / zoom))
    .filter((x) => x > 0 && x < width)
}

/** hours, minutes, seconds and milliseconds from a whole number of milliseconds */
function parts(seconds: number) {
  const ms = Math.round(seconds * 1000)
  return {
    h: Math.floor(ms / 3_600_000),
    m: Math.floor(ms / 60_000) % 60,
    s: Math.floor(ms / 1000) % 60,
    ms: ms % 1000,
  }
}

const two = (n: number) => String(n).padStart(2, '0')

/** "m:ss" under an hour, "h:mm:ss" from one */
function hms(h: number, m: number, s: number): string {
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}

/** the transport's time: "1:05.250", "1:00:00.000" */
export function clock(seconds: number): string {
  const { h, m, s, ms } = parts(seconds)
  return `${hms(h, m, s)}.${String(ms).padStart(3, '0')}`
}

/** a range's length in seconds, "0.250" ("0,250" in German): the end less the start as
 *  `clock` shows them, both rounded to the millisecond, in the UI language's number format */
export function seconds(from: number, to: number, lang: string): string {
  const ms = Math.round(to * 1000) - Math.round(from * 1000)
  return new Intl.NumberFormat(lang, { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(
    ms / 1000,
  )
}

/** a ruler tick: "0:00.5", "0:02", "1:00:00" */
export function rulerLabel(seconds: number): string {
  const { h, m, s, ms } = parts(seconds)
  const fraction = ms ? `.${String(ms).padStart(3, '0').replace(/0+$/, '')}` : ''
  return `${hms(h, m, s)}${fraction}`
}

/** frames a pixel that fit the sound (or ten seconds of an empty one) in the width */
export function fitZoom(length: number, rate: number, width: number): number {
  return Math.max(1, Math.ceil((length || rate * 10) / Math.max(1, width)))
}
