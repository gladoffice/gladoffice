<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Review > Allow Edit Ranges: the active sheet's protectedRanges (ranges that
     stay editable while it is protected). Edits a working copy; OK hands back the
     whole replacement set. -->
<script lang="ts">
  import type { AllowEditRange } from '../../renderer/dialog-models'
  import { getChrome } from '../context'
  import { isComposing } from '@gladoffice/ui/composing'
  import Dialog from './Dialog.svelte'

  const RANGE_REF = /^\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?$/
  const chrome = getChrome()
  const t = $derived(chrome.t)
  const snapshot = chrome.actions.protectedRanges()
  const initial: readonly AllowEditRange[] = snapshot.error === null ? snapshot.ranges : []
  let working: readonly AllowEditRange[] = $state.raw(initial)
  let name = $state(firstFreeName(initial))
  let reference = $state(chrome.snapshot.activeCellA1)
  let error: string | null = $state(null)

  function firstFreeName(ranges: readonly AllowEditRange[]): string {
    for (let index = ranges.length + 1; ; index += 1) {
      const candidate = `Range${index}`
      if (!ranges.some((range) => range.name === candidate)) return candidate
    }
  }

  function add(): void {
    const trimmedName = name.trim()
    const trimmedRef = reference.trim().toUpperCase()
    if (trimmedName === '' || working.some((range) => range.name === trimmedName)) {
      error = t('dlgRangeNameTaken')
      return
    }
    if (!RANGE_REF.test(trimmedRef)) {
      error = t('dlgRangeRefInvalid')
      return
    }
    working = [...working, { name: trimmedName, sqref: trimmedRef.replaceAll('$', '') }]
    error = null
    name = firstFreeName(working)
    reference = ''
  }

  function apply(): void {
    const failed =
      snapshot.error ?? (working === initial ? null : chrome.actions.applyProtectedRanges(working))
    if (failed !== null) error = failed
    else chrome.closeDialog()
  }
</script>

<Dialog
  label={t('dlgAllowEditRangesTitle')}
  onClose={chrome.closeDialog}
  title={t('dlgAllowEditRangesTitle')}
>
  <section class="dialog-body">
    <p class="dialog-note">{t('dlgAllowEditRangesHint')}</p>
    {#if working.length > 0}
      <ul class="allow-edit-list">
        {#each working as range (range.name)}
          <li>
            <span class="allow-edit-name">{range.name}</span>
            <span class="allow-edit-ref">{range.sqref}</span>
            <button
              class="secondary"
              onclick={() => (working = working.filter((entry) => entry.name !== range.name))}
              >{t('dlgRangeDelete')}</button
            >
          </li>
        {/each}
      </ul>
    {/if}
    <div class="dialog-grid">
      <label>
        {t('dlgRangeName')}
        <input bind:value={name} />
      </label>
      <label>
        {t('dlgRangeRef')}
        <input
          data-autofocus
          placeholder="A1:B4"
          bind:value={reference}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !isComposing(event)) add()
          }}
        />
      </label>
    </div>
    <div class="dialog-actions-inline">
      <button class="secondary" onclick={add}>{t('dlgRangeAdd')}</button>
    </div>
    {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  </section>
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" onclick={apply}>{t('dlgOk')}</button>
  </div>
</Dialog>
