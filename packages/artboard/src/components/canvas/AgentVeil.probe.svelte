<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- AgentVeil.test.ts: the canvas's overlays with the editor's configuration around them -->
<script lang="ts">
  import { setEditorConfig } from '../config'
  import CanvasOverlays from './CanvasOverlays.svelte'

  setEditorConfig({} as Parameters<typeof setEditorConfig>[0])
</script>

<CanvasOverlays width={400} height={400} />
