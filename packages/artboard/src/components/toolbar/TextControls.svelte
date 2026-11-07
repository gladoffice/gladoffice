<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import EffectsPopover from './EffectsPopover.svelte'
  import TextBoxOptions from './TextBoxOptions.svelte'
  import WordArtGallery from '../pickers/WordArtGallery.svelte'
  import WarpGallery from '../pickers/WarpGallery.svelte'
  import { applyWordArt, wordArtLook } from '../../text/wordArt'
  import { themeOf } from '../../utils/theme'
  import SliderRow from './SliderRow.svelte'
  import { BULLETS, NUMBER_STYLES, formatNumber } from '../../text/list'
  import { resolveKind } from '../../export/html/kind'
  import {
    FONT_PX_MAX,
    FONT_PX_MIN,
    FONT_SIZE_LIST,
    fontSizeShown,
    fontSizeTyped,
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

<div class="flex shrink-0 items-center gap-0.5">
  <IconBtn label={t('Decrease font size')} onclick={() => stepFont(ids, -1)}>
    <Icon icon={Minus} size={14} />
  </IconBtn>
  <NumberField
    label=""
    value={fontSizeShown(sizePx, deck)}
    min={fontSizeShown(FONT_PX_MIN, deck)}
    max={fontSizeShown(FONT_PX_MAX, deck)}
    width={32}
    onCommit={setSize}
  />
  {#if deck}
    <!-- PowerPoint's size list: the sizes − and + step through -->
    <Popover width={72}>
      {#snippet trigger(open)}
        <IconBtn label={t('Font size')} active={open}>
          <Icon icon={ChevronDown} size={13} />
        </IconBtn>
      {/snippet}
      {#snippet children(close)}
        <div class="max-h-72 overflow-y-auto p-1" data-font-size-list>
          {#each FONT_SIZE_LIST as pt (pt)}
            <button
              type="button"
              data-font-size={pt}
              aria-pressed={fontSizeShown(sizePx, true) === pt}
              class="block w-full rounded-md px-2.5 py-1 text-right text-xs hover:bg-ink-50 {fontSizeShown(
                sizePx,
                true,
              ) === pt
                ? 'font-semibold text-brand-700'
                : 'text-ink-700'}"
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
  <IconBtn label={t('Increase font size')} onclick={() => stepFont(ids, 1)}>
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
    <IconBtn label={t('Text highlight color')} active={open || !!shown.highlight}>
      <span class="relative flex flex-col items-center" data-highlight-button>
        <Icon icon={Highlighter} size={14} />
        <span
          class="mt-0.5 h-1 w-4 rounded-sm border border-ink-200"
          style:background={shown.highlight || 'transparent'}
        ></span>
      </span>
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="grid grid-cols-5 gap-1.5 p-3" data-highlight-colors>
      {#each HIGHLIGHTS as color (color)}
        <button
          type="button"
          aria-label={color}
          data-highlight={color}
          class="h-6 w-6 rounded border border-ink-200"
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
      class="block w-full border-t border-ink-100 px-3 py-2 text-left text-xs font-medium text-ink-700 hover:bg-ink-50"
      onclick={() => {
        styleText(ids, { highlight: '' })
        close()
      }}>{t('No color')}</button
    >
  {/snippet}
</Popover>

<ToolbarDivider />

<IconBtn label={t('Bold')} active={bold} onclick={() => toggleText(ids, tx, 'bold')}>
  <Icon icon={Bold} size={15} />
</IconBtn>
<!-- weight and width: a variable font draws any of them (fonts.md, Italics and variable axes) -->
<Popover width={236}>
  {#snippet trigger(open)}
    <IconBtn label={t('Weight and width')} active={open || stretch !== 100}>
      <Icon icon={UnfoldHorizontal} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="p-3" data-font-axes>
      <SliderRow
        label={t('Weight')}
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
          display="{stretch}%"
          value={Math.min(widthRange[1], Math.max(widthRange[0], stretch))}
          min={widthRange[0]}
          max={widthRange[1]}
          step={1}
          onChange={(v) => styleText(ids, { fontStretch: v }, { transient: true })}
        />
      {:else}
        <p class="text-xs text-ink-500" data-no-width-axis>{t('This font has no width axis')}</p>
      {/if}
    </div>
  {/snippet}
</Popover>
<IconBtn
  label={t('Italic')}
  active={shown.italic === true}
  onclick={() => toggleText(ids, tx, 'italic')}
>
  <Icon icon={Italic} size={15} />
</IconBtn>
<IconBtn
  label={t('Underline')}
  active={shown.underline === true}
  onclick={() => toggleText(ids, tx, 'underline')}
>
  <Icon icon={Underline} size={15} />
</IconBtn>
<IconBtn
  label={t('Strikethrough')}
  active={shown.strike === true}
  onclick={() => toggleText(ids, tx, 'strike')}
>
  <Icon icon={Strikethrough} size={15} />
</IconBtn>
<IconBtn
  label={t('Superscript')}
  active={shown.baseline === 'super'}
  onclick={() => toggleText(ids, tx, 'superscript')}
>
  <Icon icon={Superscript} size={15} />
</IconBtn>
<IconBtn
  label={t('Subscript')}
  active={shown.baseline === 'sub'}
  onclick={() => toggleText(ids, tx, 'subscript')}
>
  <Icon icon={Subscript} size={15} />
</IconBtn>
{#if hasRuns}
  <IconBtn label={t('Clear formatting')} onclick={() => clearFormatting(ids)}>
    <Icon icon={RemoveFormatting} size={15} />
  </IconBtn>
{/if}

<IconBtn
  label={t(ALIGN_LABEL[para.align])}
  onclick={() =>
    alignText(ids, ALIGN_ORDER[(ALIGN_ORDER.indexOf(para.align) + 1) % ALIGN_ORDER.length]!)}
>
  <Icon icon={ALIGN_ICONS[para.align]} size={15} />
</IconBtn>
<IconBtn
  label={t('Decrease list level')}
  disabled={!para.level}
  onclick={() => indentText(ids, -1)}
>
  <Icon icon={IndentDecrease} size={15} />
</IconBtn>
<IconBtn
  label={t('Increase list level')}
  disabled={(para.level ?? 0) >= 8}
  onclick={() => indentText(ids, 1)}
>
  <Icon icon={IndentIncrease} size={15} />
</IconBtn>

{#if fixedHeight}
  <IconBtn
    label={t(VALIGN_LABEL[valign])}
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
    <IconBtn label={t('Text direction')} active={open || !!tx.vertical}>
      <Icon icon={MoveVertical} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="p-1.5" data-text-direction>
      {#each DIRECTIONS as d (d.value)}
        <button
          type="button"
          data-direction={d.value}
          aria-pressed={(tx.vertical ?? 'horizontal') === d.value}
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-ink-50 {(tx.vertical ??
            'horizontal') === d.value
            ? 'font-semibold text-brand-700'
            : 'text-ink-700'}"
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
      <div class="my-1 border-t border-ink-100"></div>
      {#each [{ rtl: false, label: t('Left-to-right') }, { rtl: true, label: t('Right-to-left') }] as d (d.rtl)}
        <button
          type="button"
          data-paragraph-direction={d.rtl ? 'rtl' : 'ltr'}
          aria-pressed={!!para.rtl === d.rtl}
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-ink-50 {!!para.rtl ===
          d.rtl
            ? 'font-semibold text-brand-700'
            : 'text-ink-700'}"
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
    <IconBtn label={t('Columns')} active={open || (tx.columns ?? 1) > 1}>
      <Icon icon={Columns2} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="p-3" data-text-columns>
      <div class="mb-2 flex gap-1">
        {#each [1, 2, 3] as n (n)}
          <button
            type="button"
            data-columns={n}
            aria-pressed={(tx.columns ?? 1) === n}
            class="flex-1 rounded-md border px-2 py-1 text-xs font-semibold {(tx.columns ?? 1) === n
              ? 'border-brand-400 bg-brand-50 text-brand-700'
              : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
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
          display="{Math.round((tx.columnGap ?? 0) / 2)} pt"
          value={Math.round((tx.columnGap ?? 0) / 2)}
          min={0}
          max={72}
          onChange={(v) => update((el) => (el.columnGap = v * 2), true)}
        />
      {/if}
    </div>
  {/snippet}
</Popover>

<TextBoxOptions {els} {ids} />

<Popover width={236}>
  {#snippet trigger(open)}
    <IconBtn label={t('Line height & letter spacing')} active={open}>
      <Icon icon={UnfoldVertical} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="p-3">
      <SliderRow
        label={t('Line height')}
        display={tx.lineHeight.toFixed(2)}
        value={tx.lineHeight}
        min={0.7}
        max={3}
        step={0.05}
        onChange={(v) => update((el) => (el.lineHeight = v), true)}
      />
      <SliderRow
        label={t('Letter spacing')}
        display="{(shown.letterSpacing ?? tx.letterSpacing).toFixed(3)}em"
        value={shown.letterSpacing ?? tx.letterSpacing}
        min={-0.05}
        max={0.5}
        step={0.005}
        onChange={(v) => styleText(ids, { letterSpacing: v }, { transient: true })}
      />
      <!-- PowerPoint's paragraph spacing, in points (2 px a point) -->
      <SliderRow
        label={t('Space before')}
        display="{Math.round((para.spaceBefore ?? 0) / 2)} pt"
        value={Math.round((para.spaceBefore ?? 0) / 2)}
        min={0}
        max={72}
        onChange={(v) =>
          formatText(ids, (p) => ({ ...p, spaceBefore: v * 2 }), { transient: true })}
      />
      <SliderRow
        label={t('Space after')}
        display="{Math.round((para.spaceAfter ?? 0) / 2)} pt"
        value={Math.round((para.spaceAfter ?? 0) / 2)}
        min={0}
        max={72}
        onChange={(v) => formatText(ids, (p) => ({ ...p, spaceAfter: v * 2 }), { transient: true })}
      />
    </div>
  {/snippet}
</Popover>

<IconBtn
  label={t('Uppercase')}
  active={uppercase}
  onclick={() => styleText(ids, { textTransform: uppercase ? 'none' : 'uppercase' })}
>
  <Icon icon={CaseUpper} size={16} />
</IconBtn>
<IconBtn
  label={t('Bulleted list')}
  active={tx.listStyle === 'bullet'}
  onclick={() => set({ listStyle: tx.listStyle === 'bullet' ? 'none' : 'bullet' })}
>
  <Icon icon={List} size={15} />
</IconBtn>
<IconBtn
  label={t('Numbered list')}
  active={tx.listStyle === 'number'}
  onclick={() => set({ listStyle: tx.listStyle === 'number' ? 'none' : 'number' })}
>
  <Icon icon={ListOrdered} size={15} />
</IconBtn>
<!-- PowerPoint's Bullets and Numbering gallery -->
<Popover width={248}>
  {#snippet trigger(open)}
    <IconBtn label={t('Bullets and numbering')} active={open}>
      <Icon icon={ChevronDown} size={13} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col gap-2 p-3 text-xs" data-list-gallery>
      <span class="font-semibold text-ink-500">{t('Bulleted list')}</span>
      <div class="grid grid-cols-8 gap-1">
        {#each BULLETS as b (b)}
          <button
            type="button"
            data-bullet={b}
            aria-pressed={tx.listStyle === 'bullet' && (tx.bulletChar ?? '•') === b}
            class="h-7 rounded border text-base {tx.listStyle === 'bullet' &&
            (tx.bulletChar ?? '•') === b
              ? 'border-brand-400 bg-brand-50'
              : 'border-ink-200 hover:bg-ink-50'}"
            onclick={() => set({ listStyle: 'bullet', bulletChar: b })}>{b}</button
          >
        {/each}
      </div>
      <span class="font-semibold text-ink-500">{t('Numbered list')}</span>
      <div class="grid grid-cols-4 gap-1">
        {#each NUMBER_STYLES as style (style)}
          <button
            type="button"
            data-number-style={style}
            aria-pressed={tx.listStyle === 'number' && (tx.numberStyle ?? 'arabicPeriod') === style}
            class="h-7 rounded border {tx.listStyle === 'number' &&
            (tx.numberStyle ?? 'arabicPeriod') === style
              ? 'border-brand-400 bg-brand-50'
              : 'border-ink-200 hover:bg-ink-50'}"
            onclick={() => set({ listStyle: 'number', numberStyle: style })}
            >{formatNumber(1, style)} {formatNumber(2, style)}</button
          >
        {/each}
      </div>
      {#if tx.listStyle === 'number'}
        <label class="flex items-center justify-between gap-2"
          >{t('Start at')}
          <input
            type="number"
            min="1"
            class="h-7 w-16 rounded border border-ink-200 bg-surface px-1 text-right"
            value={tx.numberStart ?? 1}
            onchange={(e) =>
              set({ numberStart: Math.max(1, Math.round(Number(e.currentTarget.value) || 1)) })}
          /></label
        >
      {/if}
      {#if tx.listStyle === 'bullet' || tx.listStyle === 'number'}
        <div class="flex items-center justify-between gap-2">
          <span>{t('Color')}</span>
          <ColorPickerPopover
            label="Color"
            value={tx.bulletColor ?? tx.color}
            onChange={(fill) => {
              if (typeof fill === 'string') set({ bulletColor: fill })
            }}
          />
        </div>
        <label class="flex items-center justify-between gap-2"
          >{t('Size')} (%)
          <input
            type="number"
            min="25"
            max="400"
            step="5"
            class="h-7 w-16 rounded border border-ink-200 bg-surface px-1 text-right"
            value={tx.bulletSize ?? 100}
            onchange={(e) =>
              set({
                bulletSize: Math.min(
                  400,
                  Math.max(25, Math.round(Number(e.currentTarget.value) || 100)),
                ),
              })}
          /></label
        >
      {/if}
    </div>
  {/snippet}
</Popover>

<ToolbarDivider />
<!-- PowerPoint's WordArt Styles: fill, outline and shadow together -->
<Popover width={232}>
  {#snippet trigger(open)}
    <IconBtn label={t('WordArt styles')} active={open}>
      <span class="text-[15px] font-bold italic leading-none">A</span>
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <div class="p-3">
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
    <IconBtn label={t('Transform')} active={open}>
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
    <div class="max-h-96 overflow-y-auto p-3">
      <WarpGallery
        current={tx.warp?.preset}
        onPick={(preset) => {
          update((el) => {
            if (preset) {
              el.warp = { preset }
              // a warped box's text fills the box
              el.autoHeight = false
            } else delete el.warp
          })
          close()
        }}
      />
    </div>
  {/snippet}
</Popover>
<EffectsPopover {els} />
