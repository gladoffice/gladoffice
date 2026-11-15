<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Duration } from '@gladoffice/music-core'

  /** The translucent note under the pointer (ScoreView.svelte): a head, ledger lines, stem, flags, dot and its name. */
  let {
    g,
  }: {
    g: {
      system: number
      x: number
      top: number
      half: number
      step: number
      label: string
      dur: Duration
    }
  } = $props()
  const y = $derived(g.top + g.step * g.half)
  const rx = $derived(g.half * 1.25)
  const up = $derived(g.step >= 4)
</script>

<svg class="music-ghost" aria-hidden="true">
  {#each Array.from({ length: Math.max(0, Math.floor(-g.step / 2)) }, (_, k) => g.top - (k + 1) * 2 * g.half) as ly (ly)}
    <line x1={g.x - 4} x2={g.x + 2 * rx + 4} y1={ly} y2={ly} />
  {/each}
  {#each Array.from({ length: Math.max(0, Math.floor((g.step - 8) / 2)) }, (_, k) => g.top + (10 + 2 * k) * g.half) as ly (ly)}
    <line x1={g.x - 4} x2={g.x + 2 * rx + 4} y1={ly} y2={ly} />
  {/each}
  <ellipse
    cx={g.x + rx}
    cy={y}
    {rx}
    ry={g.half * 0.85}
    transform="rotate(-20 {g.x + rx} {y})"
    class:hollow={g.dur.base <= 2}
  />
  {#if g.dur.base > 1}
    <line
      x1={up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
      x2={up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
      y1={y}
      y2={up ? y - 7 * g.half : y + 7 * g.half}
    />
    {#each Array.from({ length: Math.max(0, Math.log2(g.dur.base) - 2) }, (_, k) => k) as k (k)}
      {@const sx = up ? g.x + 2 * rx - 0.6 : g.x + 0.6}
      {@const sy = up ? y - 7 * g.half + k * 1.6 * g.half : y + 7 * g.half - k * 1.6 * g.half}
      <path
        class="flag"
        d="M{sx} {sy} q {g.half * 1.6} {up ? g.half * 1.4 : -g.half * 1.4} {g.half * 1.2} {up
          ? g.half * 3.2
          : -g.half * 3.2}"
      />
    {/each}
  {/if}
  {#if g.dur.dots}
    <circle cx={g.x + 2 * rx + 5} cy={y - (g.step % 2 === 0 ? g.half : 0)} r="1.8" />
  {/if}
  <text x={g.x + 2 * rx + (g.dur.dots ? 11 : 6)} y={y - g.half * 1.2}>{g.label}</text>
</svg>
