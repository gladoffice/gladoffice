<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  // The guide lines of a snap while a move or resize drags (docs/spec/svg-editor.md,
  // Editing: Snapping).
  import type { SnapGuide } from '../../model/snap'

  let { guides }: { guides: SnapGuide[] } = $props()
</script>

<g class="snap-guides" pointer-events="none">
  {#each guides as guide (`${guide.axis}-${guide.position}`)}
    <line
      x1={guide.axis === 'x' ? guide.position : guide.from}
      y1={guide.axis === 'x' ? guide.from : guide.position}
      x2={guide.axis === 'x' ? guide.position : guide.to}
      y2={guide.axis === 'x' ? guide.to : guide.position}
      vector-effect="non-scaling-stroke"
    />
  {/each}
</g>
