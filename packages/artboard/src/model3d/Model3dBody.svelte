<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Box } from 'lucide'
  import type { Model3dElement } from '../types'
  import Icon from '../components/ui/Icon.svelte'
  import { ui } from '../components/uiState.svelte'
  import { editor } from '../store/editorStore.svelte'
  import { mediaIsStill } from '../media/playing.svelte'
  import { embedPlace } from '../embed/preview.svelte'
  import { isPosterStale } from './camera'
  import { refreshPoster } from './refresh'
  import { model3dUi, stopOrbit } from './ui.svelte'
  import Model3dOrbit from './Model3dOrbit.svelte'

  /**
   * A 3D model (docs/spec/scene3d-embed.md): its poster everywhere, a stand-in while it has
   * none, and the live view only while the user turns it on the editing canvas. A stale
   * poster is drawn again on the editing canvas.
   */
  let { el }: { el: Model3dElement } = $props()

  const canvas = !mediaIsStill() && embedPlace() === 'canvas'
  const orbiting = $derived(canvas && !ui.presenting && model3dUi.orbiting === el.id)

  $effect(() => {
    if (canvas && !orbiting && isPosterStale(el)) void refreshPoster(el)
  })
  // orbit mode ends when another element is selected
  $effect(() => {
    if (orbiting && !editor.selection.includes(el.id)) stopOrbit()
  })
</script>

<div class="artboard-model3d" style:width="100%" style:height="100%" data-model3d>
  {#if orbiting}
    <Model3dOrbit {el} />
  {:else if el.poster}
    <img
      src={el.poster}
      alt={el.name ?? ''}
      draggable="false"
      style:width="100%"
      style:height="100%"
      style:object-fit="fill"
    />
  {:else}
    <div class="artboard-media-icon" data-model3d-standin>
      <Icon icon={Box} size={48} />
    </div>
  {/if}
</div>
