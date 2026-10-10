<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import {
    mountLegacyAiSurfaces,
    snapshotLegacyAi,
    type LegacyAiSurfaceProps,
  } from '../renderer/components/legacy-ai-surfaces'

  const props: LegacyAiSurfaceProps = $props()
  let target: HTMLDivElement
  let boundary = $state.raw<ReturnType<typeof mountLegacyAiSurfaces> | null>(null)

  onMount(() => {
    const mounted = mountLegacyAiSurfaces(target)
    boundary = mounted
    return () => mounted.destroy()
  })
  $effect(() => {
    const snapshot = snapshotLegacyAi(props)
    boundary?.update(snapshot)
  })
</script>

<div bind:this={target} class="legacy-ai-boundary" data-mode={props.mode}></div>

<style>
  .legacy-ai-boundary {
    display: contents;
  }
</style>
