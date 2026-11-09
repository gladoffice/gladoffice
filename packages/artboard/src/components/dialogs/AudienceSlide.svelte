<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../../i18n'
  import type { ArtboardDocument } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import InkLayer from '../show/InkLayer.svelte'
  import type { ShowTools } from '../show/tools.svelte'

  /**
   * What the audience sees in its own window during presenter view: the current slide,
   * scaled to fit, on black. Keys in this window steer the talk too.
   */
  let {
    show,
    win,
    onKey,
    tools,
  }: {
    show: { doc: ArtboardDocument; index: number }
    win: Window
    onKey: (event: KeyboardEvent) => void
    /** the presenter's ink, laser and blank screen, mirrored */
    tools?: ShowTools
  } = $props()

  // the window is fixed for this component's life
  let size = $state(untrack(() => ({ w: win.innerWidth || 1280, h: win.innerHeight || 720 })))
  const page = $derived(show.doc.pages[show.index]!)
  const height = $derived(pageHeight(show.doc, page))
  const scale = $derived(Math.min(size.w / show.doc.width, size.h / height))

  /** "Press F for full screen": shown a few seconds on open and on pointer moves */
  let fullscreen = $state(untrack(() => !!win.document.fullscreenElement))
  let hint = $state(true)
  let hintTimer: ReturnType<typeof setTimeout> | undefined
  const showHint = () => {
    hint = true
    clearTimeout(hintTimer)
    hintTimer = setTimeout(() => (hint = false), 3000)
  }
  $effect(() => {
    showHint()
    const onFullscreen = () => (fullscreen = !!win.document.fullscreenElement)
    win.document.addEventListener('fullscreenchange', onFullscreen)
    win.addEventListener('pointermove', showHint)
    return () => {
      clearTimeout(hintTimer)
      win.document.removeEventListener('fullscreenchange', onFullscreen)
      win.removeEventListener('pointermove', showHint)
    }
  })

  $effect(() => {
    const onResize = () => (size = { w: win.innerWidth, h: win.innerHeight })
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'f' || e.key === 'F') void win.document.documentElement.requestFullscreen?.()
      else onKey(e)
    }
    win.addEventListener('resize', onResize)
    win.addEventListener('keydown', keys)
    return () => {
      win.removeEventListener('resize', onResize)
      win.removeEventListener('keydown', keys)
    }
  })
</script>

<div
  data-audience-slide
  data-index={show.index}
  style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:black;overflow:hidden"
>
  <div
    style:position="relative"
    style:width="{show.doc.width * scale}px"
    style:height="{height * scale}px"
  >
    <div style:transform="scale({scale})" style:transform-origin="top left">
      <PageRenderer {page} width={show.doc.width} {height} number={show.index + 1} />
    </div>
    {#if tools}<InkLayer {tools} page={page.id} width={show.doc.width} {height} />{/if}
  </div>
  {#if tools && tools.screen !== 'none'}
    <div
      data-show-screen={tools.screen}
      style="position:absolute;inset:0"
      style:background={tools.screen === 'black' ? 'black' : 'white'}
    ></div>
  {/if}
  {#if !fullscreen}
    <!-- the stylesheet is scoped to .gladoffice-artboard; chrome, so never printed -->
    <div class="gladoffice-artboard" style="display:contents">
      <div
        data-fullscreen-hint
        data-shown={hint}
        aria-hidden={!hint}
        class="pointer-events-none absolute bottom-4 end-4 rounded-full bg-scrim/75 px-3 py-1 text-xs text-on-scrim motion-safe:transition-opacity motion-safe:duration-700 print:hidden {hint
          ? 'opacity-100'
          : 'opacity-0'}"
      >
        {t('Press F for full screen')}
      </div>
    </div>
  {/if}
</div>
