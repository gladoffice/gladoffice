<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Page } from '../../types'
  import PageRenderer from './PageRenderer.svelte'
  import { provideStillMedia } from '../../media/playing.svelte'
  import { pageAbove } from '../../utils/geometry'
  import { untrack } from 'svelte'
  import { whenIdle } from './frameBatch'

  /** Scaled-down, read-only page preview (pages bar, gallery, export preview) */
  let {
    page,
    width,
    height,
    targetWidth,
    class: className,
    number,
    defer = false,
  }: {
    page: Page
    width: number
    height: number
    targetWidth: number
    class?: string
    number?: number
    /** drawn when the page is idle (the editor's pages bar and template tiles) */
    defer?: boolean
  } = $props()

  const scale = $derived(targetWidth / width)
  // it clips at `height`: what lies below is never drawn
  const shown = $derived(pageAbove(page, height))
  let ready = $state(untrack(() => !defer))
  $effect(() => {
    if (!ready) return whenIdle(() => (ready = true))
  })
  // a thumbnail shows a clip's poster, never a second player
  provideStillMedia()
  // set once: a `dir` attribute would be written again at every update of this box's style,
  // and Chromium then restyles every element of the page (docs/spec/editors.md, Canvas
  // performance)
  const ltr = (node: HTMLElement) => {
    node.dir = 'ltr'
  }
</script>

<!-- document content: laid out left-to-right whatever the UI direction -->
<div
  {@attach ltr}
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
    {#if ready}<PageRenderer page={shown} {width} {height} {number} />{/if}
  </div>
</div>
