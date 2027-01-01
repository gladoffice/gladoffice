<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { readQuery, writeQuery } from '../address'
  import Make from './Make.svelte'
  import Read from './Read.svelte'
  import { t } from './strings'

  /** QR codes made and read (docs/spec/tools.md, QR code) */
  const parts = ['make', 'read'] as const
  let part = $state<(typeof parts)[number]>(readQuery().get('do') === 'read' ? 'read' : 'make')

  function open(next: typeof part) {
    part = next
    writeQuery({ do: next === 'read' ? next : undefined })
  }
</script>

<div class="tool-tabs" role="tablist" aria-labelledby="tool-title" {@attach tabList}>
  {#each parts as id (id)}
    <button
      type="button"
      role="tab"
      id="qr-tab-{id}"
      aria-selected={part === id}
      aria-controls="qr-{id}"
      onclick={() => open(id)}>{t(id)}</button
    >
  {/each}
</div>
<!-- what was typed stays while a code is read; the camera goes with its part -->
<div role="tabpanel" id="qr-make" aria-labelledby="qr-tab-make" hidden={part !== 'make'}>
  <Make />
</div>
<div role="tabpanel" id="qr-read" aria-labelledby="qr-tab-read" hidden={part !== 'read'}>
  {#if part === 'read'}<Read />{/if}
</div>
