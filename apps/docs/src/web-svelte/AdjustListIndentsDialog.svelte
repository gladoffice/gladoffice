<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    MAX_LIST_TWIPS,
    SUFF_OPTIONS,
    type Suff,
    type AdjustListIndentsDialogProps,
  } from '../renderer/list-dialog-model'
  import Frame from './ListDialogFrame.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import LengthInput from './LengthInput.svelte'
  let {
    level,
    editor,
    canEdit = true,
    returnFocus,
    onApply,
    onClose,
    lang,
  }: AdjustListIndentsDialogProps & { lang: Lang } = $props()
  let touched = false
  let markerTwips = $state(untrack(() => Math.max(0, level.indentLeft - (level.hanging ?? 0))))
  let textTwips = $state(untrack(() => level.indentLeft))
  let suff = $state<Suff>(untrack(() => level.suff ?? 'tab'))
  let addTab = $state(untrack(() => level.tabStop !== undefined))
  let tabTwips = $state(untrack(() => level.tabStop ?? level.indentLeft))
  const t = (key: StringKey) => translate(lang, key)
</script>

<Frame
  command="dialog.adjust-list-indents"
  title={t('ribbonAdjustListIndents')}
  class="list-indents-dialog"
  {editor}
  {canEdit}
  {returnFocus}
  {onClose}
  {lang}
  onApply={() => {
    if (!touched) return onClose()
    onApply({
      indentLeft: textTwips,
      hanging: textTwips - Math.min(markerTwips, textTwips),
      suff,
      tabStop: suff === 'tab' && addTab ? tabTwips : undefined,
    })
  }}
>
  {#snippet children(_allowed, _isCurrent, submit)}
    <label class="fld list-dialog-num"
      ><span>{t('ribbonNumberPosition')}</span><LengthInput
        value={markerTwips}
        min={0}
        max={MAX_LIST_TWIPS}
        ariaLabel={t('ribbonNumberPosition')}
        live
        onCommit={(twips) => {
          touched = true
          markerTwips = twips ?? 0
        }}
        onEnter={submit}
      /></label
    >
    <label class="fld list-dialog-num"
      ><span>{t('ribbonTextIndent')}</span><LengthInput
        value={textTwips}
        min={0}
        max={MAX_LIST_TWIPS}
        ariaLabel={t('ribbonTextIndent')}
        live
        onCommit={(twips) => {
          touched = true
          textTwips = twips ?? 0
        }}
        onEnter={submit}
      /></label
    >
    <label class="fld"
      ><span>{t('ribbonFollowNumberWith')}</span><Dropdown
        value={suff}
        ariaLabel={t('ribbonFollowNumberWith')}
        options={SUFF_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        onPick={(value) => {
          touched = true
          suff = value as Suff
        }}
      /></label
    >
    <label class="font-check"
      ><input
        type="checkbox"
        disabled={suff !== 'tab'}
        checked={suff === 'tab' && addTab}
        onchange={(event) => {
          touched = true
          addTab = event.currentTarget.checked
        }}
      /><span>{t('ribbonAddTabStopAt')}</span></label
    >
    {#if suff === 'tab' && addTab}<label class="fld list-dialog-num"
        ><span>{t('ribbonAddTabStopAt')}</span><LengthInput
          value={tabTwips}
          min={0}
          max={MAX_LIST_TWIPS}
          ariaLabel={t('ribbonAddTabStopAt')}
          live
          onCommit={(twips) => {
            touched = true
            tabTwips = twips ?? 0
          }}
          onEnter={submit}
        /></label
      >{/if}
  {/snippet}
</Frame>

<style>
  @media (max-width: 639px) {
    .fld {
      min-width: 0;
      flex-wrap: wrap;
      gap: 6px;
    }
    .fld > span:first-child {
      flex: 1 1 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .fld > :global(input),
    .fld > :global(.gs-dd) {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      max-width: 100%;
    }
    .font-check {
      min-width: 0;
      white-space: normal;
    }
    .font-check > span {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .font-check > input {
      flex-shrink: 0;
    }
  }
</style>
