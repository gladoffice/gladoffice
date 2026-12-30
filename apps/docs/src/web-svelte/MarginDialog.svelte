<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { marginsFitPage, type PageMargins, type MarginDialogProps } from '../renderer/page-setup'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import Dialog from './Dialog.svelte'
  import LengthInput from './LengthInput.svelte'

  let {
    canEdit = true,
    returnFocus,
    margins,
    mirror: initialMirror,
    pageWidth,
    pageHeight,
    onApply,
    onClose,
    lang,
  }: MarginDialogProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  let next = $state(untrack(() => ({ ...margins })))
  let mirror = $state(untrack(() => initialMirror))
  const tooLarge = $derived(!marginsFitPage(next, pageWidth, pageHeight))
  const rows: [keyof PageMargins, StringKey][][] = [
    [
      ['top', 'ribbonMarginTop'],
      ['bottom', 'ribbonMarginBottom'],
    ],
    [
      ['left', 'ribbonMarginLeft'],
      ['right', 'ribbonMarginRight'],
    ],
  ]
  function label(side: keyof PageMargins, key: StringKey) {
    return t(
      mirror && side === 'left'
        ? 'ribbonMarginInside'
        : mirror && side === 'right'
          ? 'ribbonMarginOutside'
          : key,
    )
  }
  function submit() {
    if (!canEdit || tooLarge) return
    if (mirror !== initialMirror || rows.flat().some(([side]) => next[side] !== margins[side]))
      onApply({ ...next }, mirror)
    onClose()
  }
</script>

<Dialog {lang} label={t('ribbonMarginDialogTitle')} {onClose} {returnFocus}>
  {#each rows as row}
    <div class="modal-row margin-row">
      {#each row as [side, key]}
        <label>
          {label(side, key)}
          <LengthInput
            disabled={!canEdit}
            value={next[side]}
            min={0}
            max={side === 'left' || side === 'right' ? pageWidth : pageHeight}
            ariaLabel={label(side, key)}
            live
            onCommit={(value) => {
              next[side] = value ?? 0
            }}
            onEnter={submit}
          />
        </label>
      {/each}
    </div>
  {/each}
  <div class="modal-row margin-row">
    <div class="select-field">
      {t('ribbonMarginPages')}
      <Select
        label={t('ribbonMarginPages')}
        disabled={!canEdit}
        value={mirror ? 'mirror' : 'normal'}
        options={[
          { value: 'normal', label: t('ribbonMarginPagesNormal') },
          { value: 'mirror', label: t('ribbonMarginPagesMirror') },
        ]}
        onchange={(event) => {
          mirror = event.currentTarget.value === 'mirror'
        }}
      />
    </div>
  </div>
  {#if tooLarge}<div class="modal-error" role="alert">{t('ribbonMarginTooLarge')}</div>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={!canEdit || tooLarge} onclick={submit}
      >{t('appOk')}</button
    >
  </div>
</Dialog>
