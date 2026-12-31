<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { getContext } from 'svelte'
  import { isGradient, type GradientPaint, type Project } from '../../model/types'
  import { filterMarkup, filterRegion, hasEffects } from '../../model/effects'
  import { clipShapeOf } from '../../model/clip'
  import { drawnPaint } from '../../model/geometry'
  import { clipShapeMarkup } from '../../io/svg-serialization'
  import { drawnMarkup } from '../../io/svg-preserve'
  import { drawnMarkers, markerColor, markerMarkup } from '../../model/markers'
  import { clipId, filterId, gradientId, markerId, RENDER_ID_PREFIX, transformToSvg } from './scene'

  let { project }: { project: Project } = $props()

  const idPrefix = getContext<string | undefined>(RENDER_ID_PREFIX) ?? ''

  const gradients = $derived(
    Object.values(project.nodes).flatMap((node) => {
      const result: Array<{ id: string; paint: GradientPaint }> = []
      if (isGradient(node.fill))
        result.push({
          id: gradientId(node.id, 'fill', idPrefix),
          paint: drawnPaint(node, node.fill),
        })
      if (node.stroke && isGradient(node.stroke.paint))
        result.push({
          id: gradientId(node.id, 'stroke', idPrefix),
          paint: drawnPaint(node, node.stroke.paint),
        })
      return result
    }),
  )
  // blur and drop shadow (docs/spec/svg-effects.md), written as every SVG export writes them
  const filters = $derived(
    Object.values(project.nodes)
      .filter(hasEffects)
      .map((node) =>
        filterMarkup(filterId(node.id, idPrefix), node, filterRegion(project, node.id)),
      )
      .join(''),
  )
  // the clipping groups' shapes (docs/spec/svg-effects.md, Clipping)
  const clips = $derived(
    Object.values(project.nodes)
      .map((node) => {
        const shape = clipShapeOf(project, node)
        return shape
          ? `<clipPath id="${clipId(node.id, idPrefix)}">${clipShapeMarkup(shape, transformToSvg(shape.transform))}</clipPath>`
          : ''
      })
      .join(''),
  )
  // line ends (docs/spec/svg-effects.md, Markers)
  const markers = $derived(
    Object.values(project.nodes)
      .flatMap((node) => {
        const drawn = drawnMarkers(node)
        return (['start', 'end'] as const).flatMap((end) => {
          const kind = drawn[end]
          return kind
            ? [markerMarkup(markerId(node.id, end, idPrefix), kind, markerColor(node))]
            : []
        })
      })
      .join(''),
  )
  const made = $derived(`${filters}${clips}${markers}`)
  const kept = $derived(project.preserved?.defs ?? '')
</script>

{#each [made, kept] as markup, index (index)}
  {#if markup}
    <defs {@attach (element: Element) => element.replaceChildren(...drawnMarkup(markup))}></defs>
  {/if}
{/each}
<defs>
  {#each gradients as { id, paint } (id)}
    {#if paint.kind === 'radial-gradient'}
      <radialGradient
        {id}
        gradientUnits="userSpaceOnUse"
        cx={paint.center.x}
        cy={paint.center.y}
        r={paint.radius}
        fx={paint.focal?.x}
        fy={paint.focal?.y}
      >
        {#each paint.stops as stop, index (`${stop.offset}-${index}`)}
          <stop offset={stop.offset} stop-color={stop.color} stop-opacity={stop.opacity} />
        {/each}
      </radialGradient>
    {:else}
      <linearGradient
        {id}
        gradientUnits="userSpaceOnUse"
        x1={paint.from.x}
        y1={paint.from.y}
        x2={paint.to.x}
        y2={paint.to.y}
      >
        {#each paint.stops as stop, index (`${stop.offset}-${index}`)}
          <stop offset={stop.offset} stop-color={stop.color} stop-opacity={stop.opacity} />
        {/each}
      </linearGradient>
    {/if}
  {/each}
</defs>
