<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { ShapeElement } from '../../types'
  import { shapeGeometry } from '../../data/shapes'
  import { gradientSvgCoords, gradientSvgStops, isGradient } from '../../utils/fills'
  import { shadowFilter } from './bridge'

  let { el }: { el: ShapeElement } = $props()

  const uid = $props.id()
  const gradientId = `oabg-${uid}`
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

<svg
  viewBox="0 0 100 100"
  preserveAspectRatio="none"
  style:width="100%"
  style:height="100%"
  style:display="block"
  style:overflow="visible"
  style:filter={shadowFilter(el.shadow)}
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
    stroke-linecap={el.ink ? 'round' : undefined}
    stroke-linejoin="round"
  />
</svg>
