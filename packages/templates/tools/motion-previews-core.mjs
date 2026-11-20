// SPDX-License-Identifier: MIT
/**
 * The pure half of `motion-previews.mjs` (packages/templates/README.md, Motion previews): how
 * a frame is scored, which moment a film's poster shows when its plan names none, how the
 * clip's end blends back into its first frame, and the ffmpeg arguments. No file or process
 * access, so the tests run it on made-up frames.
 */

/** the clip's length, ms */
export const CLIP_MS = 3000
/** the clip's frame rate (owner decision, 2026-11-20: 15 fps looked choppy) */
export const CLIP_FPS = 30
/** the clip's long side, px (owner decision, 2026-11-20) */
export const CLIP_LONG = 360
/** the poster's long side, px: sharp in a 340 px card at twice the pixels */
export const POSTER_LONG = 640
/** the long side frames are scored at, px */
export const SCORE_LONG = 160
/** how often the automatic pick looks at the film, ms */
export const SCORE_STEP = 500
/** the frames at the clip's end that blend back into its first frame (a seamless loop) */
export const LOOP_BLEND = 5

/** `--scale` for a template `width` × `height` drawn at a long side of `long` px */
export const scaleFor = (width, height, long) => long / Math.max(width, height)

/**
 * A frame's numbers from its RGBA pixels: `detail`, the mean brightness step between
 * neighbouring pixels (text, shapes and pictures on screen), and `coverage`, the share of
 * pixels unlike the frame's most common colour (how much is on the ground).
 */
export function frameStats({ width, height, data }) {
  const counts = new Map()
  let detail = 0
  const luma = (i) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      // a coarse colour key: 32 levels a channel
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)
      counts.set(key, (counts.get(key) ?? 0) + 1)
      if (x + 1 < width) detail += Math.abs(luma(i) - luma(i + 4))
      if (y + 1 < height) detail += Math.abs(luma(i) - luma(i + width * 4))
    }
  const pixels = width * height
  const ground = Math.max(...counts.values())
  return { detail: detail / (2 * pixels), coverage: 1 - ground / pixels }
}

/** the mean brightness change between two frames of the same size, per pixel (0–255) */
export function frameDiff(a, b) {
  let sum = 0
  for (let i = 0; i < a.data.length; i += 4)
    sum +=
      (Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2])) /
      3
  return sum / (a.data.length / 4)
}

/**
 * The automatic poster moment of a film `length` ms long from frames every SCORE_STEP ms
 * (`stats[i]` at `times[i]`, `diffs[i]` the change from frame i to i + 1). A good poster is
 * full (detail and coverage), settled (little change into the next frame and from the one
 * before: nothing mid-entrance, not inside a transition) and neither the opening nor the
 * closing frame; its clip, the next CLIP_MS, should stay full too. Returns the moment and
 * the best `count` candidates at least 1.5 s apart, best first, each with its score.
 */
export function pickMoment(stats, diffs, times, length, count = 8) {
  const n = stats.length
  if (!n) return { t: 0, candidates: [] }
  const maxDetail = Math.max(...stats.map((s) => s.detail), 1e-9)
  const full = stats.map((s) => (s.detail / maxDetail) * (0.4 + 0.6 * s.coverage))
  const scored = []
  for (let i = 0; i < n; i++) {
    const t = times[i]
    // the opening second and the last clip length are never the poster
    if (n > 4 && (t < 1000 || t > length - CLIP_MS)) continue
    const before = i > 0 ? diffs[i - 1] : 0
    const after = i < n - 1 ? diffs[i] : 0
    const unsettled = Math.min(1, (before + 2 * after) / 3 / 12)
    const window = []
    for (let j = i; j < n && times[j] < t + CLIP_MS; j++) window.push(full[j])
    const clip = window.reduce((a, b) => a + b, 0) / window.length
    scored.push({ t, score: full[i] * (1 - 0.7 * unsettled) * 0.6 + clip * 0.4 })
  }
  if (!scored.length) return { t: times[0], candidates: [{ t: times[0], score: 0 }] }
  scored.sort((a, b) => b.score - a.score || a.t - b.t)
  const candidates = []
  for (const c of scored) {
    if (candidates.every((k) => Math.abs(k.t - c.t) >= 1500)) candidates.push(c)
    if (candidates.length === count) break
  }
  return { t: candidates[0].t, candidates }
}

/** where the clip starts: at the poster's moment, earlier only when the film ends first */
export const clipStart = (t, length) => Math.max(0, Math.min(t, length - CLIP_MS))

/**
 * The clip's last LOOP_BLEND frames faded into its first one, so the loop returns to the
 * poster without a jump: frame k of the tail takes (k + 1) / (LOOP_BLEND + 1) of the first.
 * Changes `frames` (RGBA buffers of one size) in place.
 */
export function blendLoop(frames) {
  const first = frames[0]
  const tail = Math.min(LOOP_BLEND, frames.length - 1)
  for (let k = 0; k < tail; k++) {
    const frame = frames[frames.length - tail + k]
    const a = (k + 1) / (tail + 1)
    for (let i = 0; i < frame.length; i++) frame[i] = Math.round(frame[i] * (1 - a) + first[i] * a)
  }
  return frames
}

/** ffmpeg's arguments for the clip from numbered PNGs (`pattern`, e.g. dir/%03d.png) */
export const clipArgs = (pattern, out) => [
  '-v', 'error', '-y',
  '-framerate', String(CLIP_FPS), '-i', pattern,
  '-an',
  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
  '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '23',
  '-pix_fmt', 'yuv420p', '-profile:v', 'high',
  '-g', String(CLIP_FPS * 3), '-movflags', '+faststart',
  out,
]

/** ffmpeg's arguments for the poster WebP from its PNG */
export const posterArgs = (png, out) => [
  '-v', 'error', '-y', '-i', png,
  '-c:v', 'libwebp', '-quality', '80', '-compression_level', '6',
  out,
]
