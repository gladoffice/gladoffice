<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { peaks, type Clip } from '@gladoffice/audio-core'
  import type { AudioClip } from '../../types'
  import { clipSamples, type ClipSamples } from '../../video/preview-audio'

  /**
   * A clip's waveform (`@gladoffice/audio-core` peaks): its source decoded lazily, drawn
   * from its offset for its duration, a looped clip's source repeated; in the text colour.
   */
  let { clip, width, height }: { clip: AudioClip; width: number; height: number } = $props()

  let canvas = $state<HTMLCanvasElement>()
  let samples = $state.raw<ClipSamples | null>(null)

  $effect(() => {
    let alive = true
    void clipSamples(clip.src).then((s) => {
      if (alive) samples = s
    })
    return () => {
      alive = false
    }
  })

  /** columns a pixel: never more than the canvas a browser allows */
  const columns = $derived(Math.max(1, Math.min(4096, Math.round(width))))

  $effect(() => {
    const s = samples
    const c = canvas
    if (!s || !c) return
    const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1
    c.width = Math.round(columns * ratio)
    c.height = Math.round(height * ratio)
    const g = c.getContext('2d')
    if (!g) return
    const frames = (ms: number) => Math.round((ms * s.rate) / 1000)
    const length = s.channels[0]!.length
    const offset = Math.min(length, frames(clip.offset ?? 0))
    const total = frames(clip.duration)
    const pieces: Clip[] = []
    for (let at = 0; at < total;) {
      const part = Math.min(length - offset, total - at)
      if (part <= 0) break
      pieces.push({ source: s.channels, offset, length: part, at })
      at += part
      if (!clip.loop) break
    }
    const p = peaks(pieces, 0, Math.max(1, total), columns)
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    g.clearRect(0, 0, columns, height)
    g.fillStyle = getComputedStyle(c).color
    const mid = height / 2
    for (let i = 0; i < columns; i++) {
      const lo = p[2 * i]!
      const hi = p[2 * i + 1]!
      if (!(hi >= lo)) continue
      const top = mid - Math.min(1, hi) * mid
      const bottom = mid - Math.max(-1, lo) * mid
      g.fillRect(i, top, 1, Math.max(1, bottom - top))
    }
  })
</script>

<canvas
  bind:this={canvas}
  class="clip-wave"
  style:width="{columns}px"
  style:height="{height}px"
  aria-hidden="true"
></canvas>

<style>
  .clip-wave {
    pointer-events: none;
    display: block;
    color: var(--color-brand-600);
    opacity: 60%;
  }
</style>
