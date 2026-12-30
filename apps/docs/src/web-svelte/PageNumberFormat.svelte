<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import Dialog from './Dialog.svelte'
  import DialogDropdown from './DialogDropdown.svelte'
  let {
    lang,
    initial,
    documentKey,
    sectionIndex,
    sectionCount,
    canEdit,
    returnFocus,
    onApply,
    onClose,
  }: {
    lang: Lang
    initial: { fmt: string; start: string }
    documentKey: unknown
    sectionIndex: number
    sectionCount: number
    canEdit: boolean
    returnFocus?: HTMLElement | null
    onApply: (value: { fmt: string; start: string }) => void
    onClose: () => void
  } = $props()
  const owner = untrack(() => documentKey)
  const section = untrack(() => sectionIndex)
  let fmt = $state(untrack(() => initial.fmt))
  let start = $state(untrack(() => initial.start))
  const t: TFunc = (key, values) => translate(lang, key, values)
  const writable = $derived(canEdit && Object.is(owner, documentKey) && section === sectionIndex)
  const validStart = $derived(
    start.trim() === '' || (/^\d+$/.test(start.trim()) && Number.isSafeInteger(Number(start))),
  )
  const startErrorId = $props.id()
  const options = [
    { value: 'decimal', label: '1, 2, 3, …' },
    { value: 'numberInDash', label: '- 1 -, - 2 -, - 3 -, …' },
    { value: 'lowerLetter', label: 'a, b, c, …' },
    { value: 'upperLetter', label: 'A, B, C, …' },
    { value: 'lowerRoman', label: 'i, ii, iii, …' },
    { value: 'upperRoman', label: 'I, II, III, …' },
    { value: 'chineseCounting', label: '\u4e00, \u4e8c, \u4e09, …' },
  ]
  function apply() {
    if (!writable || !validStart) return
    if (fmt === initial.fmt && start === initial.start) return onClose()
    onApply({ fmt, start: start.trim() })
  }
</script>

<Dialog {lang} label={t('appPageNumFormatTitle')} {onClose} {returnFocus}>
  <label class="pgnum-row"
    >{t('appNumberFormat')}
    <DialogDropdown
      value={fmt}
      ariaLabel={t('appNumberFormat')}
      {options}
      disabled={!writable}
      onPick={(value) => {
        fmt = value
      }}
    />
  </label>
  <label class="pgnum-row"
    >{t('appStartAt')}
    <input
      type="number"
      min="0"
      step="1"
      placeholder={t('appContinueFromPrev')}
      disabled={!writable}
      aria-invalid={!validStart}
      aria-describedby={validStart ? undefined : startErrorId}
      value={start}
      oninput={(event) => {
        start = event.currentTarget.value
      }}
    />
  </label>
  {#if !validStart}<p id={startErrorId} class="pgnum-error" role="alert">
      {t('appStartAtError')}
    </p>{/if}
  <p class="pgnum-hint">
    {t('appPgNumHintBlank')}{sectionCount > 1 ? t('appPgNumAppliesTo', { n: section + 1 }) : ''}
  </p>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={!writable || !validStart} onclick={apply}
      >{t('appOk')}</button
    >
  </div>
</Dialog>
