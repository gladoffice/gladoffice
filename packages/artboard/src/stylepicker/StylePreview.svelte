<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import { ensureDocumentFonts } from '../fonts/loader'
  import type { ArtboardDocument, Page } from '../types'
  import { pageHeight } from '../utils/pages'
  import type { PreviewLook, StylePreviewService } from './previews'

  /**
   * One page of a document with a look (design items),
   * made in the preview worker and drawn small with the canvas renderer
   * (docs/spec/editors.md, Design panel › Live previews). Until it arrives a quiet
   * placeholder holds its place.
   */
  let {
    doc,
    page,
    style,
    previews,
    width,
  }: {
    doc: ArtboardDocument
    page: number
    style: PreviewLook
    previews: StylePreviewService
    /** px, until the box has measured its own */
    width: number
  } = $props()

  /** at most this height for the width (a long web page shows its top) */
  const MAX_ASPECT = 1.25

  // drawn at the width it has (a tile in a narrow sheet is wider than asked)
  let measured = $state(0)
  const shownWidth = $derived(measured || width)
  let styled = $state.raw<Page | null>(null)
  let failed = $state(false)
  const source = $derived(doc.pages[page])
  const aspect = $derived(Math.min(MAX_ASPECT, pageHeight(doc, source) / doc.width))

  // a new object for the same look (a parent drawn again) asks nothing new
  const styleKey = $derived(JSON.stringify(style))

  $effect(() => {
    const target = doc
    const at = page
    void styleKey
    const wanted = untrack(() => style)
    const service = previews
    styled = null
    failed = false
    const request = new AbortController()
    service.apply(target, wanted, [at], request.signal).then(
      ([result]) => {
        if (!result) return void (failed = true)
        // the look's fonts: requested as the gallery's cards request theirs
        void ensureDocumentFonts({ pages: [result] }).catch(() => undefined)
        styled = result
      },
      (error: unknown) => {
        if ((error as Error)?.name !== 'AbortError') failed = true
      },
    )
    return () => request.abort()
  })
</script>

<div
  bind:clientWidth={measured}
  class="style-preview"
  style:height="{shownWidth * aspect}px"
  data-style-preview={styled ? 'ready' : failed ? 'failed' : 'loading'}
>
  {#if styled && shownWidth > 0}
    <PageThumbnail
      page={styled}
      width={doc.width}
      height={pageHeight(doc, styled)}
      targetWidth={shownWidth}
    />
  {:else if !failed}
    <div class="placeholder" aria-hidden="true"></div>
  {/if}
</div>

<style>
  .style-preview {
    position: relative;
    width: 100%;
    overflow: hidden;
    background-color: var(--color-ink-50);
  }

  .placeholder {
    position: absolute;
    inset: 0;
    animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
    background-color: var(--color-ink-100);
  }

  @keyframes pulse {
    50% {
      opacity: 0.5;
    }
  }
</style>
