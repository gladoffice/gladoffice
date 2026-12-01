<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { LIST_NUM_FMTS } from '@gladoffice/docs-core/editor/list-formats'
  import { numFmtSample, numberPresetLevels } from '../renderer/list-presets'
  import {
    JC_OPTIONS,
    markerExtras,
    type DefineNumberFormatDialogProps,
  } from '../renderer/list-dialog-model'
  import Frame from './ListDialogFrame.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import MarkerFontFields from './ListMarkerFontFields.svelte'
  import LevelPreview from './ListLevelPreview.svelte'
  let {
    ilvl = 0,
    initial,
    editor,
    canEdit = true,
    returnFocus,
    onApply,
    onClose,
    lang,
  }: DefineNumberFormatDialogProps & { lang: Lang } = $props()
  let level = $state<CustomNumberingLevel>(
    untrack(() => ({
      ...(initial ?? {
        numFmt: 'decimal',
        lvlText: '%1.',
        indentLeft: 720,
        hanging: 360,
        start: 1,
      }),
    })),
  )
  const t = (key: StringKey) => translate(lang, key)
  const patch = (next: Partial<CustomNumberingLevel>) => {
    level = { ...level, ...next }
  }
  const formats = $derived.by(() => {
    const values: string[] = [...LIST_NUM_FMTS]
    if (!values.includes(level.numFmt)) values.unshift(level.numFmt)
    return values.map((value) => ({ value, label: numFmtSample(value) }))
  })
</script>

<Frame
  command="dialog.define-number-format"
  title={t('ribbonDefineNewNumber')}
  class="list-number-dialog"
  {editor}
  {canEdit}
  {returnFocus}
  {onClose}
  {lang}
  onApply={() =>
    onApply(
      numberPresetLevels(
        level.numFmt,
        level.lvlText,
        { ...markerExtras(level), start: level.start ?? 1 },
        ilvl,
      ),
    )}
>
  {#snippet children(allowed)}
    <label class="fld"
      ><span>{t('ribbonListNumStyle')}</span><span class="list-dialog-fmt"
        ><Dropdown
          value={level.numFmt}
          ariaLabel={t('ribbonListNumStyle')}
          options={formats}
          onPick={(numFmt) => patch({ numFmt })}
        /></span
      ></label
    >
    <label class="fld list-dialog-num"
      ><span>{t('ribbonListStartAt')}</span><input
        type="number"
        min={0}
        value={level.start ?? 1}
        oninput={(event) => {
          const start = Math.max(0, Math.floor(Number(event.currentTarget.value) || 0))
          event.currentTarget.value = String(start)
          patch({ start })
        }}
      /></label
    >
    <label class="fld"
      ><span>{t('ribbonListFormatText')}</span><input
        value={level.lvlText}
        aria-label={t('ribbonListFormatText')}
        oninput={(event) => patch({ lvlText: event.currentTarget.value })}
      /></label
    >
    <MarkerFontFields {level} onChange={patch} {lang} canEdit={allowed} {editor} />
    <label class="fld"
      ><span>{t('ribbonListAlignment')}</span><Dropdown
        value={level.lvlJc ?? 'left'}
        ariaLabel={t('ribbonListAlignment')}
        options={JC_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) }))}
        onPick={(lvlJc) => patch({ lvlJc: lvlJc as CustomNumberingLevel['lvlJc'] })}
      /></label
    >
    <LevelPreview levels={[level]} {lang} />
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
    .fld > input,
    .list-dialog-fmt,
    .fld > :global(.gs-dd) {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      max-width: 100%;
    }
  }
</style>
