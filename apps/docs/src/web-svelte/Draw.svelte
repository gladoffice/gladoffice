<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import type { InkTool } from '@gladoffice/docs-core/editor/ink'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    INK_COLORS,
    PEN_WIDTHS,
    HIGHLIGHTER_WIDTHS,
    type InkPenSettings,
  } from '../renderer/ink-controls'
  import { COLOR_NAME_KEYS } from '../renderer/ribbon-color-model'
  import Icon from './DrawIcon.svelte'
  let {
    hasDoc,
    tool,
    onTool,
    pen,
    onPen,
    highlighter,
    onHighlighter,
    annotationCount,
    onClearAll,
    lang,
  }: {
    hasDoc: boolean
    tool: InkTool
    onTool(tool: InkTool): void
    pen: InkPenSettings
    onPen(settings: InkPenSettings): void
    highlighter: InkPenSettings
    onHighlighter(settings: InkPenSettings): void
    annotationCount: number
    onClearAll(): void
    lang: Lang
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  const editingHighlighter = $derived(tool === 'highlighter')
  const active = $derived(editingHighlighter ? highlighter : pen)
  const setActive = (value: InkPenSettings) => {
    if (hasDoc) (editingHighlighter ? onHighlighter : onPen)(value)
  }
  const widths = $derived(editingHighlighter ? HIGHLIGHTER_WIDTHS : PEN_WIDTHS)
  const tools: readonly [InkTool, StringKey, StringKey][] = [
    ['pen', 'ribbonPen', 'ribbonPenTip'],
    ['highlighter', 'ribbonHighlighter', 'ribbonHighlighterTip'],
    ['eraser', 'ribbonEraser', 'ribbonEraserTip'],
  ]
</script>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class={`rb-big ${tool === 'select' ? 'active' : ''}`}
      aria-pressed={tool === 'select'}
      disabled={!hasDoc}
      data-tip={t('ribbonSelectTip')}
      data-command="draw.select"
      aria-label={t('ribbonSelect')}
      onclick={() => {
        if (hasDoc) onTool('select')
      }}
    >
      <span class="rb-big-icon"><Icon kind="select" /></span><span>{t('ribbonSelect')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonSelect')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    {#each tools as [kind, label, tip] (kind)}
      <button
        class={`rb-big ${tool === kind ? 'active' : ''}`}
        aria-pressed={tool === kind}
        disabled={!hasDoc}
        data-tip={t(tip)}
        data-command={`draw.${kind}`}
        aria-label={t(label)}
        onclick={() => {
          if (hasDoc) onTool(kind)
        }}
      >
        <span
          class="rb-big-icon"
          style:color={kind === 'pen'
            ? `#${pen.color}`
            : kind === 'highlighter'
              ? `#${highlighter.color}`
              : undefined}><Icon {kind} /></span
        >
        <span>{t(label)}</span>
      </button>
    {/each}
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupDrawingTools')}</div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items ink-settings">
    <div class="ink-swatches">
      {#each INK_COLORS as hex (hex)}
        <button
          class={`ink-swatch ${active.color === hex ? 'active' : ''}`}
          aria-pressed={active.color === hex}
          style:background={`#${hex}`}
          data-tip={t(COLOR_NAME_KEYS[hex])}
          aria-label={t(COLOR_NAME_KEYS[hex])}
          disabled={!hasDoc}
          onclick={() => setActive({ ...active, color: hex })}
        ></button>
      {/each}
    </div>
    <div class="ink-widths">
      {#each widths as width (width)}
        <button
          class={`ink-width ${active.width === width ? 'active' : ''}`}
          aria-pressed={active.width === width}
          data-tip={t('ribbonPixels', { w: width })}
          aria-label={t('ribbonPixels', { w: width })}
          disabled={!hasDoc}
          onclick={() => setActive({ ...active, width })}
        >
          <span
            class="ink-width-dot"
            style:width={`${Math.min(16, width * 2 + 2)}px`}
            style:height={`${Math.min(16, width * 2 + 2)}px`}
            style:background={`#${active.color}`}
          ></span>
        </button>
      {/each}
    </div>
  </div>
  <div class="ribbon-group-label">
    {t(editingHighlighter ? 'ribbonHighlighterStyle' : 'ribbonPenStyle')}
  </div>
</div>
<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class="rb-big"
      disabled={!hasDoc || annotationCount === 0}
      data-tip={t('ribbonClearAllTip')}
      data-command="draw.clear-all"
      aria-label={t('ribbonClearAll')}
      onclick={() => {
        if (hasDoc && annotationCount > 0) onClearAll()
      }}
    >
      <span class="rb-big-icon"><Icon kind="eraser" /></span><span>{t('ribbonClearAll')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupClear')}</div>
</div>
