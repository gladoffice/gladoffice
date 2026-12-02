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
    side,
    opacity,
    filter,
  }: {
    /** already scoped with `prefix` */
    project: Project
    prefix: string
    side: GhostSide
    opacity: number
    /** the silhouette filter's id */
    filter: string
  } = $props()

  // set once: the parent keys each ghost by its slot, so its prefix never changes
  // svelte-ignore state_referenced_locally
  setContext(RENDER_ID_PREFIX, prefix)
  setContext(GHOST_RENDER, true)
</script>

<g class="onion-ghost" data-onion={side} {opacity} filter="url(#{filter})">
  <SceneDefs {project} />
  {#each project.rootIds as id (id)}
    <CanvasNode nodes={project.nodes} {id} />
  {/each}
</g>
