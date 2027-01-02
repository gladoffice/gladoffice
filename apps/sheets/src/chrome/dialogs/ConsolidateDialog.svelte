<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Data > Consolidate: a function, a list of source references and an
     optional "labels in left column" mode. The output lands at the active cell as
     live formulas over the sources. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { isValidConsolidateReference, type ConsolidateFn } from '../../renderer/consolidate'
  import { getChrome } from '../context'
  import { isComposing } from '@gladoffice/ui/composing'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import Dialog from './Dialog.svelte'

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const targetLabel = chrome.actions.activeCell()
  let fn: ConsolidateFn = $state('sum')
  let references: string[] = $state([])
  let input = $state(chrome.actions.consolidateDefault())
  let leftLabels = $state(false)
  let error: string | null = $state(null)

  function addReference(): string | null {
    const trimmed = input.trim()
    if (trimmed === '') return null
    if (!isValidConsolidateReference(trimmed)) return t('dlgConsBadRef', { ref: trimmed })
    if (!references.includes(trimmed)) references = [...references, trimmed]
    input = ''
    return null
  }

  let busy = $state(false)
  let open = true
  onDestroy(() => (open = false))

  async function ok(): Promise<void> {
    // A typed but not yet added reference still counts.
    const pending = input.trim()
    let all = references
    if (pending !== '') {
      if (!isValidConsolidateReference(pending)) {
        error = t('dlgConsBadRef', { ref: pending })
        return
      }
      if (!references.includes(pending)) all = [...references, pending]
    }
    if (all.length === 0) {
      error = t('dlgConsNeedOneRef')
      return
    }
    busy = true
    error = t('appFullLoadRunning')
    error = await chrome.actions.createConsolidate({ fn, references: all, leftLabels }, () => open)
    busy = false
    if (open && error === null) chrome.closeDialog()
  }
</script>

<Dialog label={t('dlgConsTitle')} onClose={chrome.closeDialog} title={t('dlgConsTitle')}>
  <div class="dialog-grid">
    <label>
      {t('dlgConsFunction')}
      <!-- Label mode has no max or min, so they leave the list. -->
      <Dropdown
        ariaLabel={t('dlgConsFunction')}
        value={fn}
        options={[
          { value: 'sum', label: t('dlgPivotAggSum') },
          { value: 'count', label: t('dlgPivotAggCount') },
          { value: 'average', label: t('dlgPivotAggAverage') },
          ...(leftLabels
            ? []
            : [
                { value: 'max' as const, label: t('dlgPivotAggMax') },
                { value: 'min' as const, label: t('dlgPivotAggMin') },
              ]),
        ]}
        onPick={(value) => (fn = value)}
      />
    </label>
    <label class="dialog-span">
      {t('dlgConsReference')}
      <span class="input-row">
        <input
          bind:value={input}
          placeholder="Sheet2!A1:C5"
          onkeydown={(event) => {
            if (event.key === 'Enter' && !isComposing(event)) {
              event.preventDefault()
              error = addReference()
            }
          }}
        />
        <button class="secondary" onclick={() => (error = addReference())}>{t('dlgConsAdd')}</button
        >
      </span>
    </label>
    {#if references.length > 0}
      <ul class="reference-list" aria-label={t('dlgConsAllRefs')}>
        {#each references as reference (reference)}
          <li>
            <code>{reference}</code>
            <button
              class="secondary"
              aria-label={t('dlgConsDeleteRef', { ref: reference })}
              onclick={() => (references = references.filter((entry) => entry !== reference))}
              >{t('dlgConsDelete')}</button
            >
          </li>
        {/each}
      </ul>
    {/if}
    <label class="dialog-check dialog-span">
      <input
        type="checkbox"
        checked={leftLabels}
        onchange={(event) => {
          leftLabels = event.currentTarget.checked
          if (leftLabels && (fn === 'max' || fn === 'min')) fn = 'sum'
        }}
      />
      {t('dlgConsLeftLabels')}
    </label>
    <p class="dialog-note dialog-span">
      {leftLabels
        ? t('dlgConsNoteLabels', { target: targetLabel })
        : t('dlgConsNotePosition', { target: targetLabel })}
    </p>
  </div>
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={busy} onclick={ok}>{t('dlgOk')}</button>
  </div>
</Dialog>
