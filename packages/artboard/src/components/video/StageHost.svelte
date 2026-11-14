<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import PreviewStage from './PreviewStage.svelte'
  import { timeline } from './state.svelte'

  /** the preview stage, over the canvas while the timeline previews (docs/spec/video.md, 3) */
</script>

<!-- Play full screen has its own (PlayFullScreen): one stage, one sound -->
{#if timeline.previewing && !timeline.fullscreen}<PreviewStage />{/if}
