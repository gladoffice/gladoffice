<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { ImageElement } from '../../types'
  import { flippedCropGeometry } from '../../utils/crop'
  import { getRenderBridge, hasRenderBridge, shadowFilter } from './bridge'
  import { isPlainShadow, shadowMatrix } from '../../utils/shadow'
  import { recolorFilter } from '../../utils/recolor-filter'
  import { imageFilterCss } from '../../utils/image-filters'
  import { maskClipPath, maskOutline } from '../../utils/mask'
  import { effectParams } from '../../animation/parts'
  import { zoomCopies } from '../../animation/effects/infinite-zoom'
  import { isLiving } from '../../animation/living'
  import { livingStill, livingStillNow } from '../../animation/living-still'
  import { Clapperboard, ImagePlus, Monitor } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../../i18n'
  import { embedPlace } from '../../embed/preview.svelte'
  import { mediaIsStill, slotHints } from '../../media/playing.svelte'
  import { isSlot } from '../../media/slot'
  import { canvasHost } from './host'
  import GrainLayer from './GrainLayer.svelte'
  import { hasPattern } from '../../media/artwork'

  /** Safari and every other WebKit; Chromium's user agent names WebKit too. */
  const isWebKit = () =>
    /AppleWebKit\//.test(navigator.userAgent) && !/Chrome\//.test(navigator.userAgent)

  let { el }: { el: ImageElement } = $props()

  const bridge = hasRenderBridge() ? getRenderBridge() : undefined
  const crop = $derived(flippedCropGeometry(el))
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

  /** a slot for the user's material (docs/spec/video.md, 11, Slots): its icon and label on
   * the editing canvas, the preview stage and the template preview, a quiet neutral frame
   * in every picture of the page and the show */
  const editing = embedPlace() === 'canvas' && !mediaIsStill()
  const hinted = editing || slotHints()
  /**
   * WebKit draws an SVG's `<pattern>` tile without the canvas's zoom and the screen's, so its
   * pixels show: there such a picture is laid out at its size in screen pixels and scaled back
   * (docs/spec/svg-editor.md, Patterns in placed artwork). A blur is in px of the layout.
   */
  const layoutScale = $derived(
    editing && isWebKit() && !el.filters.blur && hasPattern(el.src)
      ? canvasHost.zoom() * devicePixelRatio
      : 1,
  )
  const slot = $derived(isSlot(el) ? el.slot : null)
  const slotSize = $derived(Math.min(el.width, el.height))
  const slotIcon = $derived(
    slot === 'video' ? Clapperboard : slot === 'screenshot' ? Monitor : ImagePlus,
  )
  /** a sample slot's badge: its icon at rest, its label too while selected or hovered */
  const sample = $derived(!!slot && !!el.src && editing)
  const open = $derived(sample && canvasHost.selection().includes(el.id))
  const label = $derived(
    slot === 'video'
      ? t('Drop your video here')
      : slot === 'screenshot'
        ? t('Drop your screenshot here')
        : t('Drop your picture here'),
  )

  /** a living picture (docs/spec/living-photo.md, 3.2): its still over the photo, in a box
   * the live canvas mounts in while it plays; until the still is ready, the photo shows */
  const living = $derived(isLiving(el))
  let stillDrawn = $state(0)
  const still = $derived.by(() => {
    void stillDrawn // read again once the still is drawn
    return living ? livingStillNow(el) : null
  })
  $effect(() => {
    if (!living || still !== undefined) return
    let on = true
    void livingStill(el).then(() => on && stillDrawn++)
    return () => {
      on = false
    }
  })

  const filter = $derived.by(() => {
    const css = imageFilterCss(el.filters)
    const parts = css ? [css] : []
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
    style:width="{crop.imgW * layoutScale}px"
    style:height="{crop.imgH * layoutScale}px"
    style:left="{crop.left - (crop.imgW * (layoutScale - 1)) / 2}px"
    style:top="{crop.top - (crop.imgH * (layoutScale - 1)) / 2}px"
    style:max-width="none"
    style:filter
    style:image-rendering={el.pixelated ? 'pixelated' : undefined}
    style:transform="scale({(el.flipH ? -1 : 1) / layoutScale}, {(el.flipV ? -1 : 1) /
      layoutScale})"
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
      : slot && !hinted
        ? '#eef0f4'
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
        {#if living}
          <div
            data-living
            aria-hidden="true"
            style:position="absolute"
            style:inset="0"
            style:pointer-events="none"
            style:filter
            style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
          >
            {#if still}
              <img
                src={still}
                alt=""
                draggable="false"
                style:position="absolute"
                style:inset="0"
                style:width="100%"
                style:height="100%"
                style:max-width="none"
              />
            {/if}
          </div>
        {/if}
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
      {#if el.grain}<GrainLayer grain={el.grain} />{/if}
    {:else if slot && hinted}
      <div
        data-slot={slot}
        style:position="absolute"
        style:inset="0"
        style:display="flex"
        style:flex-direction="column"
        style:align-items="center"
        style:justify-content="center"
        style:gap="0.5em"
        style:padding="8%"
        style:color="#7d869b"
        style:font="500 {Math.max(12, Math.min(40, slotSize * 0.06))}px/1.25 system-ui, sans-serif"
        style:text-align="center"
        style:pointer-events="none"
      >
        <Icon icon={slotIcon} size={Math.max(16, Math.min(96, slotSize * 0.2))} strokeWidth={1.5} />
        {#if slotSize >= 80}<span>{label}</span>{/if}
      </div>
    {:else if !slot}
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
  {#if sample}
    <div
      class="artboard-slot-badge"
      data-slot-badge={slot}
      data-open={open || undefined}
      style:font="500 {Math.max(12, Math.min(28, slotSize * 0.045))}px/1.2 system-ui, sans-serif"
      style:color="#ffffff"
      style:background="rgba(17, 20, 28, 0.62)"
    >
      <Icon icon={slotIcon} size={Math.max(14, Math.min(32, slotSize * 0.05))} strokeWidth={1.75} />
      <span>{label}</span>
    </div>
  {/if}
</div>

<style>
  .artboard-slot-badge {
    position: absolute;
    left: 2%;
    top: 2%;
    display: flex;
    align-items: center;
    gap: 0.4em;
    padding: 0.35em;
    border-radius: 0.5em;
    pointer-events: none;
  }
  .artboard-slot-badge span {
    display: none;
    padding-right: 0.3em;
    white-space: nowrap;
  }
  :global([data-el-id]:hover) .artboard-slot-badge span,
  .artboard-slot-badge[data-open] span {
    display: inline;
  }
</style>
