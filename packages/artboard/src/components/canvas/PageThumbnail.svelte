<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import type { Page } from '../../types'
  import PageRenderer from './PageRenderer.svelte'
  import type { FlyThroughShot } from '../../fly-through/shot'
  import { provideSlotHints, provideStillMedia } from '../../media/playing.svelte'
  import { pageAbove } from '../../utils/geometry'
  import { flushSync, untrack } from 'svelte'
  import { inView } from '@gladoffice/ui/in-view'
  import { whenIdleSlices } from './frameBatch'
  import { countElements, firstElements, sliceDrawer } from './slices'

  /** Scaled-down, read-only page preview (pages bar, gallery, export preview) */
  let {
    page,
    width,
    height,
    targetWidth,
    class: className,
    number,
    defer = false,
    hints = false,
    flyThrough,
  }: {
    page: Page
    width: number
    height: number
    targetWidth: number
    class?: string
    number?: number
    /**
     * drawn once near the screen, a few elements per idle period, and shown when whole (the
     * editor's pages bar and template tiles; docs/spec/editors.md, Canvas performance)
     */
    defer?: boolean
    /** an empty slot keeps its icon and label (the template preview's page; video.md, 11) */
    hints?: boolean
    /** the fly-through behind the page, a light still (docs/spec/fly-through.md, 2.3) */
    flyThrough?: FlyThroughShot
  } = $props()

  const scale = $derived(targetWidth / width)
  // it clips at `height`: what lies below is never drawn
  const shown = $derived(pageAbove(page, height))
  /** how many elements are drawn so far (`firstElements`); Infinity: the whole page */
  let drawn = $state(untrack(() => (defer ? 0 : Infinity)))
  let near = $state(untrack(() => !defer || typeof IntersectionObserver === 'undefined'))
  const total = $derived(countElements(shown.elements))
  const drawnPage = $derived(
    drawn === Infinity || drawn >= total
      ? shown
      : { ...shown, elements: firstElements(shown.elements, drawn) },
  )
  $effect(() => {
    if (!near || untrack(() => drawn) === Infinity) return
    return whenIdleSlices(
      sliceDrawer(
        () => total,
        (n) => {
          drawn = n >= total ? Infinity : n
          flushSync()
        },
      ),
    )
  })
  // a thumbnail shows a clip's poster, never a second player
  provideStillMedia()
  if (untrack(() => hints)) provideSlotHints()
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
  {@attach defer && !near ? inView(() => (near = true), { rootMargin: '200px' }) : undefined}
  class={className}
  style:width="{targetWidth}px"
  style:height="{height * scale}px"
  style:overflow="hidden"
  style:position="relative"
  style:pointer-events="none"
  style:user-select="none"
  aria-hidden="true"
>
  <!-- a layout boundary (a block, not a flex item): drawing it lays out only the thumbnail -->
  <div
    style:transform="scale({scale})"
    style:transform-origin="0 0"
    style:width="{width}px"
    style:height="{height}px"
    style:contain="strict"
    style:visibility={drawn === Infinity ? undefined : 'hidden'}
  >
    {#if drawn > 0}<PageRenderer page={drawnPage} {width} {height} {number} {flyThrough} />{/if}
  </div>
</div>
