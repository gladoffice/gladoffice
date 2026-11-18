<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { getContext } from 'svelte'
  import type { Paint, Project } from '../../model/types'
  import { filterMarkup, filterRegion, hasEffects } from '../../model/effects'
  import { filterId, gradientId, RENDER_ID_PREFIX } from './scene'

  let { project }: { project: Project } = $props()

  const idPrefix = getContext<string | undefined>(RENDER_ID_PREFIX) ?? ''

  type LinearGradient = Extract<Paint, { kind: 'linear-gradient' }>

  const gradients = $derived(
    Object.values(project.nodes).flatMap((node) => {
      const result: Array<{ id: string; paint: LinearGradient }> = []
      if (node.fill.kind === 'linear-gradient')
        result.push({ id: gradientId(node.id, 'fill', idPrefix), paint: node.fill })
      if (node.stroke?.paint.kind === 'linear-gradient')
        result.push({ id: gradientId(node.id, 'stroke', idPrefix), paint: node.stroke.paint })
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
</script>

{#if filters}
  <defs>{@html trustedHtml(filters)}</defs>
{/if}
{#if project.preserved?.defs}
  <defs>{@html trustedHtml(project.preserved.defs)}</defs>
{/if}
<defs>
  {#each gradients as { id, paint } (id)}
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
  {/each}
</defs>
