<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import CropOverlay from './CropOverlay.svelte'
  import PlaceholderUpload from './PlaceholderUpload.svelte'
  import PointsOverlay from './PointsOverlay.svelte'

  /** The canvas's editing marks over the page: crop, Edit Points, Living Photo, upload. */
</script>

<CropOverlay />
<PointsOverlay />
{#if lazyParts.livingOverlay && editor.activePanel === 'living'}
  <!-- Living Photo's masks, horizon and sun, only while its panel is open -->
  <LazyPart part={lazyParts.livingOverlay} />
{/if}
<PlaceholderUpload />
