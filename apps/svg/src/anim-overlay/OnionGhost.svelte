<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  /**
   * One onion-skin ghost: the document at its time, drawn as the canvas draws it under its own
   * id prefix, with no node ids (svg-bones.md, Onion skin and motion paths).
   */
  import { setContext } from 'svelte'
  import CanvasNode from '../components/CanvasStage/CanvasNode.svelte'
  import SceneDefs from '../components/CanvasStage/SceneDefs.svelte'
  import { GHOST_RENDER, RENDER_ID_PREFIX } from '../components/CanvasStage/scene'
  import type { Project } from '../model/types'
  import type { GhostSide } from './times'

  let {
    project,
    prefix,
    time,
    side,
    opacity,
    filter,
  }: {
    /** already scoped with `prefix` */
    project: Project
    prefix: string
    /** ms */
    time: number
    side: GhostSide
    opacity: number
    /** the silhouette filter's id */
    filter: string
  } = $props()

  // set once: the parent keys each ghost by its slot, so its prefix never changes
  // svelte-ignore state_referenced_locally
  setContext(RENDER_ID_PREFIX, prefix)
  setContext(GHOST_RENDER, true)

  // Imported markup keeps its own attributes: in a ghost, its links take no focus, and its
  // node ids and pointer events go, so neither the keyboard nor the canvas finds a ghost.
  let root = $state<SVGGElement>()
  $effect(() => {
    void project
    if (!root) return
    for (const element of root.querySelectorAll<SVGElement>('a, [tabindex]'))
      element.setAttribute('tabindex', '-1')
    for (const element of root.querySelectorAll<SVGElement>('[data-node-id], [data-node-type]')) {
      element.removeAttribute('data-node-id')
      element.removeAttribute('data-node-type')
    }
    for (const element of root.querySelectorAll<SVGElement>('[pointer-events], [style]')) {
      element.removeAttribute('pointer-events')
      element.style.removeProperty('pointer-events')
    }
  })
</script>

<g
  bind:this={root}
  class="onion-ghost"
  data-onion={side}
  data-time={time}
  {opacity}
  filter="url(#{filter})"
>
  <SceneDefs {project} />
  {#each project.rootIds as id (id)}
    <CanvasNode nodes={project.nodes} {id} />
  {/each}
</g>
