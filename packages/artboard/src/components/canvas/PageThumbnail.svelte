<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Page } from '../../types'
  import PageRenderer from './PageRenderer.svelte'
  import { provideStillMedia } from '../../media/playing.svelte'

  /** Scaled-down, read-only page preview (pages bar, gallery, export preview) */
  let {
    page,
    width,
    height,
    targetWidth,
    class: className,
    number,
  }: {
    page: Page
    width: number
    height: number
    targetWidth: number
    class?: string
    number?: number
  } = $props()

  const scale = $derived(targetWidth / width)
  // a thumbnail shows a clip's poster, never a second player
  provideStillMedia()
</script>

<!-- document content: laid out left-to-right whatever the UI direction -->
<div
  dir="ltr"
  class={className}
  style:width="{targetWidth}px"
  style:height="{height * scale}px"
  style:overflow="hidden"
  style:position="relative"
  style:pointer-events="none"
  style:user-select="none"
  aria-hidden="true"
>
  <div style:transform="scale({scale})" style:transform-origin="0 0">
    <PageRenderer {page} {width} {height} {number} />
  </div>
</div>
