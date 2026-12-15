// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GIF's options (docs/spec/viewers.md, Video › Save As GIF options): the dialog's
 * choices and start values, the limits and the size, without the writer, so the viewer and
 * the CLI read them without loading gifenc.
 */

export const GIF_WIDTHS = [240, 360, 480, 720] as const
export const GIF_RATES = [10, 12, 15, 24] as const
/** the dialog's start values, and what an AI's save and the CLI take by default */
export const GIF_START = { width: 480, fps: 15 } as const
/** beyond these a GIF grows large for little gain; the CLI refuses more */
export const GIF_MIN_WIDTH = 16
export const GIF_MAX_WIDTH = 720
export const GIF_MAX_FPS = 24

export interface GifSettings {
  /** the widest the GIF is, in px; a narrower video keeps its width */
  width: number
  fps: number
}

const within = (value: unknown, min: number, max: number, start: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : start

/** `given` as whole numbers within the limits; what is missing or not a number, the start value */
export function gifSettings(given: { width?: unknown; fps?: unknown } = {}): GifSettings {
  return {
    width: within(given.width, GIF_MIN_WIDTH, GIF_MAX_WIDTH, GIF_START.width),
    fps: within(given.fps, 1, GIF_MAX_FPS, GIF_START.fps),
  }
}

/** the GIF's size for a video of `width` × `height`: at most `maxWidth` wide, never larger */
export function gifSize(
  width: number,
  height: number,
  maxWidth: number = GIF_START.width,
): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / Math.max(1, width))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
