<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert Slicer / Insert Timeline: lists the pivot's fields that can take a new
     panel (dimension fields; date fields for a timeline). A pick creates the panel and
     closes the picker, or says why it could not. -->
<script lang="ts">
  import type { PivotFieldPicker, PivotFilterKind } from '../../renderer/panel-models'
  import { getChrome } from '../context'
  import Dialog from './Dialog.svelte'

  let { filter, picker }: { filter: PivotFilterKind; picker: PivotFieldPicker } = $props()

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const title = $derived(t(filter === 'slicer' ? 'dlgSlicerInsertTitle' : 'dlgTimelineInsertTitle'))
  let error: string | null = $state(null)

  function pick(field: number): void {
    error = chrome.actions.createPivotFilter(filter, picker, field)
    if (error === null) chrome.closeDialog()
  }
</script>

<Dialog label={title} className="slicer-picker" onClose={chrome.closeDialog}>
  <header>{title}</header>
  <p class="dialog-note">
    {t(filter === 'slicer' ? 'dlgSlicerPickNote' : 'dlgTimelinePickNote')}
  </p>
  <div class="slicer-picker-fields">
    {#each picker.fields as entry (entry.field)}
      <button class="slicer-picker-field" onclick={() => pick(entry.field)}>{entry.name}</button>
    {/each}
  </div>
  {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  <div class="dialog-actions">
    <button class="secondary" onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
  </div>
</Dialog>
