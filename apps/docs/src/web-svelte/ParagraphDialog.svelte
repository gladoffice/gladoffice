<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    createFormatDialogSession,
    type ParagraphDialogProps,
  } from '../renderer/format-dialog-session.svelte'
  import {
    paragraphDraft,
    outlineLevelOf,
    applyParagraphDraft,
    type AlignValue,
    type FlagKey,
    type ParagraphDraft,
    type ParagraphField,
  } from '../renderer/paragraph-dialog-model'
  import { normalSizeOf } from '@gladoffice/docs-core/editor/para-units'
  import { lineUnitTwips } from '@gladoffice/docx-engine'
  import { convertUnit, type Unit } from '@gladoffice/ui/units'
  import { pickSpecial, type SpecialIndent } from '../renderer/components/paragraph-special-indent'
  import {
    pickLineSpacing,
    type LineSpacingChoice,
  } from '../renderer/components/paragraph-line-spacing'
  import Dialog from './Dialog.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import LengthInput from './LengthInput.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'

  let {
    editor,
    onClose,
    styles,
    blocks,
    docDefaults,
    pageWidth = 12240,
    docGrid,
    lang,
    canEdit = true,
    returnFocus,
  }: ParagraphDialogProps & { lang: Lang } = $props()
  const session = createFormatDialogSession(
    () => editor,
    () => canEdit,
  )
  const initial = untrack(() =>
    paragraphDraft(session.target, styles, session.target === editor ? blocks : undefined),
  )
  const outlineEditable = outlineLevelOf(session.target).editable
  let draft = $state(structuredClone(initial))
  const touched = new Set<ParagraphField>()
  let tab = $state<'indents' | 'breaks'>('indents')
  const t: TFunc = (key, params) => translate(lang, key, params)
  const disabled = $derived(!session.writable)
  const aligns: [AlignValue, StringKey][] = [
    ['left', 'appAlignLeft'],
    ['center', 'appAlignCenter'],
    ['right', 'appAlignRight'],
    ['justify', 'appAlignJustify'],
  ]
  const lines: [LineSpacingChoice, StringKey][] = [
    ['single', 'appLineSingle'],
    ['oneHalf', 'appLine15'],
    ['double', 'appLineDouble'],
    ['atLeast', 'appLineAtLeast'],
    ['exact', 'appLineExactly'],
    ['multiple', 'appLineMultiple'],
  ]
  const specials: [SpecialIndent, StringKey][] = [
    ['none', 'appParaSpecialNone'],
    ['firstLine', 'appParaSpecialFirstLine'],
    ['hanging', 'appParaSpecialHanging'],
  ]
  const flags: [FlagKey, StringKey][] = [
    ['widowControl', 'appParaWidowControl'],
    ['keepNext', 'appParaKeepWithNext'],
    ['keepLines', 'appParaKeepLines'],
    ['suppressLineNumbers', 'appParaSuppressLineNumbers'],
    ['pageBreakBefore', 'appParaPageBreakBefore'],
  ]
  const indents = [
    ['indentLeft', 'appIndentLeft'],
    ['indentRight', 'appIndentRight'],
  ] as const
  const spaces = [
    ['spaceBefore', 'appSpaceBefore'],
    ['spaceAfter', 'appSpaceAfter'],
  ] as const
  function apply() {
    if (!session.valid()) return
    applyParagraphDraft(session.target, draft, touched, {
      normalHalfPoints: styles && normalSizeOf({ styles, docDefaults }),
      lineTwips: lineUnitTwips(docGrid),
    })
    onClose()
  }
  function setLinePt(pt: number) {
    draft.line.pt = pt
    touched.add('line')
  }
  function setLineMultiple(multiple: number) {
    draft.line.multiple = Math.round(multiple * 100) / 100
    touched.add('line')
  }
  function setSpace(key: (typeof spaces)[number][0], pt: number) {
    draft[key] = pt
    touched.add(key)
  }
  type CharsKey = keyof ParagraphDraft['chars']
  function setChars(key: CharsKey, chars: number) {
    draft.chars[key] = Math.min(100, Math.max(-100, chars))
    touched.add(key)
  }
  /** a length typed into a field in characters: back to the length field, in twips */
  function fromLength(key: CharsKey, value: number, unit: Unit, set: (twips: number) => void) {
    const inches = convertUnit(value, unit, 'in')
    if (inches === null) return
    delete draft.chars[key]
    set(Math.round(inches * 1440))
    touched.add(key)
  }
</script>

{#snippet charsField(key: CharsKey, label: StringKey, set: (twips: number) => void)}
  <UnitField
    value={draft.chars[key] ?? 0}
    unit="ch"
    switchTo={['pt', 'cm', 'mm', 'in']}
    {lang}
    onSwitch={(value, unit) => fromLength(key, value, unit, set)}
    min={key === 'special' ? 0 : -100}
    max={100}
    decimals={2}
    {disabled}
    label={t(label)}
    onCommit={(value) => setChars(key, value ?? 0)}
    onRetyped={() => touched.add(key)}
    onEnter={apply}
  />
{/snippet}

<Dialog
  {lang}
  label={t('appParagraph')}
  class="paragraph-dialog"
  {onClose}
  returnFocus={returnFocus ?? session.target.view.dom}
>
  <div class="dlg-tabs" role="tablist" aria-label={t('appParagraph')} {@attach tabList}>
    {#each ['indents', 'breaks'] as kind}
      <button
        type="button"
        role="tab"
        aria-selected={tab === kind}
        class:active={tab === kind}
        onclick={() => {
          tab = kind as typeof tab
        }}>{t(kind === 'indents' ? 'appParaTabIndents' : 'appParaTabBreaks')}</button
      >
    {/each}
  </div>
  <div role="tabpanel">
    {#if tab === 'breaks'}
      <div class="para-checks">
        {#each flags as [key, label]}
          <label class="font-check"
            ><input
              type="checkbox"
              {disabled}
              bind:checked={draft.flags[key]}
              onchange={() => touched.add(key)}
            />{t(label)}</label
          >
        {/each}
      </div>
    {:else}
      <div class="font-dialog-row">
        <label
          >{t('appAlignment')}<Dropdown
            value={draft.align}
            field="align"
            ariaLabel={t('appAlignment')}
            {disabled}
            options={aligns.map(([value, key]) => ({ value, label: t(key) }))}
            onPick={(value) => {
              touched.add('align')
              draft.align = value as AlignValue
            }}
          /></label
        >
        <label
          >{t('appLineSpacingLabel')}<Dropdown
            value={draft.line.choice}
            ariaLabel={t('appLineSpacingLabel')}
            {disabled}
            options={lines.map(([value, key]) => ({ value, label: t(key) }))}
            onPick={(value) => {
              draft.line = pickLineSpacing(draft.line, value as LineSpacingChoice)
              touched.add('line')
            }}
          /></label
        >
        <label
          >{t('appParaOutlineLevel')}<Dropdown
            value={String(draft.outline)}
            ariaLabel={t('appParaOutlineLevel')}
            disabled={disabled || !outlineEditable}
            options={[
              { value: '0', label: t('appParaOutlineBody') },
              ...Array.from({ length: 9 }, (_, index) => ({
                value: String(index + 1),
                label: t('appParaOutlineLevelN', { n: index + 1 }),
              })),
            ]}
            onPick={(value) => {
              draft.outline = Number(value)
              touched.add('outline')
            }}
          /></label
        >
      </div>
      <div class="font-dialog-row">
        <label
          >{t('appLineValue')}<span class="para-num">
            {#if draft.line.choice === 'exact' || draft.line.choice === 'atLeast'}
              <UnitField
                value={draft.line.pt}
                unit="pt"
                min={1}
                max={1584}
                step={0.5}
                decimals={1}
                {disabled}
                label={t('appLineValue')}
                oninput={(value) => setLinePt(value)}
                onCommit={(value) => setLinePt(value ?? 12)}
                onEnter={apply}
              />
            {:else}
              <UnitField
                value={draft.line.choice === 'multiple' ? draft.line.multiple : null}
                unit="×"
                min={0.06}
                max={132}
                step={0.01}
                disabled={disabled || draft.line.choice !== 'multiple'}
                label={t('appLineValue')}
                oninput={(value) => setLineMultiple(value)}
                onCommit={(value) => setLineMultiple(value ?? 1)}
                onEnter={apply}
              />
            {/if}
          </span></label
        >
      </div>
      <div class="font-dialog-row">
        {#each indents as [key, label]}
          <label
            >{t(label)}<span class="para-num"
              >{#if draft.chars[key] !== undefined}{@render charsField(key, label, (twips) => {
                  draft[key] = twips
                })}{:else}<LengthInput
                  value={draft[key]}
                  min={-pageWidth}
                  max={pageWidth}
                  {disabled}
                  ariaLabel={t(label)}
                  onRetyped={() => touched.add(key)}
                  onCommit={(value) => {
                    draft[key] = value ?? 0
                    touched.add(key)
                  }}
                  onChars={(chars) => setChars(key, chars)}
                  onEnter={apply}
                />{/if}</span
            ></label
          >
        {/each}
      </div>
      <div class="font-dialog-row">
        <label
          >{t('appParaSpecial')}<Dropdown
            value={draft.special.special}
            ariaLabel={t('appParaSpecial')}
            {disabled}
            options={specials.map(([value, key]) => ({ value, label: t(key) }))}
            onPick={(value) => {
              draft.special = pickSpecial(draft.special, value as SpecialIndent)
              touched.add('special')
            }}
          /></label
        >
        <label
          >{t('appParaBy')}<span class="para-num"
            >{#if draft.chars.special !== undefined && draft.special.special !== 'none'}{@render charsField(
                'special',
                'appParaBy',
                (twips) => {
                  draft.special.by = twips
                },
              )}{:else}<LengthInput
                value={draft.special.special === 'none' ? null : draft.special.by}
                min={0}
                max={pageWidth}
                disabled={disabled || draft.special.special === 'none'}
                ariaLabel={t('appParaBy')}
                onRetyped={() => touched.add('special')}
                onCommit={(value) => {
                  draft.special.by = value ?? 0
                  touched.add('special')
                }}
                onChars={(chars) => setChars('special', Math.abs(chars))}
                onEnter={apply}
              />{/if}</span
          ></label
        >
      </div>
      <div class="font-dialog-row">
        {#each spaces as [key, label]}
          <label
            >{t(label)}<span class="para-num"
              ><UnitField
                value={draft[key]}
                unit={draft.spaceUnits[key]}
                switchTo={draft.spaceUnits[key] === 'pt' ? ['line'] : ['pt']}
                {lang}
                onSwitch={(value, unit) => {
                  draft.spaceUnits[key] = unit === 'line' ? 'line' : 'pt'
                  setSpace(key, Math.min(unit === 'line' ? 100 : 400, Math.max(0, value)))
                }}
                min={0}
                max={draft.spaceUnits[key] === 'line' ? 100 : 400}
                decimals={draft.spaceUnits[key] === 'line' ? 2 : 1}
                {disabled}
                label={t(label)}
                oninput={(value) => setSpace(key, value)}
                onCommit={(value) => setSpace(key, value ?? 0)}
                onEnter={apply}
              /></span
            ></label
          >
        {/each}
      </div>
      <div class="para-checks">
        <label class="font-check"
          ><input
            type="checkbox"
            {disabled}
            bind:checked={draft.flags.contextualSpacing}
            onchange={() => touched.add('contextualSpacing')}
          />{t('appParaNoSpaceSameStyle')}</label
        >
      </div>
    {/if}
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button
      class="gladoffice-dialog-primary"
      data-command="dialog.paragraph"
      {disabled}
      onclick={apply}>{t('appOk')}</button
    >
  </div>
</Dialog>

<style>
  .font-dialog-row {
    flex-wrap: wrap;
  }

  .font-dialog-row > label {
    flex-basis: 120px;
    overflow-wrap: anywhere;
  }

  .dlg-tabs button {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .para-checks {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  }

  .para-checks > .font-check:only-child {
    grid-column: 1 / -1;
  }

  .font-check {
    min-width: 0;
    white-space: normal;
    align-items: flex-start;
  }

  .font-check input {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .para-num :global(input) {
    min-width: 0;
  }

  :global(.paragraph-dialog .gs-dd-btn) {
    height: auto;
    min-height: 34px;
    padding-block: 6px;
    text-align: start;
  }

  :global(.paragraph-dialog .gs-dd-value) {
    white-space: normal;
    overflow: visible;
    overflow-wrap: anywhere;
  }
</style>
