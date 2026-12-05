<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { StyleInfo, StyleUpsert } from '@gladoffice/docx-engine'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
  import { loadGladOfficeFonts } from '../renderer/gladoffice-fonts'
  import { styleLabel, type StyleMap } from '../renderer/style-gallery'
  import {
    ALIGNS,
    styleIdFor,
    upsertFromForm,
    type Align,
    type StyleFormValues,
  } from '../renderer/style-form'
  import { LINE_SPACINGS } from '../renderer/paragraph-group'
  import Dialog from './Dialog.svelte'
  import FontField from './FontField.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'

  let {
    target,
    initial,
    styles,
    pending,
    lang,
    canEdit = true,
    returnFocus,
    documentFamilies = () => [],
    onSubmit,
    onClose,
  }: {
    target: StyleInfo | null
    initial: StyleFormValues
    styles: StyleMap
    pending: Readonly<Record<string, StyleUpsert>>
    lang: Lang
    canEdit?: boolean
    returnFocus?: HTMLElement | null
    /** the document's fonts, for the font picker */
    documentFamilies?: () => readonly string[]
    onSubmit(up: StyleUpsert): void
    onClose(): void
  } = $props()
  let values = $state(untrack(() => ({ ...initial })))
  let touched = $state<Set<keyof StyleFormValues>>(new Set())
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key)
  const creating = $derived(target === null)
  const bases = $derived(
    [...styles.values()].filter(
      (s) => s.type === values.type && !s.linkedCharShell && s.styleId !== target?.styleId,
    ),
  )
  const name = $derived(values.name.trim())
  // a name the user has not changed is not written, so it cannot clash
  const nameTaken = $derived(
    !!name &&
      (creating || touched.has('name')) &&
      ([...styles.values()].some(
        (s) => s.styleId !== target?.styleId && s.name.toLowerCase() === name.toLowerCase(),
      ) ||
        Object.values(pending).some(
          (up) =>
            up.styleId !== target?.styleId &&
            (up.name ?? styles.get(up.styleId)?.name ?? up.styleId).toLowerCase() ===
              name.toLowerCase(),
        )),
  )
  const canSubmit = $derived(canEdit && !!name && !nameTaken)
  function set<F extends keyof StyleFormValues>(field: F, value: StyleFormValues[F]) {
    values[field] = value
    touched = new Set(touched).add(field)
  }
  function submit() {
    if (!canSubmit) return
    const id =
      target?.styleId ??
      styleIdFor(name, (candidate) => styles.has(candidate) || candidate in pending)
    onSubmit(upsertFromForm(id, values, creating ? 'all' : touched, creating))
  }
</script>

<Dialog
  {lang}
  label={t(creating ? 'ribbonStyleDialogNew' : 'ribbonStyleDialogModify')}
  class="style-dialog"
  {onClose}
  {returnFocus}
>
  <div class="font-dialog-row">
    <label
      >{t('ribbonStyleDialogName')}
      <input
        value={values.name}
        oninput={(event) => set('name', event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
      />
    </label>
    <label
      >{t('ribbonStyleDialogType')}
      <select
        value={values.type}
        disabled={!creating}
        onchange={(event) => {
          set('type', event.currentTarget.value as StyleFormValues['type'])
          set('basedOn', null)
        }}
      >
        <option value="paragraph">{t('ribbonStyleTypeParagraph')}</option>
        <option value="character">{t('ribbonStyleTypeCharacter')}</option>
      </select>
    </label>
  </div>
  {#if nameTaken}<div class="style-dialog-error">{t('ribbonStyleDialogNameTaken')}</div>{/if}
  <div class="font-dialog-row">
    <label
      >{t('ribbonStyleDialogBasedOn')}
      <select
        value={values.basedOn ?? ''}
        onchange={(event) => set('basedOn', event.currentTarget.value || null)}
      >
        <option value="">{t('ribbonStyleDialogNoBase')}</option>
        {#each bases as base (base.styleId)}<option value={base.styleId}
            >{styleLabel(base, t)}</option
          >{/each}
      </select>
    </label>
  </div>
  <div class="font-dialog-row">
    <label
      >{t('appFontTabFont')}<FontField
        value={values.font}
        label={t('appFontTabFont')}
        {lang}
        placeholder="&#8212;"
        {documentFamilies}
        onPick={(family) => {
          loadGladOfficeFonts([family])
          set('font', family)
        }}
      /></label
    >
    <label class="style-dialog-num"
      >{t('appFontSizeLabel')}
      <UnitField
        value={values.sizePt}
        unit="pt"
        min={1}
        max={1638}
        step={0.5}
        decimals={1}
        allowEmpty
        oninput={(value) => set('sizePt', value)}
        onCommit={(value) => set('sizePt', value)}
      />
    </label>
    <label class="font-check"
      ><input
        type="checkbox"
        checked={values.bold}
        onchange={(event) => set('bold', event.currentTarget.checked)}
      />{t('appFontBold')}</label
    >
    <label class="font-check"
      ><input
        type="checkbox"
        checked={values.italic}
        onchange={(event) => set('italic', event.currentTarget.checked)}
      />{t('appFontItalic')}</label
    >
    <label class="style-dialog-color"
      >{t('appFontColor')}
      <input
        type="color"
        class="font-color-input"
        value={`#${values.color || '000000'}`}
        oninput={(event) => set('color', event.currentTarget.value.slice(1).toUpperCase())}
      />
    </label>
  </div>
  {#if values.type === 'paragraph'}
    <div class="font-dialog-row">
      <label
        >{t('appAlignment')}
        <select
          value={values.align ?? ''}
          onchange={(event) => set('align', (event.currentTarget.value || null) as Align | null)}
        >
          <option value="">&#8212;</option>
          {#each ALIGNS as align (align)}
            <option value={align}
              >{t(
                align === 'left'
                  ? 'appAlignLeft'
                  : align === 'center'
                    ? 'appAlignCenter'
                    : align === 'right'
                      ? 'appAlignRight'
                      : 'appAlignJustify',
              )}</option
            >
          {/each}
        </select>
      </label>
      <label class="style-dialog-num"
        >{t('appSpaceBefore')}
        <UnitField
          value={values.spaceBeforePt}
          unit="pt"
          min={0}
          decimals={1}
          allowEmpty
          oninput={(value) => set('spaceBeforePt', value)}
          onCommit={(value) => set('spaceBeforePt', value)}
        />
      </label>
      <label class="style-dialog-num"
        >{t('appSpaceAfter')}
        <UnitField
          value={values.spaceAfterPt}
          unit="pt"
          min={0}
          decimals={1}
          allowEmpty
          oninput={(value) => set('spaceAfterPt', value)}
          onCommit={(value) => set('spaceAfterPt', value)}
        />
      </label>
      <label class="style-dialog-num"
        >{t('appLineSpacingLabel')}
        <select
          value={values.lineSpacing ?? ''}
          onchange={(event) =>
            set(
              'lineSpacing',
              event.currentTarget.value === '' ? null : Number(event.currentTarget.value),
            )}
        >
          <option value="">&#8212;</option>
          {#each LINE_SPACINGS as value (value)}<option {value}>{value}</option>{/each}
        </select>
      </label>
    </div>
  {/if}
  <div
    class="style-dialog-preview"
    style:font-family={values.font ? cssFontFamily(values.font) : undefined}
    style:font-size={values.sizePt ? `${Math.min(28, Math.max(9, values.sizePt))}px` : undefined}
    style:font-weight={values.bold ? 700 : 400}
    style:font-style={values.italic ? 'italic' : 'normal'}
    style:color={values.color ? `#${values.color}` : undefined}
    style:text-align={values.align ?? undefined}
  >
    AaBbCcYyZz
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={!canSubmit} onclick={submit}
      >{t('appOk')}</button
    >
  </div>
</Dialog>

<style>
  @media (max-width: 639px) {
    .font-dialog-row {
      flex-wrap: wrap;
    }
    .font-dialog-row > label {
      min-width: 0;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .font-dialog-row > label:not(.font-check) {
      flex-basis: 120px;
    }
    .font-dialog-row select,
    .font-dialog-row input:not([type='checkbox']) {
      min-width: 0;
      max-width: 100%;
    }
    .font-check {
      white-space: normal;
    }
    .font-check input[type='checkbox'] {
      flex: none;
    }
  }
</style>
