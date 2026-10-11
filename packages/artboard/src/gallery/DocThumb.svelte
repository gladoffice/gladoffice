<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import { host } from '../components/host.svelte'
  import { parseGladOfficeFile } from '../export/gladoffice-file'
  import { ensureDocumentFonts } from '../fonts/loader'
  import type { ArtboardDocument } from '../types'

  /**
   * Live render of a design's first page, fitted (never cropped) inside its container,
   * for recent-file lists. Pass the parsed `doc`, or the `.gladoffice` file's `bytes`; a file
   * that does not parse renders nothing.
   */
  let { doc, bytes }: { doc?: ArtboardDocument; bytes?: Uint8Array } = $props()

  const shown = $derived.by(() => {
    if (doc) return doc
    if (!bytes) return null
    try {
      return parseGladOfficeFile(new TextDecoder().decode(bytes))
    } catch {
      return null
    }
  })

  $effect(() => {
    if (shown) ensureDocumentFonts(shown)
  })

  let w = $state(0)
  let h = $state(0)
  const fit = $derived(shown && w && h ? Math.min(w, (h * shown.width) / shown.height) : 0)
</script>

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div
    bind:clientWidth={w}
    bind:clientHeight={h}
    class="flex h-full w-full items-center justify-center"
  >
    {#if shown && fit > 0 && shown.pages[0]}
      <PageThumbnail
        page={shown.pages[0]}
        width={shown.width}
        height={shown.height}
        targetWidth={fit}
      />
    {/if}
  </div>
</div>
