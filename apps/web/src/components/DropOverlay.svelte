<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { acceptDroppedFiles } from '../lib/workspace.svelte'

  // A full-screen overlay during a drag keeps drops over editor frames in the
  // shell. In-frame drops are additionally forwarded by the island runtime.
  let depth = $state(0)
  const isFileDrag = (event: DragEvent) => event.dataTransfer?.types.includes('Files')
</script>

<svelte:window
  ondragenter={(event) => {
    if (isFileDrag(event)) {
      event.preventDefault()
      depth += 1
    }
  }}
  ondragleave={() => (depth = Math.max(0, depth - 1))}
  ondragover={(event) => {
    if (isFileDrag(event)) {
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    }
  }}
  ondrop={(event) => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    depth = 0
    void acceptDroppedFiles([...event.dataTransfer!.files])
  }}
  onblur={() => (depth = 0)}
/>

<div id="drop-overlay" class="drop-overlay" hidden={depth === 0}>
  <div>
    {@html icon('open')}
    <h2>{t('dropOverlayTitle')}</h2>
    <p>{t('dropOverlayText')}</p>
  </div>
</div>
