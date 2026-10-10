<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: the ribbon controls of ExcelShell.tsx, rendered from the registry. -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import EditableMenuSelect from '@gladoffice/ui/svelte/EditableMenuSelect.svelte'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import { categoryOptionForPattern, numberFormatCategories } from '../renderer/number-format'
  import {
    cachedSystemFontFamilies,
    fontFamilyGroups,
    loadSystemFontFamilies,
  } from '../renderer/system-fonts'
  import type { Command, Label, MenuOption, RibbonItem } from './commands'
  import { USE_IN_FORMULA } from './commands'
  import { getChrome } from './context'
  import Glyph from './controls/Glyph.svelte'
  import ShapeGallery from './controls/ShapeGallery.svelte'
  import type { ChromeKey } from './i18n'
  import { ICONS } from './icons'
  import RibbonItemSelf from './RibbonItem.svelte'

  let { item }: { item: RibbonItem } = $props()

  const chrome = getChrome()
  const c = $derived(chrome.context)
  const text = (label: Label | undefined): string =>
    label === undefined ? '' : typeof label === 'function' ? label(c) : c.t(label)
  const run = (command: Command, event?: MouseEvent): void =>
    chrome.run(typeof command === 'string' ? command : command(c, event))
  /** The colour palette's labels and anchoring class, shared by the three colour tools. */
  const palette = $derived({
    themeColors: c.t('appThemeColors'),
    standardColors: c.t('appStandardColors'),
    moreColors: c.t('appMoreColors'),
    popClass: 'sheets-color-pop',
  })
  const pickWith =
    (pick: ((value: string, c: typeof chrome.context) => string | null) | undefined) =>
    (value: string): void =>
      chrome.run(pick ? pick(value, c) : value)
  /** Menus read their options when they open; Use in Formula lists the live names. */
  const menu = (options: (context: typeof chrome.context) => MenuOption[]) => (): MenuOption[] => {
    const list = options(c)
    if (list[0]?.value !== USE_IN_FORMULA) return list
    // Names scoped to another sheet resolve to #NAME? here; only workbook-scoped
    // and active-sheet names are usable in a formula.
    const data = chrome.actions.definedNames()
    const names = data.names
      .filter((entry) => entry.scopeSheetId === null || entry.scopeSheetId === data.activeSheetId)
      .map((entry) => entry.name)
    return names.length > 0
      ? names.map((name) => ({ value: `use-in-formula:${name}`, label: name }))
      : [{ value: 'name-manager-open', label: c.t('appNoNamesYet') }]
  }

  // ---- widgets ----
  let systemFonts: readonly string[] = $state.raw(cachedSystemFontFamilies())
  const FONT_SIZES = [9, 10, 11, 12, 14, 16, 18, 22, 26]
  const NUMBER_FORMAT_LABEL: Record<string, ChromeKey> = {
    General: 'dlgFcNumGeneral',
    Number: 'dlgFcNumNumber',
    Currency: 'dlgFcNumCurrency',
    Accounting: 'appNumFmtAccounting',
    'Short Date': 'appNumFmtShortDate',
    'Long Date': 'appNumFmtLongDate',
    Time: 'dlgFcNumTime',
    Percentage: 'dlgFcNumPercent',
    Fraction: 'appNumFmtFraction',
    Scientific: 'dlgFcNumScientific',
    Text: 'dlgFcNumText',
  }
  const numberLabel = (label: string): string => {
    const key = NUMBER_FORMAT_LABEL[label]
    return key ? c.t(key) : label
  }
  const echoFamily = $derived(c.s.selectionFormat?.fontFamily ?? 'Aptos')
  const echoSize = $derived(c.s.selectionFormat?.fontSize ?? 11)
</script>

{#if item.when?.(c) !== false}
  {#if item.kind === 'box'}
    <div class={item.className}>
      {#each item.items as child, index (index)}<RibbonItemSelf item={child} />{/each}
    </div>
  {:else if item.kind === 'large'}
    {@const glyph = typeof item.glyph === 'function' ? item.glyph(c) : item.glyph}
    <button
      class="ribbon-tool as-button large"
      class:active={item.active?.(c) === true}
      disabled={item.disabled?.(c) === true}
      data-tip={item.detail === undefined ? text(item.tip ?? item.label) : text(item.label)}
      data-tip-detail={item.detail === undefined ? undefined : text(item.detail)}
      onclick={(event) => run(item.command, event)}
    >
      <span class="tool-icon-row"
        ><Glyph symbol={glyph} />{#if item.caret}{@html ICONS.caret}{/if}</span
      >
      <span>
        <strong>{text(item.label)}</strong>
        {#if item.detail !== undefined}<small>{text(item.detail)}</small>{/if}
      </span>
    </button>
  {:else if item.kind === 'large-menu'}
    {#if item.disabled?.(c)}
      <button
        class="ribbon-tool as-button large"
        disabled
        data-tip={text(item.label)}
        data-tip-detail={text(item.disabledDetail)}
      >
        <span class="tool-icon-row"><Glyph symbol={item.glyph} />{@html ICONS.caret}</span>
        <span><strong>{text(item.label)}</strong><small>{text(item.disabledDetail)}</small></span>
      </button>
    {:else}
      <div class="ribbon-tool large" class:gladoffice-ai={item.ai} data-tip={text(item.tip)}>
        <span class="tool-icon-row"><Glyph symbol={item.glyph} />{@html ICONS.caret}</span>
        <span><strong>{text(item.label)}</strong></span>
        <MenuSelect
          cover
          label={text(item.label)}
          options={menu(item.options)}
          onPick={pickWith(item.pick)}
        />
      </div>
    {/if}
  {:else if item.kind === 'row'}
    <button
      class="styles-row as-button"
      data-tip={text(item.tip)}
      data-tip-kbd={item.kbd ? platformShortcuts(item.kbd) : undefined}
      onclick={(event) => run(item.command, event)}
    >
      <Glyph symbol={item.glyph} />{text(item.label)}{#if item.caret}{@html ICONS.caret}{/if}
    </button>
  {:else if item.kind === 'row-menu'}
    <svelte:element
      this={item.button ? 'div' : 'span'}
      class="styles-row"
      class:as-button={item.button}
      data-tip={text(item.tip)}
    >
      <Glyph symbol={item.glyph} />{text(item.label)}{@html ICONS.caret}
      <MenuSelect
        cover
        label={text(item.label)}
        options={menu(item.options)}
        onPick={pickWith(item.pick)}
      />
    </svelte:element>
  {:else if item.kind === 'tool'}
    <button
      class:labeled={item.labeled}
      class:is-active={item.active?.(c) === true}
      data-tip={text(item.tip ?? item.label)}
      data-tip-kbd={item.kbd ? platformShortcuts(item.kbd) : undefined}
      aria-label={item.named ? text(item.label) : undefined}
      aria-pressed={item.pressed ? item.active?.(c) === true : undefined}
      onclick={(event) => run(item.command, event)}
    >
      {#if item.markup}{@html item.markup}{:else if item.text}{item.text}{:else if item.glyph}<Glyph
          symbol={item.glyph}
        />{/if}{#if item.labeled}
        {text(item.label)}{/if}
    </button>
  {:else if item.kind === 'select'}
    <MenuSelect
      className={item.wide ? 'select-like' : 'select-like compact'}
      label={text(item.label)}
      tip={text(item.tip)}
      value={item.value?.(c) ?? ''}
      options={menu(item.options)}
      onPick={pickWith(item.pick)}
    >
      {#if item.glyph}<Glyph symbol={item.glyph} />{/if}{#if item.text}
        {text(item.text)}{/if}
    </MenuSelect>
  {:else if item.kind === 'checks'}
    <div class="check-column">
      {#if item.head}<span class="check-head">{text(item.head)}</span>{/if}
      {#each item.items as check, index (index)}
        <button
          class="check-item"
          data-tip={text(check.tip)}
          onclick={(event) => run(check.command, event)}
        >
          <i class="check-box">{check.checked(c) ? '✓' : ''}</i>{text(check.label)}
        </button>
      {/each}
    </div>
  {:else if item.kind === 'ai-button'}
    <button
      class="ribbon-tool as-button large ai-entry"
      class:active={item.run === 'toggle' && c.s.aiOpen}
      disabled={item.run !== 'toggle' && !c.s.sheetHasContent}
      data-tip={text(item.tip)}
      onclick={() =>
        item.run === 'toggle' ? chrome.actions.toggleAi() : chrome.actions.runAiPreset(item.run)}
    >
      <span class="tool-icon-row">
        {#if item.run === 'toggle'}{@html item.icon}{:else}<span
            class="ai-feature-icon"
            aria-hidden="true">{@html item.icon}</span
          >{/if}
      </span>
      <span><strong>{text(item.label)}</strong></span>
    </button>
  {:else if item.widget === 'font-family'}
    {@const groups = fontFamilyGroups(systemFonts, echoFamily)}
    <EditableMenuSelect
      className="select-like font-name"
      label={c.t('appFontFamilyTip')}
      tip={c.t('appFontFamilyTip')}
      value={echoFamily}
      options={[
        ...groups.common.map((family) => ({ value: family, label: family })),
        ...groups.system.map((family, index) => ({
          value: family,
          label: family,
          sep: index === 0,
        })),
      ]}
      onOpen={() => void loadSystemFontFamilies().then((families) => (systemFonts = families))}
      onPick={(value) => chrome.run(`font-family:${value}`)}
      commit={(value) => chrome.run(`font-family:${value}`)}
    />
  {:else if item.widget === 'font-size'}
    {@const sizes = FONT_SIZES.includes(echoSize)
      ? FONT_SIZES
      : [...FONT_SIZES, echoSize].sort((a, b) => a - b)}
    <EditableMenuSelect
      className="select-like font-size"
      label={c.t('appFontSizeTip')}
      tip={c.t('appFontSizeTip')}
      value={String(echoSize)}
      options={sizes.map((size) => ({ value: String(size), label: String(size) }))}
      onPick={(value) => chrome.run(`font-size:${value}`)}
      commit={(value) => {
        const size = Number(value.replace(',', '.'))
        // Excel's font-size bounds
        if (Number.isFinite(size) && size >= 1 && size <= 409) chrome.run(`font-size:${size}`)
      }}
    />
  {:else if item.widget === 'font-color'}
    <ColorDropdown
      label={c.t('appFontColor')}
      tip={c.t('appFontColor')}
      split
      caretLabel={c.t('colorOptions', { label: c.t('appFontColor') })}
      {...palette}
      value={chrome.colors.font}
      auto={c.t('appAutomaticColor')}
      onPick={(hex) => {
        chrome.colors.font = hex ?? '#000000'
        chrome.run(hex ? `font-color:${hex}` : 'font-color:auto')
      }}
    >
      <span class="swatch-letter">A<i style:background={chrome.colors.font}></i></span>
    </ColorDropdown>
  {:else if item.widget === 'fill-color'}
    <ColorDropdown
      label={c.t('appFillColor')}
      tip={c.t('appFillColor')}
      split
      caretLabel={c.t('colorOptions', { label: c.t('appFillColor') })}
      {...palette}
      value={chrome.colors.fill}
      auto={c.t('dlgFcNoFill')}
      onPick={(hex) => {
        if (hex) chrome.colors.fill = hex
        chrome.run(hex ? `fill:${hex}` : 'fill:none')
      }}
    >
      <span class="swatch-letter"
        ><Glyph symbol="◧" /><i style:background={chrome.colors.fill}></i></span
      >
    </ColorDropdown>
  {:else if item.widget === 'border-color'}
    <ColorDropdown
      label={c.t('appBorderColor')}
      tip={c.t('appBorderColor')}
      {...palette}
      value={chrome.colors.border}
      onPick={(hex) => {
        if (hex) chrome.colors.border = hex
      }}
    >
      <span class="swatch-letter"
        ><Glyph symbol="⊡" /><i style:background={chrome.colors.border}></i></span
      >
    </ColorDropdown>
  {:else if item.widget === 'number-format'}
    {@const pattern = c.s.selectionFormat?.numberFormat ?? ''}
    {@const current = categoryOptionForPattern(pattern)}
    <MenuSelect
      className="select-like"
      label={c.t('numberFormat')}
      tip={pattern || c.t('dlgFcNumGeneral')}
      value={current}
      options={() =>
        numberFormatCategories().map((category) => ({
          value: category.label,
          label: numberLabel(category.label),
        }))}
      onPick={(value) => {
        const category = numberFormatCategories().find((candidate) => candidate.label === value)
        if (category) chrome.run(`format:${category.pattern}`)
      }}
    >
      {numberLabel(current)}
    </MenuSelect>
  {:else if item.widget === 'shapes'}
    <span class="styles-row" data-tip={c.t('appInsertShapeTitle')}>
      <Glyph symbol="◇" />{c.t('appShapes')}{@html ICONS.caret}
      <ShapeGallery
        label={c.t('appShapes')}
        onPick={(prst) => chrome.run(`insert-shape:${prst}`)}
      />
    </span>
  {/if}
{/if}
