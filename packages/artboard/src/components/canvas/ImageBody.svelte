<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { ImageElement } from '../../types'
  import { cropGeometry } from '../../utils/crop'
  import { getRenderBridge, hasRenderBridge, shadowFilter } from './bridge'
  import { isPlainShadow, shadowMatrix } from '../../utils/shadow'
  import { recolorFilter } from '../../utils/recolor-filter'
  import { maskClipPath, maskOutline } from '../../utils/mask'
  import { effectParams } from '../../animation/parts'
  import { zoomCopies } from '../../animation/effects/infinite-zoom'

  let { el }: { el: ImageElement } = $props()

  const bridge = hasRenderBridge() ? getRenderBridge() : undefined
  const crop = $derived(cropGeometry(el))
  /** inner and perspective shadows are layers; a plain outer one is a drop shadow */
  const special = $derived(el.shadow && !isPlainShadow(el.shadow) ? el.shadow : null)
  const radius = $derived(el.radius === 'circle' ? '50%' : `${el.radius}px`)
  /** a picture cut to a shape: its outline in px, which replaces the radius
   * (docs/spec/editors.md, Pictures cut to a shape) */
  const outline = $derived(maskOutline(el))
  const border = $derived(el.borderWidth && el.borderColor ? el.borderWidth : 0)
  /** an infinite zoom's copies of the picture, nested in its frame and hidden until it plays
   * (docs/spec/motion.md, 9.12) */
  const zoom = $derived(effectParams(el, 'infinite-zoom'))
  const copies = $derived(zoom ? Array.from({ length: zoomCopies(zoom) }, (_, j) => j + 1) : [])
  /** how far an inner shadow's surround reaches past the box */
  const pad = $derived(
    special ? special.blur * 2 + Math.abs(special.x) + Math.abs(special.y) + 4 : 0,
  )
  /** a recolour effect (PowerPoint's grayscale, duotone, black and white, set transparent
   * colour): an SVG filter of this picture's own, applied before the adjustments */
  const uid = $props.id()
  const recolorId = `recolor-${uid}`
  const shadowId = `image-shadow-${uid}`
  const recolor = $derived(
    recolorFilter(el.recolor).replace('<filter ', `<filter id="${recolorId}" `),
  )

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
    if (recolor) parts.unshift(`url(#${recolorId})`)
    return parts.length ? parts.join(' ') : undefined
  })
</script>

{#snippet picture(own: boolean)}
  <img
    src={el.src}
    alt=""
    draggable="false"
    crossorigin="anonymous"
    onload={own
      ? (e) => {
          const img = e.currentTarget as HTMLImageElement
          const aspect = img.naturalWidth / img.naturalHeight
          if (aspect && Math.abs((el.naturalAspect ?? 0) - aspect) > 0.001) {
            bridge?.onImageAspect(el.id, aspect)
          }
        }
      : undefined}
    style:position="absolute"
    style:width="{crop.imgW}px"
    style:height="{crop.imgH}px"
    style:left="{crop.left}px"
    style:top="{crop.top}px"
    style:max-width="none"
    style:filter
    style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
  />
{/snippet}

<div
  style:width="100%"
  style:height="100%"
  style:position="relative"
  style:filter={special ? undefined : shadowFilter(el.shadow)}
>
  {#if special && !special.inner && outline}
    <!-- a scaled or skewed shadow: the shape's blurred silhouette beneath it -->
    <svg
      aria-hidden="true"
      data-shadow="perspective"
      viewBox="0 0 {el.width} {el.height}"
      style:position="absolute"
      style:left="0"
      style:top="0"
      style:width="100%"
      style:height="100%"
      style:overflow="visible"
      style:pointer-events="none"
    >
      <defs>
        <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={special.blur / 2} />
        </filter>
      </defs>
      <g filter="url(#{shadowId})" transform={shadowMatrix(special, el.width, el.height)}>
        <path d={outline.d} fill={special.color} fill-rule={outline.fillRule} />
      </g>
    </svg>
  {:else if special && !special.inner}
    <!-- a scaled or skewed shadow: the picture's blurred silhouette beneath it -->
    <div
      aria-hidden="true"
      data-shadow="perspective"
      style:position="absolute"
      style:left="0"
      style:top="0"
      style:width="100%"
      style:height="100%"
      style:border-radius={radius}
      style:background={special.color}
      style:transform-origin="0 0"
      style:transform={shadowMatrix(special, el.width, el.height)}
      style:filter={special.blur ? `blur(${special.blur / 2}px)` : undefined}
    ></div>
  {/if}
  <div
    style:width="100%"
    style:height="100%"
    data-image-clip
    style:border-radius={outline ? undefined : radius}
    style:clip-path={outline ? maskClipPath(outline) : undefined}
    style:overflow="hidden"
    style:position="relative"
    style:border={border && !outline ? `${border}px solid ${el.borderColor}` : undefined}
    style:background={el.src
      ? undefined
      : 'repeating-conic-gradient(#e8eaf0 0% 25%, #f6f7fa 0% 50%) 0 0 / 24px 24px'}
  >
    {#if el.src && recolor}
      <svg aria-hidden="true" width="0" height="0" style:position="absolute">
        <defs>{@html trustedHtml(recolor)}</defs>
      </svg>
    {/if}
    {#if el.src}
      <!-- the picture inside its frame: zooms and pans move this, the frame clips it
           (docs/spec/motion.md, 2.4, Inside the frame) -->
      <div data-motion-part="picture" style:position="absolute" style:inset="0">
        {@render picture(true)}
      </div>
      {#each copies as k (k)}
        <div
          aria-hidden="true"
          data-motion-part="copy-{k}"
          style:position="absolute"
          style:inset="0"
          style:opacity="0"
        >
          {@render picture(false)}
        </div>
      {/each}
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
    {#if special?.inner && outline}
      <!-- an inner shadow: what the offset silhouette leaves of the shape, blurred (the
      clip above keeps it inside the shape) -->
      <svg
        aria-hidden="true"
        data-shadow="inner"
        viewBox="0 0 {el.width} {el.height}"
        style:position="absolute"
        style:left="0"
        style:top="0"
        style:width="100%"
        style:height="100%"
        style:pointer-events="none"
      >
        <defs>
          <mask
            id="{shadowId}-mask"
            maskUnits="userSpaceOnUse"
            x={-pad}
            y={-pad}
            width={el.width + 2 * pad}
            height={el.height + 2 * pad}
          >
            <rect
              x={-pad}
              y={-pad}
              width={el.width + 2 * pad}
              height={el.height + 2 * pad}
              fill="#fff"
            />
            <path
              d={outline.d}
              transform="translate({special.x} {special.y})"
              fill="#000"
              fill-rule={outline.fillRule}
            />
          </mask>
          <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation={special.blur / 2} />
          </filter>
        </defs>
        <g filter="url(#{shadowId})">
          <rect
            x={-pad}
            y={-pad}
            width={el.width + 2 * pad}
            height={el.height + 2 * pad}
            fill={special.color}
            mask="url(#{shadowId}-mask)"
          />
        </g>
      </svg>
    {:else if special?.inner}
      <!-- an inner shadow, cast inside the picture's edges -->
      <div
        aria-hidden="true"
        data-shadow="inner"
        style:position="absolute"
        style:inset="0"
        style:border-radius={radius}
        style:pointer-events="none"
        style:box-shadow="inset {special.x}px {special.y}px {special.blur}px {special.color}"
      ></div>
    {/if}
    {#if outline && border}
      <!-- the border along the shape: a stroke twice its width, its outer half clipped away -->
      <svg
        aria-hidden="true"
        data-image-border
        viewBox="0 0 {el.width} {el.height}"
        style:position="absolute"
        style:left="0"
        style:top="0"
        style:width="100%"
        style:height="100%"
        style:pointer-events="none"
      >
        <path
          d={outline.d}
          fill="none"
          fill-rule={outline.fillRule}
          stroke={el.borderColor}
          stroke-width={border * 2}
          stroke-linejoin="round"
        />
      </svg>
    {/if}
  </div>
</div>
