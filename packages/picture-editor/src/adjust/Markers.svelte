<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The point handles under the Levels histogram (docs/spec/picture-editor.md, More
     adjustments): a triangle per value (0–255) on a 256 px strip; a drag moves the nearest. -->
<script lang="ts">
  type Kind = 'black' | 'grey' | 'white'
  let {
    values,
    kinds,
    move,
    name,
  }: {
    values: readonly number[]
    kinds: readonly Kind[]
    /** the handle `index` dragged to `value` (0–255) */
    move: (index: number, value: number) => void
    name: string
  } = $props()

  let strip = $state<SVGSVGElement>()
  let drag = -1

  function valueAt(e: PointerEvent): number {
    const rect = strip!.getBoundingClientRect()
    // the strip is 268 px: 6 px either side of the 256 values
    return Math.round(Math.max(0, Math.min(255, ((e.clientX - rect.left) / (rect.width || 268)) * 268 - 6)))
  }
  function down(e: PointerEvent) {
    const x = valueAt(e)
    // the nearest handle; on a tie the one the drag goes towards is not known yet: the last
    let best = 0
    values.forEach((v, i) => {
      if (Math.abs(v - x) <= Math.abs(values[best]! - x)) best = i
    })
    drag = best
    try {
      strip!.setPointerCapture(e.pointerId)
    } catch {
      // not an active pointer (a synthetic event)
    }
    move(drag, x)
  }
  function onmove(e: PointerEvent) {
    if (drag >= 0) move(drag, valueAt(e))
  }
  function up() {
    drag = -1
  }
</script>

<svg
  class="pe-markers"
  bind:this={strip}
  viewBox="-6 0 268 12"
  preserveAspectRatio="xMidYMin meet"
  role="presentation"
  onpointerdown={down}
  onpointermove={onmove}
  onpointerup={up}
  onpointercancel={up}
  data-pe-markers={name}
>
  {#each values as v, i (i)}
    <polygon class="pe-marker pe-marker-{kinds[i]}" points="{v},1 {v - 5},11 {v + 5},11" />
  {/each}
</svg>

<style>
  .pe-markers {
    display: block;
    width: 268px;
    height: 20px;
    margin-inline-start: -6px;
    cursor: ew-resize;
    touch-action: none;
  }
  .pe-marker {
    stroke: var(--color-text-primary);
    stroke-width: 1;
  }
  .pe-marker-black {
    fill: var(--color-text-primary);
  }
  .pe-marker-grey {
    fill: var(--border-strong);
  }
  .pe-marker-white {
    fill: var(--surface);
  }
</style>
