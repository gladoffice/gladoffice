<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  /**
   * The motion paths (svg-bones.md, Onion skin and motion paths): where the selected bone's tip
   * and each selected layer travel over the animation, with a dot at each keyframe time. Over
   * the artwork, in screen-sized strokes; no pointer events; never in the document or an export.
   */
  import { onDestroy } from 'svelte'
  import { getEditor } from '../store/editor.svelte'
  import { motionPaths, releaseOverlaySamples } from './sampling'

  let { zoom }: { zoom: number } = $props()

  // turned off: its samples go too (the onion skin, if on, samples again)
  onDestroy(releaseOverlaySamples)

  const editor = getEditor()

  const paths = $derived(
    motionPaths(editor.document.project, {
      boneId: editor.selection.selectedBoneId,
      nodeIds: editor.selection.selectedIds,
    }),
  )
  const points = (list: { x: number; y: number }[]) =>
    list.map((point) => `${point.x},${point.y}`).join(' ')
</script>

<g class="motion-paths" pointer-events="none" aria-hidden="true">
  {#each paths as path (path.key)}
    {@const line = points(path.points)}
    <g class="motion-path" data-motion-path={path.key}>
      <polyline class="motion-path-halo" points={line} vector-effect="non-scaling-stroke" />
      <polyline class="motion-path-line" points={line} vector-effect="non-scaling-stroke" />
      {#each path.keys as key, index (index)}
        <circle
          class="motion-path-key"
          cx={key.x}
          cy={key.y}
          r={3.5 / zoom}
          vector-effect="non-scaling-stroke"
        />
      {/each}
    </g>
  {/each}
</g>

<style>
  /* the colours are the editor's theme tokens (styles/theme.css) */
  .motion-path-halo,
  .motion-path-line {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .motion-path-halo {
    stroke: var(--svg-handle);
    stroke-opacity: 0.8;
    stroke-width: 3.5;
  }

  .motion-path-line {
    stroke: var(--svg-motion-path);
    stroke-width: 1.5;
  }

  .motion-path-key {
    fill: var(--svg-motion-path);
    stroke: var(--svg-handle);
    stroke-width: 1.25;
  }
</style>
