<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  // Inspect document (docs/spec/office-hidden-data.md, Editors): the hidden data and personal
  // information in the bytes the tab's next save would write, each category with a checkbox;
  // Remove reopens the tab in its place on the cleaned file, unsaved. Loaded the first time it
  // opens, with the core (one chunk, `hidden-data`).
  import {
    HIDDEN_DATA_DEFAULTS,
    HIDDEN_DATA_DELETES_CONTENT,
    inspectHiddenData,
    removeHiddenData,
    type HiddenCategory,
    type HiddenFinding,
    type HiddenItem,
    type HiddenItemField,
  } from '@gladoffice/ooxml-repair/hidden-data'
  import type { OfficeFile } from '@gladoffice/platform'
  import { isProtectedPackage } from '@gladoffice/platform/protected-package'
  import { openErrorText } from '@gladoffice/ui/open-errors'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import type { ShellKey } from '../i18n/en'
  import { readableList } from '../import-report'
  import { messageForError } from '../lib/error-message'
  import { notify } from '../lib/notices.svelte'
  import { ui } from '../lib/ui.svelte'
  import { type Tab, findTab } from '../lib/workspace/state.svelte'
  import { captureRev, captureTab, returnFocus } from '../lib/workspace/save'
  import { hiddenDataKind, reopenUnsaved } from '../lib/workspace/tabs'

  const LABELS: Record<HiddenCategory, ShellKey> = {
    properties: 'hiddenDataProperties',
    'personal-info': 'hiddenDataPersonalInfo',
    comments: 'hiddenDataComments',
    revisions: 'hiddenDataRevisions',
    'hidden-text': 'hiddenDataHiddenText',
    'hidden-sheets': 'hiddenDataHiddenSheets',
    'hidden-rows-columns': 'hiddenDataHiddenRowsColumns',
    'hidden-slides': 'hiddenDataHiddenSlides',
    notes: 'hiddenDataNotes',
    'custom-xml': 'hiddenDataCustomXml',
    'picture-metadata': 'hiddenDataPictureMetadata',
    'external-links': 'hiddenDataExternalLinks',
    macros: 'hiddenDataMacros',
  }
  const FIELDS: Record<HiddenItemField, ShellKey> = {
    author: 'hiddenDataItemAuthor',
    'last-modified-by': 'hiddenDataItemLastModifiedBy',
    title: 'hiddenDataItemTitle',
    subject: 'hiddenDataItemSubject',
    keywords: 'hiddenDataItemKeywords',
    description: 'hiddenDataItemDescription',
    category: 'hiddenDataItemCategory',
    status: 'hiddenDataItemStatus',
    'last-printed': 'hiddenDataItemLastPrinted',
    company: 'hiddenDataItemCompany',
    manager: 'hiddenDataItemManager',
    'hyperlink-base': 'hiddenDataItemHyperlinkBase',
    variable: 'hiddenDataItemVariable',
    template: 'hiddenDataItemTemplate',
    person: 'hiddenDataItemPerson',
  }
  const itemLabel = (item: HiddenItem): string => {
    if (item.slide !== undefined)
      return item.pictures
        ? t('hiddenDataItemSlidePictures', { n: count.format(item.slide) })
        : t('hiddenDataItemSlide', { n: count.format(item.slide), value: item.text })
    return item.field ? t(FIELDS[item.field], { value: item.text }) : item.text
  }

  let dialog = $state<HTMLDialogElement>()
  /** the tab the dialog opened for: its editor gets the focus back */
  let shown: Tab | undefined
  /** undefined while the document is read */
  let findings = $state.raw<HiddenFinding[]>()
  let chosen = $state<HiddenCategory[]>([])
  const tab = $derived(ui.inspectDocument ? findTab(ui.inspectDocument) : undefined)
  const count = $derived(new Intl.NumberFormat(currentLang()))

  $effect(() => {
    const open = tab
    if (!open || !dialog) return
    if (!dialog.open) dialog.showModal()
    shown = open
    findings = undefined
    // the capture reads the tab's file and save state, which a save changes meanwhile
    untrack(() => inspect(open))
      .then((found) => {
        if (ui.inspectDocument !== open.id) return
        findings = found
        chosen = found
          .map((finding) => finding.category)
          .filter((category) => HIDDEN_DATA_DEFAULTS.includes(category))
      })
      .catch(failed)
  })
  $effect(() => {
    if (!tab && dialog?.open) dialog.close()
  })

  /** the bytes the tab's next save would write, and what they hold */
  async function inspect(open: Tab): Promise<HiddenFinding[]> {
    const kind = hiddenDataKind(open)
    if (!kind) return []
    const file = await captureTab(open)
    return inspectHiddenData((await unlocked(file)).plain, kind)
  }

  /** the package inside a workbook under Excel's own password, which nobody is asked for */
  async function unlocked(
    file: OfficeFile,
  ): Promise<{ plain: Uint8Array; encrypt?: (next: Uint8Array) => Promise<Uint8Array> }> {
    if (!isProtectedPackage(file)) return { plain: file.bytes }
    const { decryptDocx, unaskedPassword } = await import('@gladoffice/docs-core/docx-crypto')
    const opened = await decryptDocx(file.bytes, unaskedPassword(file.name)).catch(() => undefined)
    if (!opened) throw new Error(await openErrorText(currentLang(), 'needsPassword'))
    return opened
  }

  function close(): void {
    ui.inspectDocument = undefined
  }
  function failed(error: unknown): void {
    close()
    notify(() => t('hiddenDataFailed', { error: messageForError(error) }), true)
  }

  /**
   * the chosen categories out of the document as it is now (an edit may have come meanwhile);
   * the tab reopens only while it still holds that capture's revision, so an edit made while
   * the removal runs is never replaced
   */
  async function remove(open: Tab, categories: HiddenCategory[]): Promise<void> {
    const kind = hiddenDataKind(open)
    if (!kind || !categories.length) return
    const file = await captureTab(open)
    const rev = captureRev(file) ?? open.editRev
    const current = () => !open.closed && open.editRev <= rev
    const { plain, encrypt } = await unlocked(file)
    const pivots: string[] = []
    const cleaned = await removeHiddenData(plain, kind, categories, undefined, undefined, pivots)
    if (cleaned === plain) return
    const bytes = encrypt ? await encrypt(cleaned) : cleaned
    const next = await reopenUnsaved(
      open,
      { ...file, bytes, lastModified: Date.now() },
      { carried: true, canClose: current },
    )
    if (next) {
      notify(() => t('hiddenDataRemoved'))
      if (pivots.length) {
        const text = () => t('hiddenDataPivots', { names: readableList(currentLang(), pivots) })
        notify(text, false, undefined, { stay: true })
      }
    } else if (!open.closed && !current()) notify(() => t('hiddenDataChanged'), true)
  }
</script>

<dialog
  id="hidden-data-dialog"
  class="shell-dialog gladoffice-dialog kind-dialog hidden-data {tab?.kind ?? ''}"
  aria-labelledby="hidden-data-title"
  aria-busy={!findings}
  bind:this={dialog}
  onclose={() => {
    close()
    if (shown) returnFocus(shown)
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 id="hidden-data-title" class="gladoffice-dialog-title">{t('inspectDocument')}</h2>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('close')}
      onclick={() => dialog?.close()}
    ></button>
  </div>
  {#if !findings}
    <p>{t('hiddenDataInspecting')}</p>
  {:else if findings.length}
    <div class="shell-dialog-body">
      <p>{t('hiddenDataFound')}</p>
      <ul class="hidden-data-list">
        {#each findings as finding (finding.category)}
          <li class="hidden-data-row" data-category={finding.category}>
            <div class="hidden-data-head">
              <label>
                <input type="checkbox" value={finding.category} bind:group={chosen} />
                <span class="hidden-data-label">{t(LABELS[finding.category])}</span>
                <span class="hidden-data-count">{count.format(finding.count)}</span>
              </label>
              {#if finding.category === 'properties'}
                <!-- the editor's File › Document properties, Info first (document-info.md) -->
                <button
                  type="button"
                  data-command="dialog.hidden-data.edit-properties"
                  onclick={() => {
                    const open = tab
                    close()
                    open?.send({ type: 'document-properties' })
                  }}>{t('hiddenDataEditProperties')}</button
                >
              {/if}
            </div>
            {#if HIDDEN_DATA_DELETES_CONTENT.includes(finding.category)}
              <p class="hidden-data-warning">{t('hiddenDataDeletesContent')}</p>
            {/if}
            {#if finding.items.length}
              <ul class="hidden-data-items">
                {#each finding.items as item, index (index)}
                  <li>{itemLabel(item)}</li>
                {/each}
              </ul>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="gladoffice-dialog-actions">
        <button type="button" data-command="dialog.hidden-data.cancel" onclick={close}
          >{t('cancel')}</button
        >
        <button
          type="button"
          class="gladoffice-dialog-primary"
          data-command="dialog.hidden-data.remove"
          disabled={!chosen.length}
          onclick={() => {
            const open = tab
            const categories = [...chosen]
            close()
            if (open) remove(open, categories).catch(failed)
          }}>{t('hiddenDataRemove')}</button
        >
      </div>
    </div>
  {:else}
    <p>{t('hiddenDataNone')}</p>
    <div class="gladoffice-dialog-actions">
      <button type="button" data-command="dialog.hidden-data.close" onclick={close}
        >{t('close')}</button
      >
    </div>
  {/if}
</dialog>

<style>
  .hidden-data-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  .hidden-data-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .hidden-data-row label {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    cursor: pointer;
  }
  .hidden-data-row input {
    margin: 0;
    cursor: pointer;
  }
  .hidden-data-label {
    flex: 1;
    min-width: 0;
  }
  .hidden-data-count {
    color: var(--text-secondary);
  }
  .shell-dialog p.hidden-data-warning {
    margin: 2px 0 0;
    margin-inline-start: 24px;
    color: var(--warning);
    font-size: 12px;
  }
  .hidden-data-items {
    margin: 2px 0 0;
    margin-inline-start: 24px;
    padding: 0;
    list-style: none;
    font-size: 12px;
    color: var(--text-secondary);
  }
  .hidden-data-items li {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
