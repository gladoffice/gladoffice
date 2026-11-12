<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { HfImage } from '@gladoffice/docx-engine'
  import {
    hfFloatTransform,
    hfWashoutFilter,
    wordArtSvgMarkup,
    type hfFloatPagePos,
  } from '@gladoffice/docs-core/editor/hf-dom'
  import { previewStyle } from '../renderer/preview-style'
  let { img, pos }: { img: HfImage; pos: ReturnType<typeof hfFloatPagePos> } = $props()
  const base = $derived({
    left: pos.x,
    top: pos.y,
    transform: hfFloatTransform(img, pos),
    ...(img.widthPx ? { width: img.widthPx } : {}),
    ...(img.heightPx ? { height: img.heightPx } : {}),
    ...(img.washout ? { filter: hfWashoutFilter(img.washout) } : {}),
    ...(img.behind ? {} : { zIndex: 1 }),
  })
  const span = (a: number, b: number) => Math.max(0.01, 1 - a - b)
</script>

{#if img.wordArt}
  <span class="pv-watermark-img" aria-hidden="true" style={previewStyle(base)}
    >{@html trustedHtml(wordArtSvgMarkup(img))}</span
  >
{:else if img.crop && img.widthPx && img.heightPx}
  {@const c = img.crop}
  {@const sw = img.widthPx / span(c.l, c.r)}
  {@const sh = img.heightPx / span(c.t, c.b)}
  <span
    class="pv-watermark-img"
    aria-hidden="true"
    style={previewStyle({ ...base, overflow: 'hidden' })}
  >
    <img
      src={img.dataUrl}
      alt=""
      style={previewStyle({
        position: 'absolute',
        left: -c.l * sw,
        top: -c.t * sh,
        width: sw,
        height: sh,
        maxWidth: 'none',
      })}
    />
  </span>
{:else}
  <img
    class="pv-watermark-img"
    src={img.dataUrl}
    alt=""
    aria-hidden="true"
    style={previewStyle(base)}
  />
{/if}
