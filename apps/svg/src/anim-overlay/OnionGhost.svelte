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

  // Nothing in a ghost is hit: it is inert and takes no pointer events, whatever its imported
  // markup or stylesheets say (the style below). Imported markup also keeps its own node ids
  // and focusable links, which the canvas's queries and the keyboard would find: they go.
  let root = $state<SVGGElement>()
  $effect(() => {
    void project
    if (!root) return
    // `inert` (Svelte's SVG attribute types do not list it, so set here)
    root.setAttribute('inert', '')
    for (const element of root.querySelectorAll<SVGElement>('a, [tabindex]'))
      element.setAttribute('tabindex', '-1')
    for (const element of root.querySelectorAll<SVGElement>('[data-node-id], [data-node-type]')) {
      element.removeAttribute('data-node-id')
      element.removeAttribute('data-node-type')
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
  pointer-events="none"
>
  <SceneDefs {project} />
  {#each project.rootIds as id (id)}
    <CanvasNode nodes={project.nodes} {id} />
  {/each}
</g>

<style>
  /* important: an imported stylesheet's rule for its own elements never makes a ghost hit */
  .onion-ghost,
  .onion-ghost :global(*) {
    pointer-events: none !important;
  }
</style>
