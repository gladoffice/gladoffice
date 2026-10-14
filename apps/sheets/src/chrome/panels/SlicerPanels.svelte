<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Slicers over the worksheet: one panel per slicer, its members multi-select toggle
     buttons (panel-models.ts says how they drive the pivot). -->
<script lang="ts">
  import type { SlicerUiState } from '../../renderer/panel-models'
  import { getChrome } from '../context'

  let { slicers }: { slicers: readonly SlicerUiState[] } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
</script>

<div class="slicer-stack">
  {#each slicers as slicer (slicer.id)}
    {@const selected = new Set(slicer.selected)}
    <section class="slicer-panel" aria-label={t('dlgSlicerAria', { name: slicer.fieldName })}>
      <header>
        <span class="slicer-title" data-tip={slicer.pivotPath}>{slicer.fieldName}</span>
        <button
          class="slicer-clear"
          data-tip={t('dlgSlicerClear')}
          aria-label={t('dlgSlicerClear')}
          disabled={selected.size >= slicer.members.length}
          onclick={() => chrome.actions.selectAllSlicer(slicer.id)}>⧉</button
        >
        <button
          class="slicer-close"
          data-tip={t('dlgSlicerRemove')}
          aria-label={t('dlgSlicerRemove')}
          onclick={() => chrome.actions.removeSlicer(slicer.id)}>×</button
        >
      </header>
      <div class="slicer-members">
        {#each slicer.members as entry (entry.member)}
          <button
            class={selected.has(entry.member) ? 'slicer-member selected' : 'slicer-member'}
            onclick={() => chrome.actions.toggleSlicerMember(slicer.id, entry.member)}
            >{entry.label}</button
          >
        {/each}
      </div>
    </section>
  {/each}
</div>
