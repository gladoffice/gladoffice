<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { ShapeElement } from '../../types'
  import { shapeGeometry } from '../../data/shapes'
  import { gradientSvgCoords, gradientSvgStops, isGradient } from '../../utils/fills'
  import { shadowFilter } from './bridge'
  import { isPlainShadow, shadowMatrix } from '../../utils/shadow'

  let { el }: { el: ShapeElement } = $props()

  const uid = $props.id()
  const gradientId = `oabg-${uid}`
  const shadowId = `oabs-${uid}`
  /** an outer shadow at full size is a CSS drop shadow; inner and perspective ones are layers */
  const special = $derived(el.shadow && !isPlainShadow(el.shadow) ? el.shadow : null)
  /** the outline in the element's px, flipped as the shape is */
  const silhouette = $derived(
    `translate(${el.width / 2} ${el.height / 2}) scale(${el.flipH ? -1 : 1} ${el.flipV ? -1 : 1}) ` +
      `translate(${-el.width / 2} ${-el.height / 2}) scale(${el.width / 100} ${el.height / 100})`,
  )
  const filled = $derived(typeof el.fill !== 'string' || !/^(transparent|none)$/i.test(el.fill))
  /** how far the inner shadow's surround reaches past the box */
  const pad = $derived(
    special ? special.blur * 2 + Math.abs(special.x) + Math.abs(special.y) + 4 : 0,
  )
  const geometry = $derived(shapeGeometry(el))
  const gradient = $derived(isGradient(el.fill) ? el.fill : null)
  const dash = $derived(
    el.strokeStyle === 'dashed'
      ? '8 6'
      : el.strokeStyle === 'dotted'
        ? '2 4'
        : el.strokeStyle === 'dash-dot'
          ? '8 4 2 4'
          : undefined,
  )
</script>

{#if special && !special.inner}
  <!-- a scaled or skewed outer shadow: the blurred silhouette under the shape -->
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
      <path
        d={geometry.d}
        transform={silhouette}
        fill={filled ? special.color : 'none'}
        fill-rule={geometry.fillRule}
        stroke={el.strokeWidth > 0 ? special.color : 'none'}
        stroke-width={el.strokeWidth}
        vector-effect="non-scaling-stroke"
      />
    </g>
  </svg>
{/if}
<svg
  viewBox="0 0 100 100"
  preserveAspectRatio="none"
  style:position="relative"
  style:width="100%"
  style:height="100%"
  style:display="block"
  style:overflow="visible"
  style:filter={special ? undefined : shadowFilter(el.shadow)}
  style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
>
  {#if gradient}
    <defs>
      {#if gradient.type === 'radial'}
        <radialGradient id={gradientId}>
          {#each gradientSvgStops(gradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </radialGradient>
      {:else}
        <linearGradient id={gradientId} {...gradientSvgCoords(gradient.angle)}>
          {#each gradientSvgStops(gradient) as s, i (i)}
            <stop offset={s.offset} stop-color={s.color} />
          {/each}
        </linearGradient>
      {/if}
    </defs>
  {/if}
  <path
    d={geometry.d}
    fill={gradient ? `url(#${gradientId})` : (el.fill as string)}
    fill-rule={geometry.fillRule}
    stroke={el.strokeWidth > 0 ? (el.stroke ?? '#000') : 'none'}
    stroke-width={el.strokeWidth}
    stroke-dasharray={dash}
    vector-effect="non-scaling-stroke"
    stroke-linejoin="round"
  />
</svg>
{#if special?.inner}
  <!-- an inner shadow: what the offset silhouette leaves of the shape, blurred and clipped -->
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
      <clipPath id="{shadowId}-clip">
        <path d={geometry.d} transform={silhouette} fill-rule={geometry.fillRule} />
      </clipPath>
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
        <g transform="translate({special.x} {special.y})">
          <path d={geometry.d} transform={silhouette} fill="#000" fill-rule={geometry.fillRule} />
        </g>
      </mask>
      <filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={special.blur / 2} />
      </filter>
    </defs>
    <g clip-path="url(#{shadowId}-clip)">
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
    </g>
  </svg>
{/if}
