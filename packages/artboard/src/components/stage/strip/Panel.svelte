<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { StageTarget } from '../../../stage/edit'

  /**
   * The strip stage's side panel in Stage mode (docs/spec/slides-stage.md, 4). Edits go
   * through `editor.mapDocument` with the functions of `stage/edit.ts`, one undo step each.
   */
  let { target, stop }: { target: StageTarget; stop: string | undefined } = $props()
</script>

<div class="stage-panel" data-stage-panel="strip" data-stop={stop} data-page={target.page}></div>
