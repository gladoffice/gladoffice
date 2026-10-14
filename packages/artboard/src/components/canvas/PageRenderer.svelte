<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Page } from '../../types'
  import { fillToCss } from '../../utils/fills'
  import BackgroundImageLayer from './BackgroundImageLayer.svelte'
  import ElementNode from './ElementNode.svelte'
  import { providePageNumber } from './pageNumber'

  /**
   * Pure document renderer. Used identically by the live canvas, page thumbnails, the
   * template gallery, and PNG/PDF/HTML export — one source of truth for how a document looks.
   */
  let {
    page,
    width,
    height,
    class: className,
    number,
  }: {
    page: Page
    width: number
    height: number
    class?: string
    /** the page's number, for slide number fields */
    number?: number
  } = $props()
  providePageNumber(() => number)
</script>

<!-- document content: always left-to-right, whatever the UI language -->
<div
  data-artboard-page
  dir="ltr"
  class={className}
  style:position="relative"
  style:width="{width}px"
  style:height="{height}px"
  style:background={fillToCss(page.background)}
  style:overflow="hidden"
>
  {#if page.backgroundImage}<BackgroundImageLayer image={page.backgroundImage} />{/if}
  {#each page.elements as el (el.id)}
    <ElementNode {el} />
  {/each}
</div>
