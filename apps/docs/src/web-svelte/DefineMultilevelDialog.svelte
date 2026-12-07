<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { styleLabel } from '../renderer/style-gallery'
  import { LIST_NUM_FMTS } from '@gladoffice/docs-core/editor/list-formats'
  import { numFmtSample, previewLevelText } from '../renderer/list-presets'
  import { MULTILEVEL_LIBRARY } from '../renderer/multilevel-library'
  import {
    JC_OPTIONS,
    SUFF_OPTIONS,
    MAX_LIST_TWIPS,
    padLevels,
    type DefineMultilevelDialogProps,
  } from '../renderer/list-dialog-model'
  import Frame from './ListDialogFrame.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import LengthInput from './LengthInput.svelte'
  import MarkerFontFields from './ListMarkerFontFields.svelte'
  let {
    initial,
    styles,
    editor,
    canEdit = true,
    returnFocus,
    onApply,
    onClose,
    lang,
  }: DefineMultilevelDialogProps & { lang: Lang } = $props()
  let levels = $state<CustomNumberingLevel[]>(
    untrack(() =>
      padLevels(initial?.length ? initial : MULTILEVEL_LIBRARY[1]).map((level) => ({ ...level })),
    ),
  )
  let active = $state(0)
  let legal = $state(untrack(() => levels.some((level) => level.isLgl)))
  const level = $derived(levels[active])
  const t: TFunc = (key, values) => translate(lang, key, values)
  const styleOptions = $derived([
    { value: '', label: t('ribbonNoStyle') },
    ...styles
      .filter((style) => style.type === 'paragraph' && !style.semiHidden)
      .map((style) => ({
        value: style.styleId,
        label: style.name ? styleLabel(style, t) : style.styleId,
      })),
  ])
  const restartOptions = $derived([
    { value: '-1', label: t('ribbonAuto') },
    { value: '0', label: t('ribbonRestartNever') },
    ...Array.from({ length: active }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
  ])
  const formats = $derived.by(() => {
    const values: string[] = ['bullet', ...LIST_NUM_FMTS]
    if (!values.includes(level.numFmt)) values.unshift(level.numFmt)
    return values.map((value) => ({ value, label: numFmtSample(value) }))
  })
  function update(patch: Partial<CustomNumberingLevel>) {
    levels = levels.map((level, i) => (i === active ? { ...level, ...patch } : level))
  }
</script>

<Frame
  command="dialog.define-multilevel"
  title={t('ribbonDefineNewList')}
  class="list-define-modal"
  {editor}
  {canEdit}
  {returnFocus}
  {onClose}
  {lang}
  onApply={() => onApply(levels.map((level) => ({ ...level, isLgl: legal ? true : undefined })))}
>
  {#snippet children(allowed, _isCurrent, submit)}
    <div class="list-define-layout">
      <div class="list-define-levels" role="listbox" aria-label={t('ribbonListLevel')}>
        {#each levels as _item, i (i)}
          <button
            type="button"
            role="option"
            aria-selected={active === i}
            class:selected={active === i}
            style:padding-left={`${8 + i * 10}px`}
            onclick={() => {
              active = i
            }}
          >
            <span class="list-define-level-no">{i + 1}</span>
            <span class="list-define-level-text"
              >{previewLevelText(
                levels.map((level) => ({ ...level, isLgl: legal ? true : undefined })),
                i,
              )}</span
            >
          </button>
        {/each}
      </div>
      <div class="list-define-fields">
        <label class="fld"
          ><span>{t('ribbonListNumStyle')}</span><span class="list-dialog-fmt"
            ><Dropdown
              value={level.numFmt}
              ariaLabel={t('ribbonListNumStyle')}
              options={formats}
              onPick={(numFmt) =>
                update({
                  numFmt,
                  lvlText:
                    numFmt === 'bullet'
                      ? '•'
                      : level.lvlText.includes('%')
                        ? level.lvlText
                        : `%${active + 1}.`,
                })}
            /></span
          ></label
        >
        <label class="fld"
          ><span>{t('ribbonListFormatText')}</span><input
            value={level.lvlText}
            aria-label={t('ribbonListFormatText')}
            data-field="lvlText"
            oninput={(event) => update({ lvlText: event.currentTarget.value })}
          /></label
        >
        <div class="list-define-grid">
          <label class="fld list-dialog-num"
            ><span>{t('ribbonListStartAt')}</span><input
              type="number"
              min={0}
              value={level.start ?? 1}
              oninput={(event) => {
                const start = Math.max(0, Math.floor(Number(event.currentTarget.value) || 0))
                event.currentTarget.value = String(start)
                update({ start })
              }}
            /></label
          >
          {#key active}
            <label class="fld list-dialog-num"
              ><span>{t('ribbonNumberPosition')}</span><LengthInput
                value={Math.max(0, level.indentLeft - (level.hanging ?? 0))}
                min={0}
                max={MAX_LIST_TWIPS}
                ariaLabel={t('ribbonNumberPosition')}
                live
                onCommit={(twips) => {
                  const marker = Math.min(twips ?? 0, level.indentLeft)
                  update({ hanging: level.indentLeft - marker })
                }}
                onEnter={submit}
              /></label
            >
            <label class="fld list-dialog-num"
              ><span>{t('ribbonTextIndent')}</span><LengthInput
                value={level.indentLeft}
                min={0}
                max={MAX_LIST_TWIPS}
                ariaLabel={t('ribbonTextIndent')}
                live
                onCommit={(twips) => {
                  const marker = Math.max(0, level.indentLeft - (level.hanging ?? 0))
                  const indentLeft = twips ?? 0
                  update({ indentLeft, hanging: Math.max(0, indentLeft - marker) })
                }}
                onEnter={submit}
              /></label
            >
          {/key}
          <label class="fld"
            ><span>{t('ribbonFollowNumberWith')}</span><Dropdown
              value={level.suff ?? 'tab'}
              ariaLabel={t('ribbonFollowNumberWith')}
              options={SUFF_OPTIONS.map((option) => ({
                value: option.value,
                label: t(option.labelKey),
              }))}
              onPick={(suff) => update({ suff: suff as CustomNumberingLevel['suff'] })}
            /></label
          >
          <label class="fld"
            ><span>{t('ribbonListAlignment')}</span><Dropdown
              value={level.lvlJc ?? 'left'}
              ariaLabel={t('ribbonListAlignment')}
              options={JC_OPTIONS.map((option) => ({
                value: option.value,
                label: t(option.labelKey),
              }))}
              onPick={(lvlJc) => update({ lvlJc: lvlJc as CustomNumberingLevel['lvlJc'] })}
            /></label
          >
          <label class="fld"
            ><span>{t('ribbonLinkLevelToStyle')}</span><Dropdown
              value={level.pStyle ?? ''}
              ariaLabel={t('ribbonLinkLevelToStyle')}
              options={styleOptions}
              onPick={(pStyle) => update({ pStyle: pStyle || undefined })}
            /></label
          >
          <label class="fld"
            ><span>{t('ribbonRestartAfterLevel')}</span><Dropdown
              value={String(level.lvlRestart ?? -1)}
              ariaLabel={t('ribbonRestartAfterLevel')}
              options={restartOptions}
              onPick={(value) => update({ lvlRestart: value === '-1' ? undefined : Number(value) })}
            /></label
          >
        </div>
        <MarkerFontFields {level} onChange={update} {lang} canEdit={allowed} {editor} />
        <label class="font-check"
          ><input type="checkbox" bind:checked={legal} /><span
            >{t('ribbonLegalStyleNumbering')}</span
          ></label
        >
      </div>
    </div>
  {/snippet}
</Frame>

<style>
  @media (max-width: 640px) {
    .list-define-layout,
    .list-define-grid,
    .list-define-fields :global(.list-dialog-font) {
      grid-template-columns: minmax(0, 1fr);
    }
    .list-define-levels,
    .list-define-fields {
      min-width: 0;
    }
    .list-define-levels {
      max-height: 144px;
    }
    .list-define-fields :global(.fld) {
      min-width: 0;
      flex-wrap: wrap;
      gap: 6px;
    }
    .list-define-fields :global(.fld > span:first-child) {
      flex: 1 1 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .list-define-fields :global(.fld > input:not([type='color'])),
    .list-define-fields :global(.fld > .len-box),
    .list-define-fields :global(.len-box > .len-input),
    .list-define-fields :global(.list-dialog-fmt),
    .list-define-fields :global(.list-dialog-fontname),
    .list-define-fields :global(.gs-dd) {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      max-width: 100%;
    }
    .list-define-fields :global(.font-check) {
      min-width: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
