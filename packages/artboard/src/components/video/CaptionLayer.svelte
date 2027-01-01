<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { LineMeasurer } from '../../keep/fit'
  import type { ArtboardDocument } from '../../types'
  import { captionMeasurer, captionPage } from '../../export/video/captions'
  import { captionAt, captionStyle } from '../../video/captions'
  import { readTime, wordsRead } from '../../video/caption-words'
  import PageRenderer from '../canvas/PageRenderer.svelte'

  /**
   * The caption over the preview stage (docs/spec/video.md, 10): the cue at `time` on the
   * video's clock, laid out for the frame and drawn by the canvas renderer, as the video
   * export pictures it; above the scenes and their transitions, never animated.
   */
  let { doc, time, scale }: { doc: ArtboardDocument; time: number; scale: number } = $props()

  /** Pretext with the caption's face, once it is there (the estimate until then) */
  let measurer = $state.raw<LineMeasurer | undefined>(undefined)
  const font = $derived(doc.captions?.cues.length ? captionStyle(doc).font : null)
  $effect(() => {
    if (!font) return
    let live = true
    untrack(() =>
      captionMeasurer(doc).then((m) => {
        if (live) measurer = m
      }),
    )
    return () => {
      live = false
    }
  })

  /**
   * the cue showing (the same object while it shows) and its words spoken (a word-timed cue),
   * so the page is made once a cue and word, not once a frame
   */
  const cue = $derived(captionAt(doc, time))
  const read = $derived(cue?.words?.length ? wordsRead(cue, time) : 0)
  const page = $derived(cue ? captionPage(doc, readTime(cue, read), measurer) : null)
</script>

{#if page}
  <div
    class="caption-layer"
    style:width="{doc.width * scale}px"
    style:height="{doc.height * scale}px"
    data-preview-caption
  >
    <div style:transform="scale({scale})" style:transform-origin="0 0">
      <PageRenderer {page} width={doc.width} height={doc.height} />
    </div>
  </div>
{/if}

<style>
  .caption-layer {
    direction: ltr;
    pointer-events: none;
    position: absolute;
    top: 0;
    left: 0;
  }
</style>
