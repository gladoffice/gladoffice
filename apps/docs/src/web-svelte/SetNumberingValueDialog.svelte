<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { formatNumber } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import type { SetNumberingValueDialogProps } from '../renderer/list-dialog-model'
  import Frame from './ListDialogFrame.svelte'
  let {
    numFmt,
    lvlText,
    currentValue,
    canContinue,
    editor,
    canEdit = true,
    returnFocus,
    onApply,
    onClose,
    lang,
  }: SetNumberingValueDialogProps & { lang: Lang } = $props()
  let mode = $state<'restart' | 'continue'>('restart')
  let touched = false
  let advance = $state(false)
  let value = $state(untrack(() => currentValue))
  const valueEnabled = $derived(mode === 'restart' || advance)
  const preview = $derived(
    lvlText.replace(/%\d/g, formatNumber(valueEnabled ? value : currentValue, numFmt)),
  )
  const t = (key: StringKey) => translate(lang, key)
</script>

<Frame
  command="dialog.set-numbering-value"
  title={t('ribbonSetNumberingValue')}
  class="list-value-dialog"
  {editor}
  {canEdit}
  {returnFocus}
  {onClose}
  {lang}
  okDisabled={mode === 'continue' && !canContinue}
  onApply={() =>
    mode === 'restart' && !touched ? onClose() : onApply(mode, valueEnabled ? value : undefined)}
>
  {#snippet children()}
    <label class="font-check"
      ><input
        type="radio"
        name="list-value-mode"
        value="restart"
        bind:group={mode}
        onclick={() => (touched = true)}
      /><span>{t('ribbonStartNewList')}</span></label
    >
    <label class="font-check"
      ><input
        type="radio"
        name="list-value-mode"
        value="continue"
        bind:group={mode}
        disabled={!canContinue}
      /><span>{t('ribbonContinuePreviousList')}</span></label
    >
    <label class="font-check list-dialog-indent"
      ><input
        type="checkbox"
        disabled={mode !== 'continue'}
        checked={mode === 'continue' && advance}
        onchange={(event) => {
          advance = event.currentTarget.checked
        }}
      /><span>{t('ribbonAdvanceValue')}</span></label
    >
    <label class="fld list-dialog-num"
      ><span>{t('ribbonSetValueTo')}</span><input
        type="number"
        min={0}
        max={32767}
        disabled={!valueEnabled}
        {value}
        oninput={(event) => {
          touched = true
          value = Math.max(0, Math.min(32767, Math.floor(Number(event.currentTarget.value) || 0)))
          event.currentTarget.value = String(value)
        }}
      /></label
    >
    <div class="list-dialog-preview-line">
      <span>{t('ribbonListPreviewCol')}:</span><strong>{preview}</strong>
    </div>
  {/snippet}
</Frame>
