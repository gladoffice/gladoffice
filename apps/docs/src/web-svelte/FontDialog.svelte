<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { charScaleEm, cssFontFamily } from '@gladoffice/docs-core/line-metrics'
  import { closeHistory } from '@tiptap/pm/history'
  import { fontSizeOptionName, fontSizeOptions, parseFontSize } from '../renderer/font-sizes'
  import { documentFonts, loadGladOfficeFonts } from '../renderer/gladoffice-fonts'
  import {
    createFormatDialogSession,
    type FormatDialogProps,
  } from '../renderer/format-dialog-session.svelte'
  import {
    charSpacingFromAttrs,
    charSpacingAttrs,
    fontTabAttrs,
    selectionRanges,
    setTextStyleWithScale,
    type CharSpacingState,
    type SpacingMode,
    type PositionMode,
  } from '@gladoffice/docs-core/editor/font-dialog-model'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Dialog from './Dialog.svelte'
  import Dropdown from './DialogDropdown.svelte'
  import FontField from './FontField.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import { parseUnitValue } from '@gladoffice/ui/units'

  let {
    editor,
    onClose,
    lang,
    canEdit = true,
    returnFocus,
  }: FormatDialogProps & { lang: Lang } = $props()
  const session = createFormatDialogSession(
    () => editor,
    () => canEdit,
  )
  const target = session.target
  const attrs = target.getAttributes('docTextStyle')
  const t: TFunc = (key, params) => translate(lang, key, params)
  const id = $props.id()
  let tab = $state<'font' | 'advanced'>('font')
  let fontEastAsia = $state((attrs.font as string | null) ?? '')
  let fontLatin = $state((attrs.fontAscii as string | null) ?? '')
  let size = $state(attrs.sizeHalfPoints ? Number(attrs.sizeHalfPoints) / 2 : 11)
  let face = $state(
    target.isActive('bold')
      ? target.isActive('italic')
        ? 'boldItalic'
        : 'bold'
      : target.isActive('italic')
        ? 'italic'
        : 'regular',
  )
  let color = $state(`#${(attrs.color as string | null) ?? '000000'}`)
  let underline = $state(target.isActive('underline'))
  let strike = $state(target.isActive('strike'))
  let vertAlign = $state((attrs.vertAlign as string | null) ?? '')
  let dstrike = $state(attrs.dstrike === true)
  let caps = $state<'all' | 'small' | ''>(
    attrs.caps === 'all' || attrs.caps === 'small' ? attrs.caps : '',
  )
  let hidden = $state(attrs.vanish === true)
  let advanced = $state(
    charSpacingFromAttrs(attrs, attrs.sizeHalfPoints ? Number(attrs.sizeHalfPoints) / 2 : 11),
  )
  let touched = $state<ReadonlySet<string>>(new Set())
  const disabled = $derived(!session.writable)
  const sizeLabel = $derived(fontSizeOptionName(size, lang))
  const sizeChoices = $derived(fontSizeOptions(lang).map((option) => option.name))
  const faces: [string, StringKey][] = [
    ['regular', 'appFontRegular'],
    ['italic', 'appFontItalic'],
    ['bold', 'appFontBold'],
    ['boldItalic', 'appFontBoldItalic'],
  ]
  const spacingModes: [SpacingMode, StringKey][] = [
    ['normal', 'appCharSpacingNormal'],
    ['expanded', 'appCharSpacingExpanded'],
    ['condensed', 'appCharSpacingCondensed'],
  ]
  const positions: [PositionMode, StringKey][] = [
    ['normal', 'appCharSpacingNormal'],
    ['raised', 'appCharPositionRaised'],
    ['lowered', 'appCharPositionLowered'],
  ]
  const checks = [
    'underline',
    'strike',
    'superscript',
    'subscript',
    'dstrike',
    'small',
    'all',
    'hidden',
  ] as const
  type Check = (typeof checks)[number]
  const checkLabels: Record<Check, StringKey> = {
    underline: 'appUnderline',
    strike: 'appStrikethrough',
    superscript: 'appSuperscript',
    subscript: 'appSubscript',
    dstrike: 'appDoubleStrikethrough',
    small: 'appSmallCaps',
    all: 'appAllCaps',
    hidden: 'appHiddenText',
  }
  function checked(key: Check) {
    if (key === 'underline') return underline
    if (key === 'strike') return strike
    if (key === 'dstrike') return dstrike
    if (key === 'hidden') return hidden
    return key === 'small' || key === 'all' ? caps === key : vertAlign === key
  }
  function check(key: Check, value: boolean) {
    if (key === 'underline') underline = value
    else if (key === 'strike') strike = value
    else if (key === 'dstrike') dstrike = value
    else if (key === 'hidden') hidden = value
    else if (key === 'small' || key === 'all') caps = value ? key : ''
    else vertAlign = value ? key : ''
    touch(
      key === 'small' || key === 'all'
        ? 'caps'
        : key === 'superscript' || key === 'subscript'
          ? 'vertAlign'
          : key,
    )
  }
  function touch(key: string) {
    touched = new Set(touched).add(key)
  }
  function setAdvanced<K extends keyof CharSpacingState>(
    group: string,
    key: K,
    value: CharSpacingState[K],
  ) {
    advanced[key] = value
    touch(group)
  }
  const docFonts = () => documentFonts(editor)
  function apply() {
    if (!session.valid()) return
    const effects: Record<string, unknown> = {}
    if (touched.has('dstrike')) effects.dstrike = dstrike ? true : attrs.dstrike ? false : null
    if (touched.has('caps')) effects.caps = caps || (attrs.caps ? 'none' : null)
    if (touched.has('hidden')) {
      effects.vanish = hidden ? true : attrs.vanish ? false : null
      effects.vanishOwn = effects.vanish
    }
    const styleAttrs = {
      ...fontTabAttrs(
        { fontLatin, fontEastAsia, sizePt: size, colorHex: color, vertAlign },
        touched,
      ),
      ...effects,
      ...charSpacingAttrs(advanced, touched, attrs, Math.round(size * 2)),
    }
    if (touched.size) {
      const ranges = selectionRanges(session.initial.selection)
      let chain = target.chain().command(({ tr }) => {
        closeHistory(tr)
        return true
      })
      if (Object.keys(styleAttrs).length)
        chain = chain.command(({ tr }) => setTextStyleWithScale(tr, ranges, styleAttrs))
      if (touched.has('style')) {
        chain =
          face === 'bold' || face === 'boldItalic' ? chain.setMark('bold') : chain.unsetMark('bold')
        chain =
          face === 'italic' || face === 'boldItalic'
            ? chain.setMark('italic')
            : chain.unsetMark('italic')
      }
      if (touched.has('underline'))
        chain = underline ? chain.setMark('underline') : chain.unsetMark('underline')
      if (touched.has('strike'))
        chain = strike ? chain.setMark('strike') : chain.unsetMark('strike')
      chain.run()
      target.view.dispatch(closeHistory(target.state.tr))
      // after the marks: their chains are resolved before a GladOffice font's faces are declared
      loadGladOfficeFonts([
        ...(touched.has('fontLatin') ? [fontLatin] : []),
        ...(touched.has('fontEastAsia') ? [fontEastAsia] : []),
      ])
    }
    onClose()
  }
  const spacingPt = $derived(
    advanced.spacing === 'normal'
      ? 0
      : advanced.spacingPt * (advanced.spacing === 'condensed' ? -1 : 1),
  )
  const scaleEm = $derived(
    advanced.scalePct !== 100 ? charScaleEm(t('appFontPreviewSample'), advanced.scalePct) : 0,
  )
  const positionPt = $derived(
    advanced.position === 'normal'
      ? 0
      : advanced.positionPt * (advanced.position === 'lowered' ? -1 : 1),
  )
  const decorations = $derived(
    [
      underline ? 'underline' : '',
      strike && dstrike ? 'line-through double' : strike || dstrike ? 'line-through' : '',
      hidden ? 'underline dotted' : '',
    ]
      .filter(Boolean)
      .join(' '),
  )
</script>

<Dialog
  {lang}
  label={t('appFontDialogTitle')}
  class="font-dialog"
  {onClose}
  returnFocus={returnFocus ?? target.view.dom}
>
  <div class="dlg-tabs" role="tablist" aria-label={t('appFontDialogTitle')} {@attach tabList}>
    {#each ['font', 'advanced'] as kind}
      <button
        type="button"
        role="tab"
        aria-selected={tab === kind}
        class:active={tab === kind}
        onclick={() => {
          tab = kind as typeof tab
        }}>{t(kind === 'font' ? 'appFontTabFont' : 'appFontTabAdvanced')}</button
      >
    {/each}
  </div>
  <div role="tabpanel">
    {#if tab === 'font'}
      <div class="font-dialog-row">
        <label
          >{t('ribbonFontLatin')}<FontField
            value={fontLatin}
            label={t('ribbonFontLatin')}
            {lang}
            {disabled}
            documentFamilies={docFonts}
            onPick={(value) => {
              fontLatin = value
              touch('fontLatin')
            }}
          /></label
        >
        <label
          >{t('ribbonFontEastAsia')}<FontField
            value={fontEastAsia}
            label={t('ribbonFontEastAsia')}
            {lang}
            {disabled}
            documentFamilies={docFonts}
            onPick={(value) => {
              fontEastAsia = value
              touch('fontEastAsia')
            }}
          /></label
        >
        <label
          >{t('appFontStyleLabel')}<Dropdown
            value={face}
            options={faces.map(([value, key]) => ({ value, label: t(key) }))}
            ariaLabel={t('appFontStyleLabel')}
            {disabled}
            onPick={(value) => {
              face = value
              touch('style')
            }}
          /></label
        >
        <label
          >{t('appFontSizeLabel')}<Dropdown
            value={sizeLabel}
            shown={String(size)}
            unit="pt"
            options={[...(sizeChoices.includes(sizeLabel) ? [] : [sizeLabel]), ...sizeChoices].map(
              (value) => ({ value, label: value }),
            )}
            ariaLabel={t('appFontSizeLabel')}
            {disabled}
            onPick={(value) => {
              const points = parseFontSize(value, lang, parseUnitValue)
              if (points !== null) {
                size = points
                touch('size')
              }
            }}
          /></label
        >
      </div>
      <div class="font-dialog-row font-options">
        <div class="select-field font-color-field">
          {t('appFontColor')}<ColorDropdown
            label={t('appFontColor')}
            {disabled}
            value={color}
            onPick={(hex) => {
              if (!hex) return
              color = hex
              touch('color')
            }}
          />
        </div>
        {#each checks.slice(0, 4) as key}
          <label class="font-check"
            ><input
              type="checkbox"
              {disabled}
              checked={checked(key)}
              onchange={(event) => check(key, event.currentTarget.checked)}
            />{t(checkLabels[key])}</label
          >
        {/each}
      </div>
      <div class="font-dialog-row font-effects" aria-label={t('appFontEffects')}>
        {#each checks.slice(4) as key}
          <label class="font-check"
            ><input
              type="checkbox"
              {disabled}
              checked={checked(key)}
              onchange={(event) => check(key, event.currentTarget.checked)}
            />{t(checkLabels[key])}</label
          >
        {/each}
      </div>
    {:else}
      <div class="font-dialog-row">
        <label
          >{t('appCharScale')}<UnitField
            value={advanced.scalePct}
            unit="%"
            min={1}
            max={600}
            decimals={1}
            {disabled}
            label={t('appCharScale')}
            attrs={{ list: `${id}-scale` }}
            oninput={(value) => setAdvanced('scale', 'scalePct', value)}
            onCommit={(value) => setAdvanced('scale', 'scalePct', value ?? 100)}
          />
          <datalist id={`${id}-scale`}
            >{#each [33, 50, 66, 80, 90, 100, 150, 200] as value}<option {value}
              ></option>{/each}</datalist
          ></label
        >
      </div>
      <div class="font-dialog-row">
        <label
          >{t('appCharSpacing')}<Dropdown
            value={advanced.spacing}
            {disabled}
            ariaLabel={t('appCharSpacing')}
            options={spacingModes.map(([value, key]) => ({ value, label: t(key) }))}
            onPick={(value) => setAdvanced('spacing', 'spacing', value as SpacingMode)}
          /></label
        >
        <label class="font-by"
          >{t('appCharBy')}<UnitField
            value={advanced.spacingPt}
            unit="pt"
            min={0}
            step={0.5}
            disabled={disabled || advanced.spacing === 'normal'}
            label={t('appCharBy')}
            oninput={(value) => setAdvanced('spacing', 'spacingPt', value)}
            onCommit={(value) => setAdvanced('spacing', 'spacingPt', value ?? 0)}
          /></label
        >
      </div>
      <div class="font-dialog-row">
        <label
          >{t('appCharPosition')}<Dropdown
            value={advanced.position}
            {disabled}
            ariaLabel={t('appCharPosition')}
            options={positions.map(([value, key]) => ({ value, label: t(key) }))}
            onPick={(value) => setAdvanced('position', 'position', value as PositionMode)}
          /></label
        >
        <label class="font-by"
          >{t('appCharBy')}<UnitField
            value={advanced.positionPt}
            unit="pt"
            min={0}
            step={0.5}
            disabled={disabled || advanced.position === 'normal'}
            label={t('appCharBy')}
            oninput={(value) => setAdvanced('position', 'positionPt', value)}
            onCommit={(value) => setAdvanced('position', 'positionPt', value ?? 0)}
          /></label
        >
      </div>
      <div class="font-dialog-row font-kern">
        <label class="font-check"
          ><input
            type="checkbox"
            {disabled}
            checked={advanced.kern}
            onchange={(event) => setAdvanced('kern', 'kern', event.currentTarget.checked)}
          />{t('appKerningFor')}</label
        >
        <UnitField
          value={advanced.kernPt}
          unit="pt"
          min={0.5}
          step={0.5}
          label={t('appKerningFor')}
          disabled={disabled || !advanced.kern}
          oninput={(value) => setAdvanced('kern', 'kernPt', value)}
          onCommit={(value) => setAdvanced('kern', 'kernPt', value ?? 0.5)}
        />
        <span>{t('appKerningPointsAbove')}</span>
      </div>
    {/if}
  </div>
  <div
    class="font-preview"
    style:font-family={[fontLatin, fontEastAsia]
      .filter(Boolean)
      .map((font) => cssFontFamily(font))
      .join(', ') || undefined}
    style:font-size={`${Math.min(size, 28)}pt`}
    style:font-weight={face === 'bold' || face === 'boldItalic' ? 600 : 400}
    style:font-style={face === 'italic' || face === 'boldItalic' ? 'italic' : 'normal'}
    style:color
    style:text-decoration={decorations || undefined}
    style:text-transform={caps === 'all' ? 'uppercase' : undefined}
    style:font-variant-caps={caps === 'small' ? 'small-caps' : undefined}
    style:opacity={hidden ? 0.5 : undefined}
    style:letter-spacing={spacingPt || scaleEm ? `calc(${spacingPt}pt + ${scaleEm}em)` : undefined}
    style:font-kerning={touched.has('kern') ? (advanced.kern ? 'normal' : 'none') : undefined}
  >
    <span style:vertical-align={positionPt ? `${positionPt}pt` : undefined}
      >{t('appFontPreviewSample')}</span
    >
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('appCancel')}</button><button
      class="gladoffice-dialog-primary"
      {disabled}
      onclick={apply}>{t('appOk')}</button
    >
  </div>
</Dialog>

<style>
  @media (max-width: 639px) {
    .font-options,
    .font-effects,
    .font-kern {
      flex-wrap: wrap;
    }
    .font-options > .font-color-field {
      flex: 0 0 64px;
    }
    .font-check {
      min-width: 0;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .font-check input[type='checkbox'] {
      flex: none;
    }
    .font-kern > span {
      min-width: 0;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
  }
</style>
