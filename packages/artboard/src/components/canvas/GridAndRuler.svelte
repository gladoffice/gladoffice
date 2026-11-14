<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { PX_PER_INCH } from '../../utils/pages'
  import { ui } from '../uiState.svelte'

  /**
   * View › Ruler and Gridlines (docs/spec/editors.md, Slides rail and views): rulers in
   * inches along the top and the left of the page (zero at its centre, as PowerPoint),
   * and a half-inch grid over the page. Neither prints nor exports.
   */
  let { height }: { height: number } = $props()

  const z = $derived(editor.zoom)
  const W = $derived(editor.doc.width)
  const ticks = (length: number) => {
    const half = length / 2 / PX_PER_INCH
    const out: { at: number; label: string | null; major: boolean }[] = []
    for (let i = -Math.floor(half * 8); i <= Math.floor(half * 8); i++) {
      const inch = i / 8
      out.push({
        at: length / 2 + inch * PX_PER_INCH,
        label: i % 8 === 0 ? String(Math.abs(inch)) : null,
        major: i % 4 === 0,
      })
    }
    return out
  }
</script>

{#if ui.gridlines}
  <!-- the half-inch grid, over the page in page px -->
  <svg data-gridlines aria-hidden="true" class="gridlines" width={W} {height}>
    <defs>
      <pattern
        id="artboard-grid"
        width={PX_PER_INCH / 2}
        height={PX_PER_INCH / 2}
        patternUnits="userSpaceOnUse"
        x={(W / 2) % (PX_PER_INCH / 2)}
        y={(height / 2) % (PX_PER_INCH / 2)}
      >
        <path
          d="M {PX_PER_INCH / 2} 0 L 0 0 0 {PX_PER_INCH / 2}"
          fill="none"
          stroke="currentColor"
          stroke-width={1 / z}
          stroke-dasharray="{2 / z} {4 / z}"
        />
      </pattern>
    </defs>
    <rect width={W} {height} fill="url(#artboard-grid)" />
  </svg>
{/if}

{#if ui.ruler}
  <!-- rulers just outside the page, drawn at screen size -->
  <div data-ruler class="ruler-top" style:top="{-22 / z}px" style:width="{W}px">
    <svg width={W} height={20 / z} class="ruler-svg">
      {#each ticks(W) as tick (tick.at)}
        <line
          x1={tick.at}
          x2={tick.at}
          y1={(tick.label !== null ? 6 : tick.major ? 11 : 15) / z}
          y2={20 / z}
          stroke="currentColor"
          stroke-width={1 / z}
          class="tick"
        />
        {#if tick.label !== null}
          <text x={tick.at + 3 / z} y={10 / z} font-size={10 / z} class="tick-label"
            >{tick.label}</text
          >
        {/if}
      {/each}
    </svg>
  </div>
  <div class="ruler-side" style:left="{-22 / z}px" style:height="{height}px">
    <svg width={20 / z} {height} class="ruler-svg">
      {#each ticks(height) as tick (tick.at)}
        <line
          y1={tick.at}
          y2={tick.at}
          x1={(tick.label !== null ? 6 : tick.major ? 11 : 15) / z}
          x2={20 / z}
          stroke="currentColor"
          stroke-width={1 / z}
          class="tick"
        />
        {#if tick.label !== null}
          <text x={2 / z} y={tick.at - 3 / z} font-size={10 / z} class="tick-label"
            >{tick.label}</text
          >
        {/if}
      {/each}
    </svg>
  </div>
{/if}

<style>
  .gridlines {
    pointer-events: none;
    position: absolute;
    top: 0;
    left: 0;
    color: var(--color-ink-400);
  }

  .ruler-top {
    pointer-events: none;
    position: absolute;
    left: 0;
  }

  .ruler-svg {
    display: block;
    overflow: visible;
  }

  .tick {
    color: var(--color-ink-400);
  }

  .tick-label {
    fill: var(--color-ink-500);
  }

  .ruler-side {
    pointer-events: none;
    position: absolute;
    top: 0;
  }
</style>
