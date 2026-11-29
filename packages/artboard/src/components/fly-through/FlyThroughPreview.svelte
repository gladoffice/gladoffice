<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page } from '../../types'
  import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
  import { documentSeed } from '../../animation/random'
  import { policyMotionLevel } from '../../animation/reduce'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { fillToCss } from '../../utils/fills'
  import { pageHeight } from '../../utils/pages'
  import { moveDuration } from '../../fly-through/driver'
  import { isVideo, sceneLength } from '../../video/model'
  import { flyThroughOf } from '../../fly-through/edit'
  import type { PlaneShot } from '../../fly-through/kind'
  import { loadFlyThroughStack } from '../../fly-through/load-art'
  import { slidesOf } from '../../fly-through/slides'
  import { revealAt, revealPage } from '../../fly-through/reveal'
  import { playFlyThroughMove } from '../../fly-through/play'
  import { flyThroughTrack, type Track } from '../../fly-through/track'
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
  const slides = slidesOf(flyThrough)
  const { stops, index: from } = currentStop(doc, pageId)
  const to = Math.min(from + 1, stops.length - 1)
  const frame = flyThroughFrame(doc)
  const track = flyThrough ? flyThroughTrack(flyThrough, stops, frame) : null
  const site = target.page !== undefined
  const video = isVideo(doc)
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
  let planeTrack = $state.raw<Track>()
  let entering = $state(false)
  let animation = $state<string>()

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

  const flatPage = $derived(slides === 'flat' && !site ? pageOf(entering ? to : from) : undefined)
  const leaving = $derived(video && entering && animation ? pageOf(from) : undefined)

  const background = $derived(
    slides === 'scene' ? undefined : (sitePage ?? flatPage?.page ?? pageOf(Math.round(t))?.page),
  )

  const finish = () => {
    if (flyThroughView.previewing === controller) flyThroughView.previewing = null
  }

  onMount(() => {
    if (!flyThrough || !track || !host || to === from) return finish()
    const reduced =
      slides === 'flat'
        ? policyMotionLevel(doc.motion?.policy) !== 'full'
        : typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    let layer: { destroy(): void } | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    void (async () => {
      const kind = await loadFlyThroughStack(flyThrough.kind, slides)
      if (controller.signal.aborted) return finish()
      const shown = kind.mount(host!, flyThrough, track, {
        ...frame,
        mode: 'show',
        reduced,
        light: false,
      })
      layer = shown
      await shown.ready
      if (controller.signal.aborted) return finish()
      const next = slides === 'flat' && !site ? pageOf(to)?.page : undefined
      const tr = !reduced ? next?.transition : undefined
      const videoDuration =
        video && next
          ? Math.min(sceneLength(next), tr?.duration || moveDuration(track, from, to))
          : undefined
      if (tr && tr.duration > 0) {
        animation = transitionAnimation(
          tr.effect,
          videoDuration ?? tr.duration,
          'full',
          `${documentSeed(doc)}:${next?.id}`,
          tr.params,
        )
      }
      entering = true
      const duration =
        tr && videoDuration === undefined
          ? new Promise<void>((resolve) => {
              timer = setTimeout(resolve, tr.duration)
            })
          : undefined
      const move = playFlyThroughMove({
        track,
        kind,
        layer: shown,
        from,
        to,
        reduced,
        duration: videoDuration,
        signal: controller.signal,
        onPlanes(next, now, view) {
          planeTrack = view
          shots = next
          t = now
        },
      })
      await Promise.all([move, duration])
      finish()
    })()
    return () => {
      clearTimeout(timer)
      layer?.destroy()
    }
  })
</script>

<svelte:head>
  {#if slides === 'flat' && !site}
    {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
  {/if}
</svelte:head>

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
    style:background={background ? fillToCss(background.background) : undefined}
  >
    <div class="layer" bind:this={host}></div>
    {#if sitePage}
      <div class="plane" style:transform="translateY({-scroll}px)">
        <PageRenderer
          page={slides === 'scene'
            ? sitePage
            : { ...sitePage, background: 'transparent', backgroundImage: undefined }}
          width={frame.width}
          height={pageHeight(doc, sitePage)}
          number={doc.pages.indexOf(sitePage) + 1}
        />
      </div>
    {:else if flatPage}
      {#if leaving}
        <div class="plane">
          <PageRenderer
            page={{ ...leaving.page, background: 'transparent', backgroundImage: undefined }}
            width={frame.width}
            height={frame.height}
            number={leaving.number}
          />
        </div>
      {/if}
      {#key flatPage.page.id}
        <div class="plane" style:animation>
          <PageRenderer
            page={{ ...flatPage.page, background: 'transparent', backgroundImage: undefined }}
            width={frame.width}
            height={frame.height}
            number={flatPage.number}
          />
        </div>
      {/key}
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
              page={slides === 'canvas'
                ? {
                    ...revealPage(shown.page, planeTrack ? revealAt(planeTrack, t, shot.index) : 1),
                    background: 'transparent',
                    backgroundImage: undefined,
                  }
                : shown.page}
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
