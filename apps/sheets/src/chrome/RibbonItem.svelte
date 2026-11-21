<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { platformShortcuts } from '@gladoffice/i18n'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import EditableMenuSelect from '@gladoffice/ui/svelte/EditableMenuSelect.svelte'
  import MenuSelect from '@gladoffice/ui/svelte/MenuSelect.svelte'
  import { categoryOptionForPattern, numberFormatCategories } from '../renderer/number-format'
  import type { MenuOption } from '@gladoffice/ui/svelte/menu'
  import type { Command, Label, RibbonItem } from './commands'
  import { controlId } from './ribbon/model'
  import { getChrome } from './context'
  import FontFamilyBox from './controls/FontFamilyBox.svelte'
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
  /** The control's command id (`ribbon.<command>` for a button), which tests and search use. */
  const dataCommand = (control: Parameters<typeof controlId>[0]): string | undefined =>
    controlId(control, c)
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
  /** Menus read their options when they open. */
  const menu = (options: (context: typeof chrome.context) => MenuOption[]) => (): MenuOption[] =>
    options(c)

  // ---- widgets ----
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
      aria-pressed={item.active ? item.active(c) : undefined}
      disabled={item.disabled?.(c) === true}
      aria-label={text(item.label)}
      data-tip={item.detail === undefined ? text(item.tip ?? item.label) : text(item.label)}
      data-tip-detail={item.detail === undefined ? undefined : text(item.detail)}
      data-command={dataCommand(item)}
      onclick={(event) => run(item.command, event)}
    >
      <span class="tool-icon-row"
        ><Glyph symbol={glyph} />{#if item.caret}{@html trustedHtml(ICONS.caret)}{/if}</span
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
        aria-label={text(item.label)}
        data-tip={text(item.label)}
        data-tip-detail={text(item.disabledDetail)}
        data-command={dataCommand(item)}
      >
        <span class="tool-icon-row"
          ><Glyph symbol={item.glyph} />{@html trustedHtml(ICONS.caret)}</span
        >
        <span><strong>{text(item.label)}</strong><small>{text(item.disabledDetail)}</small></span>
      </button>
    {:else}
      <div class="ribbon-tool large" class:gladoffice-ai={item.ai} data-tip={text(item.tip)}>
        <span class="tool-icon-row"
          ><Glyph symbol={item.glyph} />{@html trustedHtml(ICONS.caret)}</span
        >
        <span><strong>{text(item.label)}</strong></span>
        <MenuSelect
          cover
          command={dataCommand(item)}
          picker={item.values}
          label={text(item.label)}
          options={menu(item.options)}
          onPick={pickWith(item.pick)}
        />
      </div>
    {/if}
  {:else if item.kind === 'row'}
    <button
      class="styles-row as-button"
      aria-label={text(item.label)}
      data-tip={text(item.tip)}
      data-tip-kbd={item.kbd ? platformShortcuts(item.kbd, chrome.lang) : undefined}
      data-command={dataCommand(item)}
      onclick={(event) => run(item.command, event)}
    >
      <Glyph symbol={item.glyph} />{text(item.label)}{#if item.caret}{@html trustedHtml(
          ICONS.caret,
        )}{/if}
    </button>
  {:else if item.kind === 'row-menu'}
    <svelte:element
      this={item.button ? 'div' : 'span'}
      class="styles-row"
      class:as-button={item.button}
      data-tip={text(item.tip)}
    >
      <Glyph symbol={item.glyph} />{text(item.label)}{@html trustedHtml(ICONS.caret)}
      <MenuSelect
        cover
        command={dataCommand(item)}
        picker={item.values}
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
      data-tip-kbd={item.kbd ? platformShortcuts(item.kbd, chrome.lang) : undefined}
      aria-label={text(item.label)}
      aria-pressed={item.active ? item.active(c) : undefined}
      data-command={dataCommand(item)}
      onclick={(event) => run(item.command, event)}
    >
      {#if item.markup}{@html trustedHtml(
          item.markup,
        )}{:else if item.text}{item.text}{:else if item.glyph}<Glyph
          symbol={item.glyph}
        />{/if}{#if item.labeled}
        {text(item.label)}{/if}
    </button>
  {:else if item.kind === 'select'}
    <MenuSelect
      command={dataCommand(item)}
      picker={item.values}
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
    <div class="check-column" role="group" aria-label={item.head ? text(item.head) : undefined}>
      {#if item.head}<span class="check-head">{text(item.head)}</span>{/if}
      {#each item.items as check, index (index)}
        <button
          class="check-item"
          role="checkbox"
          aria-checked={check.checked(c)}
          data-tip={text(check.tip)}
          data-command={dataCommand(check)}
          onclick={(event) => run(check.command, event)}
        >
          <i class="check-box">{check.checked(c) ? '✓' : ''}</i>{text(check.label)}
        </button>
      {/each}
    </div>
  {:else if item.kind === 'ai-button'}
    <button
      class="ribbon-tool as-button large ai-entry"
      disabled={item.run !== 'toggle' && !c.s.sheetHasContent}
      aria-label={text(item.label)}
      data-tip={text(item.tip)}
      data-command={dataCommand(item)}
      onclick={() =>
        item.run === 'toggle' ? chrome.actions.toggleAi() : chrome.actions.runAiPreset(item.run)}
    >
      <span class="tool-icon-row">
        {#if item.run === 'toggle'}{@html trustedHtml(item.icon)}{:else}<span
            class="ai-feature-icon"
            aria-hidden="true">{@html trustedHtml(item.icon)}</span
          >{/if}
      </span>
      <span><strong>{text(item.label)}</strong></span>
    </button>
  {:else if item.widget === 'font-family'}
    <FontFamilyBox label={c.t('appFontFamilyTip')} value={echoFamily} command={dataCommand(item)} />
  {:else if item.widget === 'font-size'}
    {@const sizes = FONT_SIZES.includes(echoSize)
      ? FONT_SIZES
      : [...FONT_SIZES, echoSize].sort((a, b) => a - b)}
    <EditableMenuSelect
      command={dataCommand(item)}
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
      command={dataCommand(item)}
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
      command={dataCommand(item)}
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
      command={dataCommand(item)}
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
      command={dataCommand(item)}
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
      <Glyph symbol="◇" />{c.t('appShapes')}{@html trustedHtml(ICONS.caret)}
      <ShapeGallery
        command={dataCommand(item)}
        label={c.t('appShapes')}
        onPick={(prst) => chrome.run(`insert-shape:${prst}`)}
      />
    </span>
  {/if}
{/if}
