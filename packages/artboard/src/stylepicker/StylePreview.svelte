<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import { ensureDocumentFonts } from '../fonts/loader'
  import type { ArtboardDocument, Page } from '../types'
  import { pageHeight } from '../utils/pages'
  import type { PreviewLook, StylePreviewService } from './previews'

  /**
   * One page of a document with a look (design items, or the gallery's whole style),
   * made in the preview worker and drawn small with the canvas renderer
   * (docs/spec/editors.md, Design panel › Live previews). Until it arrives a quiet
   * placeholder holds its place; if it fails, `fallback`.
   */
  let {
    doc,
    page,
    style,
    previews,
    width,
    maxAspect = 1.25,
    fallback,
  }: {
    doc: ArtboardDocument
    page: number
    style: PreviewLook
    previews: StylePreviewService
    /** px, until the box has measured its own */
    width: number
    /** at most this height for the width (a long web page shows its top) */
    maxAspect?: number
    fallback?: Snippet
  } = $props()

  // drawn at the width it has (a tile in a narrow sheet is wider than asked)
  let measured = $state(0)
  const shownWidth = $derived(measured || width)
  let styled = $state.raw<Page | null>(null)
  let failed = $state(false)
  const source = $derived(doc.pages[page])
  const aspect = $derived(Math.min(maxAspect, pageHeight(doc, source) / doc.width))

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
        // the style's fonts: requested as the gallery's cards request theirs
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
  class="relative w-full overflow-hidden bg-ink-50"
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
  {:else if failed && fallback}
    {@render fallback()}
  {:else if !failed}
    <div class="absolute inset-0 animate-pulse bg-ink-100" aria-hidden="true"></div>
  {/if}
</div>
