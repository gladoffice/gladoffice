<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { getContext } from 'svelte'
  import { isGradient, type GradientPaint, type Project } from '../../model/types'
  import { gradientId, RENDER_ID_PREFIX } from './scene'

  let { project }: { project: Project } = $props()

  const idPrefix = getContext<string | undefined>(RENDER_ID_PREFIX) ?? ''

  const gradients = $derived(
    Object.values(project.nodes).flatMap((node) => {
      const result: Array<{ id: string; paint: GradientPaint }> = []
      if (isGradient(node.fill))
        result.push({ id: gradientId(node.id, 'fill', idPrefix), paint: node.fill })
      if (node.stroke && isGradient(node.stroke.paint))
        result.push({ id: gradientId(node.id, 'stroke', idPrefix), paint: node.stroke.paint })
      return result
    }),
  )
</script>

{#if project.preserved?.defs}
  <defs>{@html trustedHtml(project.preserved.defs)}</defs>
{/if}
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
