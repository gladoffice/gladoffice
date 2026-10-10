<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render cover preset thumbnails without React. -->
<script lang="ts">
  import type { CoverPreset } from '@gladoffice/docs-core/editor/cover-pages'
  let { preset }: { preset: CoverPreset } = $props()
</script>

<div class="cover-thumb-page">
  {#each preset.paras as p, i (i)}
    <div
      class="cover-thumb-para"
      style:text-align={p.align ?? 'left'}
      style:margin-top={`${(p.spaceBefore ?? 0) / 130}px`}
      style:margin-bottom={`${(p.spaceAfter ?? 0) / 130}px`}
      style:margin-left={`${(p.indentLeft ?? 0) / 130}px`}
      style:margin-right={`${(p.indentRight ?? 0) / 130}px`}
      style:background-color={p.shadingFill ? `#${p.shadingFill}` : undefined}
      style:color={p.color ? `#${p.color}` : undefined}
      style:font-weight={p.bold ? 700 : undefined}
      style:font-style={p.italic ? 'italic' : undefined}
      style:font-size={p.sizeHalfPoints ? `${Math.max(3, p.sizeHalfPoints / 14)}px` : undefined}
      style:border-top={p.borders?.includes('t') ? '0.5px solid #666' : undefined}
      style:border-bottom={p.borders?.includes('b') ? '0.5px solid #666' : undefined}
      style:border-left={p.borders?.includes('l') ? '0.5px solid #666' : undefined}
      style:border-right={p.borders?.includes('r') ? '0.5px solid #666' : undefined}
    >
      {p.text ?? '\u00a0'}
    </div>
  {/each}
</div>
