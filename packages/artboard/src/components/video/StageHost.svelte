<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import PreviewStage from './PreviewStage.svelte'
  import { timeline } from './state.svelte'

  /** the preview stage, over the canvas while the timeline previews (docs/spec/video.md, 3) */
</script>

{#if timeline.previewing}<PreviewStage />{/if}
