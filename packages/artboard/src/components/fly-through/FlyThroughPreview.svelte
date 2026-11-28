<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import { flyThroughOf } from '../../fly-through/edit'
  import type { PlaneShot } from '../../fly-through/kind'
  import { loadFlyThroughKindWithArt as loadFlyThroughKind } from '../../fly-through/load-art'
  import { playFlyThroughMove } from '../../fly-through/play'
  import { flyThroughTrack } from '../../fly-through/track'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { currentStop, flyThroughFrame, flyThroughTarget, flyThroughView } from './state.svelte'

  /**
   * Preview transition (docs/spec/fly-through.md, 2.4 and 4.5): the move from the stop on
   * show to the next, played over the canvas with the kind's layer and the stops' pages laid
   * out by `planes` (a website's page scrolls from section to section instead), then the
   * canvas comes back. Escape aborts `controller`; reduced motion makes it a cut.
   */
  let props: { controller: AbortController } = $props()
  // the preview it was started with: the prop is gone once Escape or the end clears it
  const controller = untrack(() => props.controller)

  // the document as it was when the preview started: an edit meanwhile does not restart it
  const doc = untrack(() => editor.doc)
  const pageId = untrack(() => editor.page.id)
  const target = flyThroughTarget(doc, pageId)
  const flyThrough = flyThroughOf(doc, target)
  const { stops, index: from } = currentStop(doc, pageId)
  const to = Math.min(from + 1, stops.length - 1)
  const frame = flyThroughFrame(doc)
  const track = flyThrough ? flyThroughTrack(flyThrough, stops, frame) : null
  const site = target.page !== undefined
  const sitePage = site ? doc.pages.find((p) => p.id === target.page) : undefined

  /** a website page's sections' tops, as scroll positions within the page's scroll range */
  const tops = (() => {
    if (!sitePage) return []
    const range = Math.max(0, pageHeight(doc, sitePage) - frame.height)
    return stops.map(({ id }) => {
      const el = sitePage.elements.find((e) => e.id === id)
      return Math.min(range, Math.max(0, el?.y ?? 0))
    })
  })()

  let host = $state<HTMLElement>()
  let boxWidth = $state(0)
  let boxHeight = $state(0)
  let shots = $state.raw<PlaneShot[]>([{ index: from, transform: 'none', opacity: 1, z: 1 }])
  let t = $state(from)

  const scale = $derived(
    boxWidth && boxHeight ? Math.min(boxWidth / frame.width, boxHeight / frame.height) * 0.94 : 1,
  )
  const scroll = $derived.by(() => {
    const a = Math.floor(t)
    const b = Math.min(a + 1, tops.length - 1)
    return (tops[a] ?? 0) + ((tops[b] ?? 0) - (tops[a] ?? 0)) * (t - a)
  })

  const pageOf = (index: number): { page: Page; number: number } | undefined => {
    const id = stops[index]?.id
    const at = doc.pages.findIndex((p) => p.id === id)
    return at < 0 ? undefined : { page: doc.pages[at]!, number: at + 1 }
  }

  const finish = () => {
    if (flyThroughView.previewing === controller) flyThroughView.previewing = null
  }

  onMount(() => {
    if (!flyThrough || !track || !host || to === from) return finish()
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let layer: { destroy(): void } | undefined
    void (async () => {
      const kind = await loadFlyThroughKind(flyThrough.kind)
      if (controller.signal.aborted) return finish()
      const shown = kind.mount(host!, flyThrough, track, {
        ...frame,
        mode: 'show',
        reduced,
        light: false,
      })
      layer = shown
      await shown.ready
      await playFlyThroughMove({
        track,
        kind,
        layer: shown,
        from,
        to,
        reduced,
        signal: controller.signal,
        onPlanes(next, now) {
          shots = next
          t = now
        },
      })
      finish()
    })()
    return () => layer?.destroy()
  })
</script>

<div
  class="preview"
  data-fly-through-preview
  bind:clientWidth={boxWidth}
  bind:clientHeight={boxHeight}
>
  <div
    class="frame"
    style:width="{frame.width}px"
    style:height="{frame.height}px"
    style:transform="translate(-50%, -50%) scale({scale})"
  >
    <div class="layer" bind:this={host}></div>
    {#if sitePage}
      <div class="plane" style:transform="translateY({-scroll}px)">
        <PageRenderer
          page={sitePage}
          width={frame.width}
          height={pageHeight(doc, sitePage)}
          number={doc.pages.indexOf(sitePage) + 1}
        />
      </div>
    {:else}
      {#each shots as shot (shot.index)}
        {@const shown = pageOf(shot.index)}
        {#if shown}
          <div
            class="plane"
            data-fly-through-plane={shot.index}
            style:transform={shot.transform}
            style:opacity={shot.opacity}
            style:z-index={shot.z}
          >
            <PageRenderer
              page={shown.page}
              width={frame.width}
              height={frame.height}
              number={shown.number}
            />
          </div>
        {/if}
      {/each}
    {/if}
  </div>
</div>

<style>
  .preview {
    position: absolute;
    inset: 0;
    z-index: 2;
    overflow: hidden;
    background-color: var(--color-ink-50);
  }

  .frame {
    position: absolute;
    left: 50%;
    top: 50%;
    overflow: hidden;
    transform-origin: center;
    box-shadow: var(--ab-shadow-menu);
  }

  .layer,
  .plane {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .layer {
    z-index: 0;
  }
</style>
