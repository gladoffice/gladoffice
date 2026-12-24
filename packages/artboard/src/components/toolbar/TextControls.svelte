<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import {
    Bold,
    CaseUpper,
    ChevronDown,
    Columns2,
    Highlighter,
    MoveVertical,
    IndentDecrease,
    IndentIncrease,
    Italic,
    List,
    ListOrdered,
    Minus,
    Plus,
    RemoveFormatting,
    Strikethrough,
    Subscript,
    Superscript,
    TextAlignCenter,
    TextAlignEnd,
    TextAlignJustify,
    TextAlignStart,
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    Underline,
    UnfoldHorizontal,
    UnfoldVertical,
  } from 'lucide'
  import { HOSTED } from '@gladoffice/fonts'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, TextAlign, TextElement } from '../../types'
  import { t } from '../../i18n'
  import { ALIGN_LABEL, VALIGN_LABEL } from './shared'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import FontPickerPopover from '../pickers/FontPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { typedUnit } from '../ui/typed-unit'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import TextBoxOptions from './TextBoxOptions.svelte'
  import WordArtGallery from '../pickers/WordArtGallery.svelte'
  import WarpGallery from '../pickers/WarpGallery.svelte'
  import { applyWordArt, setWarp, wordArtLook } from '../../text/wordArt'
  import { themeOf } from '../../utils/theme'
  import SliderRow from './SliderRow.svelte'
  import { BULLETS, NUMBER_STYLES, formatNumber } from '../../text/list'
  import { resolveKind } from '../../export/html/kind'
  import { LIMITS } from '../../export/glad-limits'
  import {
    FONT_PX_MAX,
    FONT_PX_MIN,
    FONT_SIZE_LIST,
    fontSizeTyped,
    parseTextLength,
    textLengthPx,
    textLengthShown,
    textUnit,
  } from '../../utils/fontSteps'
  import {
    alignText,
    clearFormatting,
    formatText,
    indentText,
    shownParagraph,
    shownStyle,
    stepFont,
    styleText,
    toggleText,
  } from './textStyle'

  let { els, ids }: { els: TextElement[]; ids: string[] } = $props()

  const ALIGN_ORDER: TextAlign[] = ['left', 'center', 'right', 'justify']
  const DIRECTIONS = [
    { value: 'horizontal', label: 'Horizontal' },
    { value: 'vert', label: 'Rotate all text 90°' },
    { value: 'vert270', label: 'Rotate all text 270°' },
    { value: 'stacked', label: 'Stacked text' },
  ] as const
  /** PowerPoint's highlight colours (document colours: the same in both themes) */
  const HIGHLIGHTS = [
    '#ffff00',
    '#00ff00',
    '#00ffff',
    '#ff00ff',
    '#0000ff',
    '#ff0000',
    '#000080',
    '#008080',
    '#008000',
    '#800080',
    '#800000',
    '#808000',
    '#808080',
    '#c0c0c0',
    '#000000',
  ]
  const ALIGN_ICONS = {
    left: TextAlignStart,
    center: TextAlignCenter,
    right: TextAlignEnd,
    justify: TextAlignJustify,
  }

  type VerticalAlign = NonNullable<TextElement['verticalAlign']>
  const VALIGN_ORDER: VerticalAlign[] = ['top', 'middle', 'bottom']
  const VALIGN_ICONS = {
    top: AlignVerticalJustifyStart,
    middle: AlignVerticalJustifyCenter,
    bottom: AlignVerticalJustifyEnd,
  }

  const tx = $derived(els[0])
  /** vertical alignment applies to fixed-height boxes only (schema 3) */
  const fixedHeight = $derived(els.every((el) => el.autoHeight === false))
  const valign = $derived(tx.verticalAlign ?? 'top')
  /** what the controls show: the selected text's common style while editing, else the box */
  const shown = $derived(shownStyle(tx))
  /** the paragraph at the selection while editing, else the box's first */
  const para = $derived(shownParagraph(tx))
  const bold = $derived((shown.fontWeight ?? 0) >= 600)
  /** the weights and widths the family draws (docs/spec/editors.md, Font width and variable axes) */
  const hosted = $derived(HOSTED[shown.fontFamily ?? tx.fontFamily])
  const weightRange = $derived(
    hosted ? [Math.min(...hosted.weights), Math.max(...hosted.weights)] : [100, 900],
  )
  const widthRange = $derived(hosted?.axes?.wdth)
  const weight = $derived(shown.fontWeight ?? tx.fontWeight)
  const stretch = $derived(shown.fontStretch ?? tx.fontStretch ?? 100)
  const uppercase = $derived(shown.textTransform === 'uppercase')
  const hasRuns = $derived(els.some((el) => !!el.paragraphs))
  /** a deck's sizes show in points, as PowerPoint's (docs/spec/editors.md); a design's in px */
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  const sizePx = $derived(shown.fontSize ?? tx.fontSize)
  const setSize = (value: number) => styleText(ids, { fontSize: fontSizeTyped(value, deck) })
  /** paragraph spacing and the column gap, stored in px: points in a deck (2 px each, up to
   *  72 pt as PowerPoint's), px elsewhere (up to 144 px) */
  const spacingUnit = $derived(textUnit(deck))
  const spacingShown = (px: number | undefined) => Math.round(textLengthShown(px ?? 0, deck))
  const spacingMax = $derived(textLengthShown(144, deck))

  const update = (fn: (el: TextElement) => void, transient = false) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type === 'text') fn(el)
      },
      { transient },
    )
  const set = (patch: Partial<TextElement>) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>)
</script>

<FontPickerPopover
  value={shown.fontFamily ?? tx.fontFamily}
  onChange={(family) => styleText(ids, { fontFamily: family })}
/>

<div class="font-size">
  <IconBtn
    label={t('Decrease font size')}
    data-command="toolbar.text.Decrease font size"
    onclick={() => stepFont(ids, -1)}
  >
    <Icon icon={Minus} size={14} />
  </IconBtn>
  <!-- pt in a deck, px elsewhere; a deck's typed px is a deck px (design-slides-more.md) -->
  <NumberField
    label=""
    ariaLabel={t('Font size')}
    command="toolbar.text.Font size value"
    value={textLengthShown(sizePx, deck)}
    min={textLengthShown(FONT_PX_MIN, deck)}
    max={textLengthShown(FONT_PX_MAX, deck)}
    unit={textUnit(deck)}
    parse={(text) => parseTextLength(text, deck)}
    width={28}
    onCommit={setSize}
  />
  {#if deck}
    <!-- PowerPoint's size list: the sizes − and + step through -->
    <Popover width={72}>
      {#snippet trigger(open)}
        <IconBtn label={t('Font size')} data-command="toolbar.text.Font size" active={open}>
          <Icon icon={ChevronDown} size={13} />
        </IconBtn>
      {/snippet}
      {#snippet children(close)}
        <div class="sizes" data-font-size-list>
          {#each FONT_SIZE_LIST as pt (pt)}
            <button
              type="button"
              data-font-size={pt}
              aria-pressed={textLengthShown(sizePx, true) === pt}
              class="size {textLengthShown(sizePx, true) === pt ? 'picked' : 'unpicked'}"
              onclick={() => {
                setSize(pt)
                close()
              }}>{pt}</button
            >
          {/each}
        </div>
      {/snippet}
    </Popover>
  {/if}
  <IconBtn
    label={t('Increase font size')}
    data-command="toolbar.text.Increase font size"
    onclick={() => stepFont(ids, 1)}
  >
    <Icon icon={Plus} size={14} />
  </IconBtn>
</div>

<ColorPickerPopover
  label="Text color"
  value={shown.color ?? tx.color}
  onChange={(fill) => {
    if (typeof fill === 'string') styleText(ids, { color: fill }, { transient: true })
  }}
/>
<!-- PowerPoint's Text Highlight Color: its fifteen colours, or none -->
<Popover width={196}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Text highlight color')}
      data-command="toolbar.text.Text highlight color"
      active={open || !!shown.highlight}
    >
      <span class="highlight" data-highlight-button>
        <Icon icon={Highlighter} size={14} />
        <span class="highlight-bar" style:background={shown.highlight || 'transparent'}></span>
      </span>
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="highlights" data-highlight-colors>
      {#each HIGHLIGHTS as color (color)}
        <button
          type="button"
          aria-label={color}
          data-highlight={color}
          data-command="toolbar.text.Text highlight color"
          class="highlight-swatch"
          style:background={color}
          onclick={() => {
            styleText(ids, { highlight: color })
            close()
          }}
        ></button>
      {/each}
    </div>
    <button
      type="button"
      class="no-highlight"
      data-command="toolbar.text.No color"
      onclick={() => {
        styleText(ids, { highlight: '' })
        close()
      }}>{t('No color')}</button
    >
  {/snippet}
</Popover>

<ToolbarDivider />

<IconBtn
  label={t('Bold')}
  data-command="toolbar.text.Bold"
  active={bold}
  onclick={() => toggleText(ids, tx, 'bold')}
>
  <Icon icon={Bold} size={15} />
</IconBtn>
<!-- weight and width: a variable font draws any of them (fonts.md, Italics and variable axes) -->
<Popover width={236}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Weight and width')}
      data-command="toolbar.text.Weight and width"
      active={open || stretch !== 100}
    >
      <Icon icon={UnfoldHorizontal} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel" data-font-axes>
      <SliderRow
        label={t('Weight')}
        command="toolbar.text.Weight"
        display={String(weight)}
        value={weight}
        min={weightRange[0]!}
        max={weightRange[1]!}
        step={weightRange[0]! % 100 || weightRange[1]! % 100 ? 50 : 100}
        onChange={(v) => styleText(ids, { fontWeight: v }, { transient: true })}
      />
      {#if widthRange}
        <SliderRow
          label={t('Width')}
          command="toolbar.text.Width"
          display="{stretch}%"
          value={Math.min(widthRange[1], Math.max(widthRange[0], stretch))}
          min={widthRange[0]}
          max={widthRange[1]}
          step={1}
          onChange={(v) => styleText(ids, { fontStretch: v }, { transient: true })}
        />
      {:else}
        <p class="no-width-axis" data-no-width-axis>{t('This font has no width axis')}</p>
      {/if}
    </div>
  {/snippet}
</Popover>
<IconBtn
  label={t('Italic')}
  data-command="toolbar.text.Italic"
  active={shown.italic === true}
  onclick={() => toggleText(ids, tx, 'italic')}
>
  <Icon icon={Italic} size={15} />
</IconBtn>
<IconBtn
  label={t('Underline')}
  data-command="toolbar.text.Underline"
  active={shown.underline === true}
  onclick={() => toggleText(ids, tx, 'underline')}
>
  <Icon icon={Underline} size={15} />
</IconBtn>
<IconBtn
  label={t('Strikethrough')}
  data-command="toolbar.text.Strikethrough"
  active={shown.strike === true}
  onclick={() => toggleText(ids, tx, 'strike')}
>
  <Icon icon={Strikethrough} size={15} />
</IconBtn>
<IconBtn
  label={t('Superscript')}
  data-command="toolbar.text.Superscript"
  active={shown.baseline === 'super'}
  onclick={() => toggleText(ids, tx, 'superscript')}
>
  <Icon icon={Superscript} size={15} />
</IconBtn>
<IconBtn
  label={t('Subscript')}
  data-command="toolbar.text.Subscript"
  active={shown.baseline === 'sub'}
  onclick={() => toggleText(ids, tx, 'subscript')}
>
  <Icon icon={Subscript} size={15} />
</IconBtn>
{#if hasRuns}
  <IconBtn
    label={t('Clear formatting')}
    data-command="toolbar.text.Clear formatting"
    onclick={() => clearFormatting(ids)}
  >
    <Icon icon={RemoveFormatting} size={15} />
  </IconBtn>
{/if}

<IconBtn
  label={t(ALIGN_LABEL[para.align])}
  data-command="toolbar.text.Align"
  onclick={() =>
    alignText(ids, ALIGN_ORDER[(ALIGN_ORDER.indexOf(para.align) + 1) % ALIGN_ORDER.length]!)}
>
  <Icon icon={ALIGN_ICONS[para.align]} size={15} />
</IconBtn>
<IconBtn
  label={t('Decrease list level')}
  data-command="toolbar.text.Decrease list level"
  disabled={!para.level}
  onclick={() => indentText(ids, -1)}
>
  <Icon icon={IndentDecrease} size={15} />
</IconBtn>
<IconBtn
  label={t('Increase list level')}
  data-command="toolbar.text.Increase list level"
  disabled={(para.level ?? 0) >= 8}
  onclick={() => indentText(ids, 1)}
>
  <Icon icon={IndentIncrease} size={15} />
</IconBtn>

{#if fixedHeight}
  <IconBtn
    label={t(VALIGN_LABEL[valign])}
    data-command="toolbar.text.Vertical alignment"
    onclick={() =>
      set({
        verticalAlign: VALIGN_ORDER[(VALIGN_ORDER.indexOf(valign) + 1) % VALIGN_ORDER.length],
      })}
  >
    <Icon icon={VALIGN_ICONS[valign]} size={15} />
  </IconBtn>
{/if}

<!-- PowerPoint's Text Direction and Columns -->
<Popover width={208}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Text direction')}
      data-command="toolbar.text.Text direction"
      active={open || !!tx.vertical}
    >
      <Icon icon={MoveVertical} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="directions" data-text-direction>
      {#each DIRECTIONS as d (d.value)}
        <button
          type="button"
          data-direction={d.value}
          data-command="toolbar.text.Text direction"
          aria-pressed={(tx.vertical ?? 'horizontal') === d.value}
          class="direction {(tx.vertical ?? 'horizontal') === d.value ? 'picked' : 'unpicked'}"
          onclick={() => {
            update((el) => {
              if (d.value === 'horizontal') delete el.vertical
              else Object.assign(el, { vertical: d.value, autoHeight: false })
            })
            close()
          }}>{t(d.label)}</button
        >
      {/each}
      <!-- PowerPoint's paragraph direction: the selected paragraphs, else the whole box -->
      <div class="menu-divider"></div>
      {#each [{ rtl: false, label: t('Left-to-right') }, { rtl: true, label: t('Right-to-left') }] as d (d.rtl)}
        <button
          type="button"
          data-paragraph-direction={d.rtl ? 'rtl' : 'ltr'}
          data-command={d.rtl ? 'toolbar.text.Right-to-left' : 'toolbar.text.Left-to-right'}
          aria-pressed={!!para.rtl === d.rtl}
          class="direction {!!para.rtl === d.rtl ? 'picked' : 'unpicked'}"
          onclick={() => {
            formatText(ids, (p) => {
              const next = { ...p }
              if (d.rtl) next.rtl = true
              else delete next.rtl
              return next
            })
            close()
          }}>{d.label}</button
        >
      {/each}
    </div>
  {/snippet}
</Popover>
<Popover width={208}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Columns')}
      data-command="toolbar.text.Columns"
      active={open || (tx.columns ?? 1) > 1}
    >
      <Icon icon={Columns2} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel" data-text-columns>
      <div class="columns">
        {#each [1, 2, 3] as n (n)}
          <button
            type="button"
            data-columns={n}
            data-command="toolbar.text.Columns"
            aria-pressed={(tx.columns ?? 1) === n}
            class="column-count {(tx.columns ?? 1) === n ? 'columns-on' : 'columns-off'}"
            onclick={() =>
              update((el) => {
                if (n === 1) {
                  delete el.columns
                  delete el.columnGap
                } else Object.assign(el, { columns: n, autoHeight: false })
              })}>{n}</button
          >
        {/each}
      </div>
      {#if (tx.columns ?? 1) > 1}
        <SliderRow
          label={t('Spacing')}
          command="toolbar.text.Spacing"
          display="{spacingShown(tx.columnGap)} {spacingUnit}"
          value={spacingShown(tx.columnGap)}
          min={0}
          max={spacingMax}
          onChange={(v) => update((el) => (el.columnGap = textLengthPx(v, deck)), true)}
        />
      {/if}
    </div>
  {/snippet}
</Popover>

<TextBoxOptions {els} {ids} />

<Popover width={236}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Line height & letter spacing')}
      data-command="toolbar.text.Line height & letter spacing"
      active={open}
    >
      <Icon icon={UnfoldVertical} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel">
      <SliderRow
        label={t('Line height')}
        command="toolbar.text.Line height"
        display="{tx.lineHeight.toFixed(2)}×"
        value={tx.lineHeight}
        min={0.7}
        max={3}
        step={0.05}
        onChange={(v) => update((el) => (el.lineHeight = v), true)}
      />
      <SliderRow
        label={t('Letter spacing')}
        command="toolbar.text.Letter spacing"
        display="{(shown.letterSpacing ?? tx.letterSpacing).toFixed(3)} em"
        value={shown.letterSpacing ?? tx.letterSpacing}
        min={-0.05}
        max={0.5}
        step={0.005}
        onChange={(v) => styleText(ids, { letterSpacing: v }, { transient: true })}
      />
      <!-- PowerPoint's paragraph spacing: points in a deck (2 px a point), px elsewhere -->
      <SliderRow
        label={t('Space before')}
        command="toolbar.text.Space before"
        display="{spacingShown(para.spaceBefore)} {spacingUnit}"
        value={spacingShown(para.spaceBefore)}
        min={0}
        max={spacingMax}
        onChange={(v) =>
          formatText(ids, (p) => ({ ...p, spaceBefore: textLengthPx(v, deck) }), {
            transient: true,
          })}
      />
      <SliderRow
        label={t('Space after')}
        command="toolbar.text.Space after"
        display="{spacingShown(para.spaceAfter)} {spacingUnit}"
        value={spacingShown(para.spaceAfter)}
        min={0}
        max={spacingMax}
        onChange={(v) =>
          formatText(ids, (p) => ({ ...p, spaceAfter: textLengthPx(v, deck) }), {
            transient: true,
          })}
      />
    </div>
  {/snippet}
</Popover>

<IconBtn
  label={t('Uppercase')}
  data-command="toolbar.text.Uppercase"
  active={uppercase}
  onclick={() => styleText(ids, { textTransform: uppercase ? 'none' : 'uppercase' })}
>
  <Icon icon={CaseUpper} size={16} />
</IconBtn>
<IconBtn
  label={t('Bulleted list')}
  data-command="toolbar.text.Bulleted list"
  active={tx.listStyle === 'bullet'}
  onclick={() => set({ listStyle: tx.listStyle === 'bullet' ? 'none' : 'bullet' })}
>
  <Icon icon={List} size={15} />
</IconBtn>
<IconBtn
  label={t('Numbered list')}
  data-command="toolbar.text.Numbered list"
  active={tx.listStyle === 'number'}
  onclick={() => set({ listStyle: tx.listStyle === 'number' ? 'none' : 'number' })}
>
  <Icon icon={ListOrdered} size={15} />
</IconBtn>
<!-- PowerPoint's Bullets and Numbering gallery -->
<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Bullets and numbering')}
      data-command="toolbar.text.Bullets and numbering"
      active={open}
    >
      <Icon icon={ChevronDown} size={13} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="lists" data-list-gallery>
      <span class="list-heading">{t('Bulleted list')}</span>
      <div class="bullets">
        {#each BULLETS as b (b)}
          <button
            type="button"
            data-bullet={b}
            data-command="toolbar.text.Bullets and numbering"
            aria-pressed={tx.listStyle === 'bullet' && (tx.bulletChar ?? '•') === b}
            class="bullet {tx.listStyle === 'bullet' && (tx.bulletChar ?? '•') === b
              ? 'list-on'
              : 'list-off'}"
            onclick={() => set({ listStyle: 'bullet', bulletChar: b })}>{b}</button
          >
        {/each}
      </div>
      <span class="list-heading">{t('Numbered list')}</span>
      <div class="number-styles">
        {#each NUMBER_STYLES as style (style)}
          <button
            type="button"
            data-number-style={style}
            data-command="toolbar.text.Bullets and numbering"
            aria-pressed={tx.listStyle === 'number' && (tx.numberStyle ?? 'arabicPeriod') === style}
            class="number-style {tx.listStyle === 'number' &&
            (tx.numberStyle ?? 'arabicPeriod') === style
              ? 'list-on'
              : 'list-off'}"
            onclick={() => set({ listStyle: 'number', numberStyle: style })}
            >{formatNumber(1, style)} {formatNumber(2, style)}</button
          >
        {/each}
      </div>
      {#if tx.listStyle === 'number'}
        <label class="list-field"
          >{t('Start at')}
          <input
            type="number"
            min="1"
            max={LIMITS.numberStart}
            class="number-input artboard-number"
            data-command="toolbar.text.Bullets and numbering"
            data-list-field="start"
            value={tx.numberStart ?? 1}
            onchange={(e) =>
              set({
                numberStart: Math.min(
                  Math.max(1, Math.round(Number(e.currentTarget.value) || 1)),
                  LIMITS.numberStart,
                ),
              })}
          /></label
        >
      {/if}
      {#if tx.listStyle === 'bullet' || tx.listStyle === 'number'}
        <div class="list-field">
          <span>{t('Color')}</span>
          <ColorPickerPopover
            label="Color"
            command="toolbar.text.Bullets and numbering"
            value={tx.bulletColor ?? tx.color}
            onChange={(fill) => {
              if (typeof fill === 'string') set({ bulletColor: fill })
            }}
          />
        </div>
        <label class="list-field"
          >{t('Size')}
          <UnitBox unit="%">
            {#snippet children(unitId)}
              <input
                type="text"
                inputmode="decimal"
                {@attach typedUnit('%')}
                min="25"
                max="400"
                step="5"
                class="number-input artboard-number"
                data-command="toolbar.text.Bullets and numbering"
                data-list-field="size"
                aria-describedby={unitId}
                value={tx.bulletSize ?? 100}
                onchange={(e) =>
                  set({
                    bulletSize: Math.min(
                      400,
                      Math.max(25, Math.round(Number(e.currentTarget.value) || 100)),
                    ),
                  })}
              />
            {/snippet}
          </UnitBox></label
        >
      {/if}
    </div>
  {/snippet}
</Popover>

<ToolbarDivider />
<!-- PowerPoint's WordArt Styles: fill, outline and shadow together -->
<Popover width={232}>
  {#snippet trigger(open)}
    <IconBtn label={t('WordArt styles')} data-command="toolbar.text.WordArt styles" active={open}>
      <span class="wordart-a">A</span>
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="panel">
      <WordArtGallery
        onPick={(i) => {
          update((el) => applyWordArt(el, wordArtLook(i, themeOf(editor.doc), el.fontSize)))
          close()
        }}
      />
    </div>
  {/snippet}
</Popover>
<!-- PowerPoint's Text Effects › Transform: the WordArt warps -->
<Popover width={232}>
  {#snippet trigger(open)}
    <IconBtn label={t('Transform')} data-command="toolbar.text.Transform" active={open}>
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path
          d="M2 5Q8 1 14 5M2 11Q8 15 14 11"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      </svg>
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="warps">
      <WarpGallery
        current={tx.warp?.preset}
        onPick={(preset) => {
          update((el) => setWarp(el, preset))
          close()
        }}
      />
    </div>
  {/snippet}
</Popover>
<EffectsPopover {els} />

<style>
  .font-size {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.125rem;
  }

  .sizes {
    max-height: 18rem;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .size {
    display: block;
    width: 100%;
    border-radius: 0.375rem;
    padding-inline: 0.625rem;
    padding-block: 0.25rem;
    text-align: right;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  @media (hover: hover) {
    .size:hover {
      background-color: var(--color-ink-50);
    }
  }

  .picked {
    font-weight: 600;
    color: var(--color-brand-700);
  }

  .unpicked {
    color: var(--color-ink-700);
  }

  .highlight {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .highlight-bar {
    margin-top: 0.125rem;
    height: 0.25rem;
    width: 1rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .highlights {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.375rem;
    padding: 0.75rem;
  }

  .highlight-swatch {
    height: 1.5rem;
    width: 1.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .no-highlight {
    display: block;
    width: 100%;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .no-highlight:hover {
      background-color: var(--color-ink-50);
    }
  }

  .panel {
    padding: 0.75rem;
  }

  .no-width-axis {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .directions {
    padding: 0.375rem;
  }

  .direction {
    display: block;
    width: 100%;
    border-radius: 0.375rem;
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    text-align: left;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  @media (hover: hover) {
    .direction:hover {
      background-color: var(--color-ink-50);
    }
  }

  .menu-divider {
    margin-block: 0.25rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
  }

  .columns {
    margin-bottom: 0.5rem;
    display: flex;
    gap: 0.25rem;
  }

  .column-count {
    flex: 1;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
  }

  .columns-on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .columns-off {
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .columns-off:hover {
      background-color: var(--color-ink-50);
    }
  }

  .lists {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .list-heading {
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .bullets {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .bullet {
    height: 1.75rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    font-size: 1rem;
    line-height: 1.5;
  }

  .list-on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
  }

  .list-off {
    border-color: var(--color-ink-200);
  }

  @media (hover: hover) {
    .list-off:hover {
      background-color: var(--color-ink-50);
    }
  }

  .number-styles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .number-style {
    height: 1.75rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
  }

  .list-field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .number-input {
    width: 4rem;
    text-align: right;
  }

  .wordart-a {
    font-size: 15px;
    line-height: 1;
    font-weight: 700;
    font-style: italic;
  }

  .warps {
    max-height: 24rem;
    overflow-y: auto;
    padding: 0.75rem;
  }
</style>
