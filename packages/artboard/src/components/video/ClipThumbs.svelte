<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { MediaElement } from '../../types'
  import { sourceAt } from '../../video/media-clip'
  import { cachedThumb, thumbAt } from './thumbs'

  /**
   * The frames along a video clip's time bar (docs/spec/video.md, 11, Timeline): at most
   * one per 80 px, each the moment of the source shown in the middle of its slot, decoded
   * once the bar is in view (thumbs.ts) and kept.
   */
  let { el, width, length }: { el: MediaElement; width: number; length: number } = $props()

  const SLOT = 80
  const slots = $derived.by(() => {
    const n = Math.max(1, Math.min(64, Math.floor(width / SLOT)))
    return Array.from({ length: n }, (_, k) =>
      Math.round(sourceAt(el, ((k + 0.5) * length) / n).at),
    )
  })

  let node = $state<HTMLElement>()
  let seen = $state(false)
  let frames = $state<Record<number, string | null>>({})

  $effect(() => {
    if (!node || seen) return
    const watch = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        seen = true
        watch.disconnect()
      }
    })
    watch.observe(node)
    return () => watch.disconnect()
  })

  $effect(() => {
    if (!seen) return
    const src = el.src
    let live = true
    for (const at of slots) {
      const known = cachedThumb(src, at)
      if (known !== undefined) frames[at] = known
      else
        void thumbAt(src, at).then((url) => {
          if (live) frames[at] = url
        })
    }
    return () => {
      live = false
    }
  })
</script>

<div
  bind:this={node}
  class="thumbs pointer-events-none absolute inset-0 flex overflow-hidden rounded"
  aria-hidden="true"
  data-clip-thumbs
>
  {#each slots as at, k (k)}
    <div class="h-full min-w-0 flex-1">
      {#if frames[at]}
        <img src={frames[at]} alt="" class="h-full w-full object-cover" draggable="false" />
      {/if}
    </div>
  {/each}
</div>

<style>
  .thumbs {
    opacity: 0.55;
  }
</style>
