<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { createLengthMeasurement } from '../renderer/length-measurement.svelte'
  import {
    marginsFitPage,
    MIN_PAGE_TWIPS,
    MAX_PAGE_TWIPS,
    type PaperScope,
    type PaperSizeDialogProps,
  } from '../renderer/page-setup'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import Dialog from './Dialog.svelte'
  import LengthInput from './LengthInput.svelte'

  let {
    canEdit = true,
    returnFocus,
    section,
    multiSection,
    onApply,
    onClose,
    lang,
  }: PaperSizeDialogProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const measure = createLengthMeasurement()
  let width = $state(untrack(() => section.pageWidth))
  let height = $state(untrack(() => section.pageHeight))
  let scope = $state<PaperScope>(untrack(() => (multiSection ? 'section' : 'document')))
  const inRange = (value: number) =>
    Number.isFinite(value) && value >= MIN_PAGE_TWIPS && value <= MAX_PAGE_TWIPS
  const outOfRange = $derived(!inRange(width) || !inRange(height))
  const tooSmall = $derived(
    !outOfRange &&
      !marginsFitPage(
        {
          top: section.marginTop,
          right: section.marginRight,
          bottom: section.marginBottom,
          left: section.marginLeft,
        },
        width,
        height,
      ),
  )
  function submit() {
    if (!canEdit || outOfRange || tooSmall) return
    const resized = width !== section.pageWidth || height !== section.pageHeight
    if (resized || (multiSection && scope === 'document')) onApply(width, height, scope)
    onClose()
  }
</script>

<Dialog {lang} label={t('ribbonPaperSizeDialogTitle')} {onClose} {returnFocus}>
  <div class="modal-row margin-row">
    <label>
      {t('ribbonPaperWidth')}
      <LengthInput
        disabled={!canEdit}
        value={width}
        min={0}
        ariaLabel={t('ribbonPaperWidth')}
        live
        onCommit={(value) => {
          width = value ?? 0
        }}
        onEnter={submit}
      />
    </label>
    <label>
      {t('ribbonPaperHeight')}
      <LengthInput
        disabled={!canEdit}
        value={height}
        min={0}
        ariaLabel={t('ribbonPaperHeight')}
        live
        onCommit={(value) => {
          height = value ?? 0
        }}
        onEnter={submit}
      />
    </label>
  </div>
  <div class="modal-row margin-row">
    <div class="select-field">
      {t('ribbonPaperApplyTo')}
      <Select
        bind:value={scope}
        label={t('ribbonPaperApplyTo')}
        disabled={!canEdit}
        options={[
          { value: 'document', label: t('ribbonPaperApplyDocument') },
          { value: 'section', label: t('ribbonPaperApplySection') },
        ]}
      />
    </div>
  </div>
  {#if outOfRange}
    <div class="modal-error" role="alert">
      {t('ribbonPaperSizeOutOfRange', {
        min: measure.format(MIN_PAGE_TWIPS),
        max: measure.format(MAX_PAGE_TWIPS),
      })}
    </div>
  {/if}
  {#if tooSmall}<div class="modal-error" role="alert">{t('ribbonMarginTooLarge')}</div>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      disabled={!canEdit || outOfRange || tooSmall}
      onclick={submit}>{t('appOk')}</button
    >
  </div>
</Dialog>
