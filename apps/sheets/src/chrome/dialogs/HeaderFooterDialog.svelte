<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Header & Footer as a dialog: three sections each for the printed
     header and footer. Field codes travel verbatim; the quick-insert row types
     them into the focused section. All-empty sections clear that half. -->
<script lang="ts">
  import { Tools } from '@univerjs/core'
  import { sheetPageSetup } from '../../renderer/print-settings'
  import type { HeaderFooterResult } from '../../renderer/dialog-models'
  import type { HeaderFooterParts } from '../../renderer/edit-journal'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  type SectionKey = `${'header' | 'footer'}-${'left' | 'center' | 'right'}`

  const SECTIONS: readonly (readonly [SectionKey, SheetsKey])[] = [
    ['header-left', 'dlgHfHeaderLeft'],
    ['header-center', 'dlgHfHeaderCenter'],
    ['header-right', 'dlgHfHeaderRight'],
    ['footer-left', 'dlgHfFooterLeft'],
    ['footer-center', 'dlgHfFooterCenter'],
    ['footer-right', 'dlgHfFooterRight'],
  ]
  const FIELD_CODES: readonly (readonly [string, SheetsKey])[] = [
    ['&P', 'dlgHfPageNumber'],
    ['&N', 'dlgHfPageCount'],
    ['&D', 'dlgHfDate'],
    ['&T', 'dlgHfTime'],
    ['&F', 'dlgHfFileName'],
    ['&A', 'dlgHfSheetName'],
  ]

  const chrome = getChrome()
  const t = $derived(chrome.t)
  const { univerRef, lazyWorkbookRef } = chrome.actions.dataTools()
  const sheet = univerRef.current!.univerAPI.getActiveWorkbook()!.getActiveSheet()
  const { header, footer } = sheetPageSetup(lazyWorkbookRef.current, sheet.getSheetId())
  const values: Record<SectionKey, string> = $state({
    'header-left': header?.left ?? '',
    'header-center': header?.center ?? '',
    'header-right': header?.right ?? '',
    'footer-left': footer?.left ?? '',
    'footer-center': footer?.center ?? '',
    'footer-right': footer?.right ?? '',
  })
  let error: string | null = $state(null)
  let focused: SectionKey = 'header-center'
  const inputs: Partial<Record<SectionKey, HTMLInputElement>> = {}

  /** Non-empty sections only; all empty clears that half (null). */
  function toParts(left: string, center: string, right: string): HeaderFooterParts | null {
    if (left === '' && center === '' && right === '') return null
    return {
      ...(left === '' ? {} : { left }),
      ...(center === '' ? {} : { center }),
      ...(right === '' ? {} : { right }),
    }
  }

  function insertCode(code: string): void {
    const input = inputs[focused]
    const value = values[focused]
    const start = input?.selectionStart ?? value.length
    const end = input?.selectionEnd ?? value.length
    values[focused] = value.slice(0, start) + code + value.slice(end)
    // Refocus so consecutive quick-inserts land in the same section.
    requestAnimationFrame(() => {
      input?.focus()
      input?.setSelectionRange(start + code.length, start + code.length)
    })
  }

  function ok(): void {
    const patch: HeaderFooterResult = {
      header: toParts(values['header-left'], values['header-center'], values['header-right']),
      footer: toParts(values['footer-left'], values['footer-center'], values['footer-right']),
    }
    if (Tools.diffValue(header, patch.header)) delete patch.header
    if (Tools.diffValue(footer, patch.footer)) delete patch.footer
    error = Object.keys(patch).length ? chrome.actions.applyHeaderFooter(patch) : null
    if (error === null) chrome.closeDialog()
  }
</script>

<Dialog label={t('dlgHfTitle')} onClose={chrome.closeDialog} title={t('dlgHfTitle')}>
  <div class="dialog-grid" style:grid-template-columns="1fr 1fr 1fr">
    {#each SECTIONS as [key, label] (key)}
      <label>
        {t(label)}
        <input bind:this={inputs[key]} bind:value={values[key]} onfocus={() => (focused = key)} />
      </label>
    {/each}
    <div class="dialog-span" style:display="flex" style:gap="6px" style:flex-wrap="wrap">
      {#each FIELD_CODES as [code, label] (code)}
        <button
          class="secondary"
          data-tip={t('dlgHfInsertCode', { code })}
          onmousedown={(event) => event.preventDefault()}
          onclick={() => insertCode(code)}>{t(label)} {code}</button
        >
      {/each}
    </div>
    <p class="dialog-note dialog-span">{t('dlgHfNote')}</p>
  </div>
  {#if error}<p class="dialog-note" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" onclick={ok}>{t('dlgOk')}</button>
  </div>
</Dialog>
