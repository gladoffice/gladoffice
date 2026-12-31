<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Layer from '@gladoffice/annotate/AnnotateLayer.svelte'
  import type { Point } from '@gladoffice/annotate/payload'
  import { editor } from '../store/editorStore.svelte'
  import { preview } from '../components/responsive/preview.svelte'

  /** The marks for the AI over the canvas, following its zoom and pan. */
  let { toPagePoint }: { toPagePoint: (clientX: number, clientY: number) => Point } = $props()
</script>

<Layer
  pageId={editor.page.id}
  width={preview.active ? preview.width : undefined}
  zoom={editor.zoom}
  {toPagePoint}
  toScreen={(p) => ({
    x: editor.pan.x + p.x * editor.zoom,
    y: editor.pan.y + p.y * editor.zoom,
  })}
/>
