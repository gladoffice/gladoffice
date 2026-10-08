<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { ImageElement } from '../../types'
  import { cropGeometry } from '../../utils/crop'
  import { getRenderBridge, hasRenderBridge, shadowFilter } from './bridge'

  let { el }: { el: ImageElement } = $props()

  const bridge = hasRenderBridge() ? getRenderBridge() : undefined
  const crop = $derived(cropGeometry(el))

  const filter = $derived.by(() => {
    const f = el.filters
    const parts: string[] = []
    if (f.brightness !== 100) parts.push(`brightness(${f.brightness}%)`)
    if (f.contrast !== 100) parts.push(`contrast(${f.contrast}%)`)
    if (f.saturate !== 100) parts.push(`saturate(${f.saturate}%)`)
    if (f.blur > 0) parts.push(`blur(${f.blur}px)`)
    if (f.grayscale > 0) parts.push(`grayscale(${f.grayscale}%)`)
    if (f.sepia > 0) parts.push(`sepia(${f.sepia}%)`)
    if (f.hueRotate !== 0) parts.push(`hue-rotate(${f.hueRotate}deg)`)
    return parts.length ? parts.join(' ') : undefined
  })
</script>

<div style:width="100%" style:height="100%" style:filter={shadowFilter(el.shadow)}>
  <div
    style:width="100%"
    style:height="100%"
    style:border-radius={el.radius === 'circle' ? '50%' : `${el.radius}px`}
    style:overflow="hidden"
    style:position="relative"
    style:border={el.borderWidth && el.borderColor
      ? `${el.borderWidth}px solid ${el.borderColor}`
      : undefined}
    style:background={el.src
      ? undefined
      : 'repeating-conic-gradient(#e8eaf0 0% 25%, #f6f7fa 0% 50%) 0 0 / 24px 24px'}
  >
    {#if el.src}
      <img
        src={el.src}
        alt=""
        draggable="false"
        crossorigin="anonymous"
        onload={(e) => {
          const img = e.currentTarget as HTMLImageElement
          const aspect = img.naturalWidth / img.naturalHeight
          if (aspect && Math.abs((el.naturalAspect ?? 0) - aspect) > 0.001) {
            bridge?.onImageAspect(el.id, aspect)
          }
        }}
        style:position="absolute"
        style:width="{crop.imgW}px"
        style:height="{crop.imgH}px"
        style:left="{crop.left}px"
        style:top="{crop.top}px"
        style:max-width="none"
        style:filter
        style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
      />
    {:else}
      <svg
        viewBox="0 0 24 24"
        style:position="absolute"
        style:inset="30%"
        style:width="40%"
        style:height="40%"
        style:color="#aab2c5"
        fill="none"
        stroke="currentColor"
        stroke-width="1.2"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21" />
      </svg>
    {/if}
  </div>
</div>
