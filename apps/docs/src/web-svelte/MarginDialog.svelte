<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render custom margins in Svelte with shared modal focus handling. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { marginsFitPage, type PageMargins, type MarginDialogProps } from '../renderer/page-setup'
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
    onApply({ ...next }, mirror)
    onClose()
  }
</script>

<Dialog label={t('ribbonMarginDialogTitle')} {onClose} {returnFocus}>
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
            {lang}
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
    <label>
      {t('ribbonMarginPages')}
      <select
        disabled={!canEdit}
        value={mirror ? 'mirror' : 'normal'}
        onchange={(event) => {
          mirror = event.currentTarget.value === 'mirror'
        }}
      >
        <option value="normal">{t('ribbonMarginPagesNormal')}</option>
        <option value="mirror">{t('ribbonMarginPagesMirror')}</option>
      </select>
    </label>
  </div>
  {#if tooLarge}<div class="modal-error" role="alert">{t('ribbonMarginTooLarge')}</div>{/if}
  <div class="modal-actions">
    <button class="btn-ghost" onclick={onClose}>{t('appCancel')}</button>
    <button class="btn-primary" disabled={!canEdit || tooLarge} onclick={submit}
      >{t('appOk')}</button
    >
  </div>
</Dialog>
