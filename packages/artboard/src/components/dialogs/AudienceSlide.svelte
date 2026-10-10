<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { ArtboardDocument } from '../../types'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'

  /**
   * What the audience sees in its own window during presenter view: the current slide,
   * scaled to fit, on black. Keys in this window steer the talk too.
   */
  let {
    show,
    win,
    onKey,
  }: {
    show: { doc: ArtboardDocument; index: number }
    win: Window
    onKey: (event: KeyboardEvent) => void
  } = $props()

  // the window is fixed for this component's life
  let size = $state(untrack(() => ({ w: win.innerWidth || 1280, h: win.innerHeight || 720 })))
  const page = $derived(show.doc.pages[show.index]!)
  const height = $derived(pageHeight(show.doc, page))
  const scale = $derived(Math.min(size.w / show.doc.width, size.h / height))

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
  <div style:width="{show.doc.width * scale}px" style:height="{height * scale}px">
    <div style:transform="scale({scale})" style:transform-origin="top left">
      <PageRenderer {page} width={show.doc.width} {height} number={show.index + 1} />
    </div>
  </div>
</div>
