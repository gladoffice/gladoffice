<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import type { Page } from '../../types'
  import { fillToCss } from '../../utils/fills'
  import BackgroundImageLayer from './BackgroundImageLayer.svelte'
  import ElementNode from './ElementNode.svelte'
  import GrainLayer from './GrainLayer.svelte'
  import { providePageNumber } from './pageNumber'
  import { resolvedPage } from '../../layout/render'
  import type { Resolved } from '../../layout/resolve'
  import type { FlyThroughShot } from '../../fly-through/shot'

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
    boxes,
    designWidth,
    layoutKind,
    flyThrough,
  }: {
    page: Page
    width: number
    height: number
    class?: string
    /** the page's number, for slide number fields */
    number?: number
    /**
     * resolved boxes at a preview width (`resolveLayout`, docs/spec/auto-layout.md); `width`
     * and `height` are then the preview's
     */
    boxes?: Map<string, Resolved>
    /** the design's width, for fluid display type at a preview width */
    designWidth?: number
    /** an app screen's breakpoints (docs/spec/auto-layout.md, Apps) */
    layoutKind?: 'site' | 'app'
    /** the fly-through behind the elements (docs/spec/fly-through.md, 2.3) */
    flyThrough?: FlyThroughShot
  } = $props()
  const shown = $derived(
    boxes ? resolvedPage(page, boxes, width, designWidth ?? width, layoutKind) : page,
  )
  providePageNumber(() => number)
  // set once: a `dir` attribute would be written again at every update of this box's style,
  // and Chromium then restyles every element of the page (docs/spec/editors.md, Canvas
  // performance)
  const ltr = (node: HTMLElement) => {
    node.dir = 'ltr'
  }
</script>

<!-- document content: always left-to-right, whatever the UI language -->
<div
  data-artboard-page
  {@attach ltr}
  class={className}
  style:position="relative"
  style:width="{width}px"
  style:height="{height}px"
  style:background={fillToCss(page.background)}
  style:overflow="hidden"
>
  {#if page.backgroundImage}<BackgroundImageLayer image={page.backgroundImage} />{/if}
  {#if flyThrough?.still}
    <!-- a still made beforehand (the exports): drawn at once, nothing of the fly-through loads -->
    {@const frame = flyThrough.frame ?? { width, height }}
    <img
      data-fly-through-still
      alt=""
      src={flyThrough.still}
      style="position:absolute;left:0;top:0;width:{frame.width}px;height:{frame.height}px;pointer-events:none"
    />
  {:else if flyThrough}
    {#await import('./FlyThroughBackdrop.svelte') then { default: FlyThroughBackdrop }}
      <FlyThroughBackdrop shot={flyThrough} {width} {height} />
    {/await}
  {/if}
  {#each shown.elements as el (el.id)}
    <ElementNode {el} siblings={shown.elements} />
  {/each}
  {#if page.grain}<GrainLayer grain={page.grain} />{/if}
</div>
