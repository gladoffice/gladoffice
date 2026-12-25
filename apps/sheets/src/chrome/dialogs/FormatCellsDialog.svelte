<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Excel's Format Cells (⌘1), scoped to what the save pipeline persists: number
     format, alignment, font, border, fill and protection. It opens with the
     selection's format and emits the ribbon's commands, only for what changed. -->
<script lang="ts">
  import { tabList } from '@gladoffice/ui/tab-keys'
  import {
    draftFromSelection,
    formatCellsCommands,
    justifyDistributedEnabled,
    type FormatCellsDraft,
  } from '../../renderer/format-cells'
  import {
    clampDecimals,
    CURRENCY_SYMBOLS,
    datePatterns,
    FRACTION_PATTERNS,
    NEGATIVE_STYLES,
    NUMFMT_CATEGORIES,
    numfmtOptionsOf,
    numfmtPattern,
    numfmtPreview,
    sampleValue,
    TIME_PATTERNS,
    todaySerial,
    type NumfmtCategory,
    type NumfmtOptions,
  } from '../../renderer/numfmt-dialog'
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte'
  import { getChrome } from '../context'
  import { loadPickedFont, pickerTranslate, typedFontSize } from '../font-family'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import EditableMenuSelect from '@gladoffice/ui/svelte/EditableMenuSelect.svelte'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  const TABS = ['Number', 'Alignment', 'Font', 'Border', 'Fill', 'Protection'] as const
  type Tab = (typeof TABS)[number]
  const TAB_LABELS: Record<Tab, SheetsKey> = {
    Number: 'dlgFcTabNumber',
    Alignment: 'dlgFcTabAlignment',
    Font: 'dlgFcTabFont',
    Border: 'dlgFcTabBorder',
    Fill: 'dlgFcTabFill',
    Protection: 'dlgFcTabProtection',
  }
  const H_ALIGNMENTS: readonly (readonly [string, SheetsKey])[] = [
    ['left', 'dlgFcAlignLeft'],
    ['center', 'dlgFcAlignCenter'],
    ['right', 'dlgFcAlignRight'],
    ['justify', 'dlgFcAlignJustify'],
    ['distributed', 'dlgFcAlignDistributedIndent'],
  ]
  const V_ALIGNMENTS: readonly (readonly [string, SheetsKey])[] = [
    ['top', 'dlgFcAlignTop'],
    ['middle', 'dlgFcAlignMiddle'],
    ['bottom', 'dlgFcAlignBottom'],
    ['distributed', 'dlgFcAlignDistributed'],
  ]
  const ROTATIONS: readonly (readonly [string, SheetsKey])[] = [
    ['0', 'dlgFcRotNone'],
    ['45', 'dlgFcRotCcw'],
    ['-45', 'dlgFcRotCw'],
    ['90', 'dlgFcRotUp'],
    ['-90', 'dlgFcRotDown'],
    ['vertical', 'dlgFcRotVertical'],
  ]
  const NUMFMT_CATEGORY_LABELS: Record<NumfmtCategory, SheetsKey> = {
    general: 'dlgFcNumGeneral',
    number: 'dlgFcNumNumber',
    currency: 'dlgFcNumCurrency',
    accounting: 'appNumFmtAccounting',
    date: 'dlgFcNumDate',
    time: 'dlgFcNumTime',
    percentage: 'dlgFcNumPercent',
    fraction: 'appNumFmtFraction',
    scientific: 'dlgFcNumScientific',
    text: 'dlgFcNumText',
    custom: 'dlgFcNumCustomName',
  }
  const FRACTION_LABELS: readonly SheetsKey[] = [
    'dlgFcFracD1',
    'dlgFcFracD2',
    'dlgFcFracD3',
    'dlgFcFracHalf',
    'dlgFcFracQuarter',
    'dlgFcFracEighth',
    'dlgFcFracSixteenth',
    'dlgFcFracTenth',
  ]
  const DECIMAL_CATEGORIES: readonly NumfmtCategory[] = [
    'number',
    'currency',
    'accounting',
    'percentage',
    'scientific',
  ]
  const FONT_SIZES = ['9', '10', '11', '12', '14', '16', '18', '22', '26']
  /// OOXML ST_BorderStyle names; the journal maps them 1:1 to Univer's types.
  const BORDER_LINE_STYLES: readonly (readonly [string, SheetsKey])[] = [
    ['thin', 'dlgFcStyleThin'],
    ['medium', 'dlgFcStyleMedium'],
    ['thick', 'dlgFcStyleThick'],
    ['double', 'dlgFcStyleDouble'],
    ['hair', 'dlgFcStyleHair'],
    ['dashed', 'dlgFcStyleDashed'],
    ['dotted', 'dlgFcStyleDotted'],
  ]
  const BORDER_PRESETS: readonly (readonly [string, SheetsKey])[] = [
    ['none', 'dlgFcBorderNone'],
    ['all', 'dlgFcBorderAll'],
    ['outer', 'dlgFcBorderOutline'],
    ['thick-outer', 'dlgFcBorderThickOutline'],
    ['top', 'dlgFcBorderTop'],
    ['bottom', 'dlgFcBorderBottom'],
    ['left', 'dlgFcBorderLeft'],
    ['right', 'dlgFcBorderRight'],
  ]
  const TRISTATE = ['', 'on', 'off'] as const

  const chrome = getChrome()
  const t = $derived(chrome.t)
  /** The colour palette's labels and anchoring class. */
  const palette = $derived({
    themeColors: t('appThemeColors'),
    standardColors: t('appStandardColors'),
    moreColors: t('appMoreColors'),
    popClass: 'sheets-color-pop',
  })
  let tab: Tab = $state('Number')
  // The format at open time is the change baseline; the live echo must not move it.
  const initial = draftFromSelection(chrome.snapshot.selectionFormat)
  let draft: { -readonly [K in keyof FormatCellsDraft]: FormatCellsDraft[K] } = $state({
    ...initial,
  })
  let numOptions: NumfmtOptions = $state(numfmtOptionsOf(initial.pattern))
  // The preview inputs freeze at open time, so the sample does not tick.
  const anchor = chrome.actions.anchorValue()
  const serial = todaySerial()
  const sample = $derived(sampleValue(numOptions.category, anchor, serial))
  const negativeSample = $derived(-Math.abs(typeof sample === 'number' ? sample : 1234.56))
  const sizeOptions = $derived(
    !draft.size || FONT_SIZES.includes(draft.size)
      ? FONT_SIZES
      : [...FONT_SIZES, draft.size].sort((a, b) => Number(a) - Number(b)),
  )
  const tristate = $derived(
    TRISTATE.map((value) => ({
      value,
      label: t(value === '' ? 'dlgFcUnchanged' : value === 'on' ? 'dlgFcOn' : 'dlgFcOff'),
    })),
  )
  const unchanged = $derived({ value: '', label: t('dlgFcUnchanged') })

  function updateNumfmt(patch: Partial<NumfmtOptions>): void {
    numOptions = { ...numOptions, ...patch }
    draft.pattern = numfmtPattern(numOptions)
  }

  let applying = $state(false)
  /** A picked GladOffice font loads before the format applies (docs/spec/fonts.md, Sheets). */
  async function apply(): Promise<void> {
    const commands = formatCellsCommands(initial, draft)
    applying = true
    if (commands.some((command) => command.startsWith('font-family:')))
      await loadPickedFont(chrome, draft.family)
    for (const command of commands) chrome.run(command)
    chrome.closeDialog()
  }
</script>

<Dialog label={t('dlgFcTitle')} onClose={chrome.closeDialog} title={t('dlgFcTitle')}>
  <div class="dialog-tabs" role="tablist" aria-label={t('dlgFcTitle')} {@attach tabList}>
    {#each TABS as candidate (candidate)}
      <button
        role="tab"
        aria-selected={candidate === tab}
        class:active={candidate === tab}
        onclick={() => (tab = candidate)}>{t(TAB_LABELS[candidate])}</button
      >
    {/each}
  </div>
  <section class="dialog-body">
    {#if tab === 'Number'}
      <div class="numfmt-tab">
        <div class="numfmt-cats" role="listbox" aria-label={t('dlgFcCategory')}>
          {#each NUMFMT_CATEGORIES as category (category)}
            <button
              role="option"
              aria-selected={category === numOptions.category}
              class:active={category === numOptions.category}
              onclick={() =>
                updateNumfmt(
                  category === 'custom' ? { category, custom: draft.pattern } : { category },
                )}>{t(NUMFMT_CATEGORY_LABELS[category])}</button
            >
          {/each}
        </div>
        <div class="numfmt-body">
          <div class="numfmt-field numfmt-sample">
            {t('dlgFcSample')}
            <output>{numfmtPreview(draft.pattern, sample)}</output>
          </div>
          {#if DECIMAL_CATEGORIES.includes(numOptions.category)}
            <div class="numfmt-row">
              <label class="numfmt-field">
                {t('dlgFcDecimals')}
                <input
                  type="number"
                  min="0"
                  max="30"
                  value={numOptions.decimals}
                  oninput={(event) =>
                    updateNumfmt({ decimals: clampDecimals(Number(event.currentTarget.value)) })}
                />
              </label>
              {#if numOptions.category === 'currency' || numOptions.category === 'accounting'}
                <label class="numfmt-field">
                  {t('dlgFcCurrencySymbol')}
                  <Dropdown
                    ariaLabel={t('dlgFcCurrencySymbol')}
                    value={numOptions.symbol}
                    options={[
                      { value: '', label: t('dlgFcSymbolNone') },
                      ...CURRENCY_SYMBOLS.map((symbol) => ({ value: symbol, label: symbol })),
                    ]}
                    onPick={(value) => updateNumfmt({ symbol: value })}
                  />
                </label>
              {/if}
            </div>
          {/if}
          {#if numOptions.category === 'number'}
            <label class="dialog-check">
              <input
                type="checkbox"
                checked={numOptions.thousands}
                onchange={(event) => updateNumfmt({ thousands: event.currentTarget.checked })}
              />
              {t('dlgFcThousandsSep')}
            </label>
          {/if}
          {#if numOptions.category === 'number' || numOptions.category === 'currency'}
            <div class="numfmt-field">
              {t('dlgFcNegNumbers')}
              <div class="numfmt-list" role="listbox" aria-label={t('dlgFcNegNumbers')}>
                {#each NEGATIVE_STYLES as style (style)}
                  <button
                    role="option"
                    aria-selected={style === numOptions.negative}
                    class:active={style === numOptions.negative}
                    class:red={style.includes('red')}
                    onclick={() => updateNumfmt({ negative: style })}
                    >{numfmtPreview(
                      numfmtPattern({ ...numOptions, negative: style }),
                      negativeSample,
                    )}</button
                  >
                {/each}
              </div>
            </div>
          {/if}
          {#if numOptions.category === 'date' || numOptions.category === 'time'}
            {@const key = numOptions.category === 'date' ? 'datePattern' : 'timePattern'}
            <div class="numfmt-field">
              {t('dlgFcTypeLabel')}
              <div class="numfmt-list" role="listbox" aria-label={t('dlgFcTypeLabel')}>
                {#each numOptions.category === 'date' ? datePatterns() : TIME_PATTERNS as candidate (candidate)}
                  <button
                    role="option"
                    aria-selected={candidate === numOptions[key]}
                    class:active={candidate === numOptions[key]}
                    onclick={() => updateNumfmt({ [key]: candidate })}
                    >{numfmtPreview(candidate, sample)}</button
                  >
                {/each}
              </div>
            </div>
          {/if}
          {#if numOptions.category === 'fraction'}
            <div class="numfmt-field">
              {t('dlgFcTypeLabel')}
              <div class="numfmt-list" role="listbox" aria-label={t('dlgFcTypeLabel')}>
                {#each FRACTION_PATTERNS as candidate, index (candidate)}
                  <button
                    role="option"
                    aria-selected={candidate === numOptions.fractionPattern}
                    class:active={candidate === numOptions.fractionPattern}
                    onclick={() => updateNumfmt({ fractionPattern: candidate })}
                    >{t(FRACTION_LABELS[index] ?? 'dlgFcFracD1')}</button
                  >
                {/each}
              </div>
            </div>
          {/if}
          {#if numOptions.category === 'general'}
            <p class="numfmt-note">{t('dlgFcGeneralNote')}</p>
          {/if}
          {#if numOptions.category === 'text'}
            <p class="numfmt-note">{t('dlgFcTextNote')}</p>
          {/if}
          {#if numOptions.category === 'custom'}
            <label class="numfmt-field">
              {t('dlgFcCustomCode')}
              <input
                value={draft.pattern}
                placeholder="#,##0.00"
                oninput={(event) => {
                  numOptions = { ...numOptions, custom: event.currentTarget.value }
                  draft.pattern = event.currentTarget.value
                }}
              />
            </label>
          {/if}
        </div>
      </div>
    {:else if tab === 'Alignment'}
      <div class="dialog-grid">
        <label>
          {t('dlgFcHorizontal')}
          <Dropdown
            ariaLabel={t('dlgFcHorizontal')}
            value={draft.hAlign}
            options={[
              unchanged,
              ...H_ALIGNMENTS.map(([value, label]) => ({ value, label: t(label) })),
            ]}
            onPick={(value) => (draft.hAlign = value)}
          />
        </label>
        <label>
          {t('dlgFcVertical')}
          <Dropdown
            ariaLabel={t('dlgFcVertical')}
            value={draft.vAlign}
            options={[
              unchanged,
              ...V_ALIGNMENTS.map(([value, label]) => ({ value, label: t(label) })),
            ]}
            onPick={(value) => (draft.vAlign = value)}
          />
        </label>
        <label>
          {t('dlgFcWrapText')}
          <Dropdown
            ariaLabel={t('dlgFcWrapText')}
            value={draft.wrapText}
            options={tristate}
            onPick={(value) => (draft.wrapText = value)}
          />
        </label>
        <label>
          {t('dlgFcOrientation')}
          <Dropdown
            ariaLabel={t('dlgFcOrientation')}
            value={draft.rotation}
            options={[
              unchanged,
              ...ROTATIONS.map(([value, label]) => ({ value, label: t(label) })),
            ]}
            onPick={(value) => (draft.rotation = value)}
          />
        </label>
        <label>
          {t('dlgFcIndent')}
          <input
            type="number"
            min="0"
            max="250"
            value={draft.indent}
            oninput={(event) => (draft.indent = event.currentTarget.value)}
            placeholder={t('dlgFcUnchanged')}
          />
        </label>
        <!-- Excel offers it only for Distributed (Indent) at indent 0 -->
        <label class="dialog-check">
          <input
            type="checkbox"
            checked={draft.justifyLastLine === 'on'}
            disabled={!justifyDistributedEnabled(draft)}
            onchange={(event) =>
              (draft.justifyLastLine = event.currentTarget.checked ? 'on' : 'off')}
          />
          {t('dlgFcJustifyDistributed')}
        </label>
      </div>
    {:else if tab === 'Font'}
      <div class="dialog-font-picker" role="group" aria-label={t('dlgFcFont')}>
        {t('dlgFcFont')}
        <!-- the shared picker; device fonts are listed in full only from its own row -->
        <FontPicker
          value={draft.family}
          t={pickerTranslate(chrome)}
          lang={chrome.lang}
          height={180}
          onPick={(family) => (draft.family = family)}
        />
      </div>
      <div class="dialog-grid">
        <label>
          {t('dlgFcSize')}
          <!-- Excel's editable size box; a typed unit converts to points -->
          <EditableMenuSelect
            className="select-like format-cells-size"
            label={t('dlgFcSize')}
            value={draft.size}
            unit="pt"
            step={1}
            inputmode="decimal"
            options={[unchanged, ...sizeOptions.map((size) => ({ value: size, label: size }))]}
            onPick={(value) => (draft.size = value)}
            commit={(text) => {
              const size = typedFontSize(text)
              if (size !== null) draft.size = String(size)
            }}
          />
        </label>
        {#each [['dlgFcBold', 'bold'], ['dlgFcItalic', 'italic'], ['dlgFcUnderline', 'underline'], ['dlgFcStrikethrough', 'strike']] as const as [label, key] (key)}
          <label>
            {t(label)}
            <Dropdown
              ariaLabel={t(label)}
              value={draft[key]}
              options={tristate}
              onPick={(value) => (draft[key] = value)}
            />
          </label>
        {/each}
        <label>
          {t('dlgFcColor')}
          <ColorDropdown
            label={t('dlgFcColor')}
            {...palette}
            value={draft.fontColor || '#000000'}
            onPick={(hex) => {
              if (hex) draft.fontColor = hex
            }}
          />
        </label>
      </div>
    {:else if tab === 'Border'}
      <div class="dialog-grid">
        <label>
          {t('dlgFcBorderPresets')}
          <Dropdown
            ariaLabel={t('dlgFcBorderPresets')}
            value={draft.border}
            options={[
              unchanged,
              ...BORDER_PRESETS.map(([value, label]) => ({ value, label: t(label) })),
            ]}
            onPick={(value) => (draft.border = value)}
          />
        </label>
        <label>
          {t('dlgFcBorderStyle')}
          <Dropdown
            ariaLabel={t('dlgFcBorderStyle')}
            value={draft.borderStyle}
            options={BORDER_LINE_STYLES.map(([value, label]) => ({ value, label: t(label) }))}
            onPick={(value) => (draft.borderStyle = value)}
          />
        </label>
        <label>
          {t('dlgFcColor')}
          <ColorDropdown
            label={t('dlgFcColor')}
            {...palette}
            value={draft.borderColor}
            onPick={(hex) => {
              if (hex) draft.borderColor = hex
            }}
          />
        </label>
      </div>
    {:else if tab === 'Fill'}
      <div class="dialog-grid">
        <label>
          {t('dlgFcBackground')}
          <ColorDropdown
            label={t('dlgFcBackground')}
            {...palette}
            value={draft.fill || '#ffffff'}
            disabled={draft.noFill}
            onPick={(hex) => {
              if (hex) draft.fill = hex
            }}
          />
        </label>
        <label class="dialog-check">
          <input type="checkbox" bind:checked={draft.noFill} />
          {t('dlgFcNoFill')}
        </label>
      </div>
    {:else}
      <div class="dialog-grid">
        <label>
          {t('dlgFcLocked')}
          <Dropdown
            ariaLabel={t('dlgFcLocked')}
            value={draft.locked}
            options={tristate}
            onPick={(value) => (draft.locked = value)}
          />
        </label>
        <label>
          {t('dlgFcHidden')}
          <Dropdown
            ariaLabel={t('dlgFcHidden')}
            value={draft.hidden}
            options={tristate}
            onPick={(value) => (draft.hidden = value)}
          />
        </label>
        <p class="dialog-note">{t('dlgFcProtectionNote')}</p>
      </div>
    {/if}
  </section>
  <footer class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    <button class="gladoffice-dialog-primary" disabled={applying} onclick={apply}
      >{t('dlgOk')}</button
    >
  </footer>
</Dialog>
