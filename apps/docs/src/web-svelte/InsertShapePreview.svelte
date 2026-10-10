<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render the shared gallery's shape silhouettes without React. -->
<script lang="ts">
  import { shapePreviewBox, shapePreviewPath } from '../renderer/insert-shape-gallery'
  let { prst, size = 18 }: { prst: string; size?: number } = $props()
  const box = $derived(shapePreviewBox(prst, size))
  const d = $derived(shapePreviewPath(prst, box.w, box.h))
</script>

<svg
  width={size}
  height={size}
  viewBox={`-1 ${-1 - (size - box.h) / 2} ${size + 2} ${size + 2}`}
  aria-hidden="true"
>
  {#if d}<path
      {d}
      fill="none"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linejoin="round"
    />{/if}
</svg>
