<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render Docs status controls in Svelte and preserve reachable phone rows. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import type { ViewMode } from '../renderer/doc-state'
  import { stepDocsZoom, DOCS_ZOOM_MAX, DOCS_ZOOM_MIN } from '../renderer/wheel-zoom'
  import Icon from './ViewIcon.svelte'
  let {
    hasDoc,
    pageInfo,
    wordCount,
    status,
    trackChanges,
    trackDisabled,
    zoom,
    viewMode,
    readMode,
    onGoTo,
    onStats,
    onTrackChanges,
    onViewMode,
    onReadMode,
    onZoom,
    onZoomDialog,
    lang,
  }: {
    hasDoc: boolean
    pageInfo: { current: number; total: number }
    wordCount: number
    status: string
    trackChanges: boolean
    trackDisabled: boolean
    zoom: number
    viewMode: ViewMode
    readMode: boolean
    onGoTo(): void
    onStats(): void
    onTrackChanges(value: boolean): void
    onViewMode(mode: ViewMode): void
    onReadMode(value: boolean): void
    onZoom(value: number): void
    onZoomDialog(): void
    lang: Lang
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
</script>

<footer class="status-bar">
  <div class="status-left">
    {#if hasDoc}
      <button
        class="status-item status-btn status-page"
        data-tip={t('appGoToTitle')}
        onclick={onGoTo}
        >{t('appPageOf', { current: pageInfo.current, total: pageInfo.total })}</button
      >
      <button
        class="status-item status-btn status-wordcount"
        data-tip={t('appWordCountTitle')}
        onclick={onStats}>{t('appWordCountN', { n: wordCount })}</button
      >
      <button
        class={`status-item status-btn status-track${trackChanges ? ' on' : ''}`}
        data-tip={t('ribbonTrackChangesTip')}
        aria-pressed={trackChanges}
        disabled={trackDisabled}
        onclick={() => {
          if (!trackDisabled) onTrackChanges(!trackChanges)
        }}>{t(trackChanges ? 'appTrackChangesOn' : 'appTrackChangesOff')}</button
      >
    {:else}{t('appReady')}{/if}
    {#if status}<span class="status-msg">{` — ${status}`}</span>{/if}
  </div>
  <div class="status-right">
    {#if hasDoc}
      <div class="status-views" role="group" aria-label={t('ribbonGroupViews')}>
        <button
          class={`status-view-btn${viewMode === 'print' && !readMode ? ' on' : ''}`}
          data-tip={t('ribbonPrintLayout')}
          aria-label={t('ribbonPrintLayout')}
          aria-pressed={viewMode === 'print' && !readMode}
          onclick={() => {
            onViewMode('print')
            onReadMode(false)
          }}><Icon kind="PrintLayout" size={14} /></button
        >
        <button
          class={`status-view-btn${viewMode === 'web' ? ' on' : ''}`}
          data-tip={t('ribbonWebLayout')}
          aria-label={t('ribbonWebLayout')}
          aria-pressed={viewMode === 'web'}
          onclick={() => onViewMode('web')}><Icon kind="WebLayout" size={14} /></button
        >
        <button
          class={`status-view-btn${viewMode === 'outline' ? ' on' : ''}`}
          data-tip={t('ribbonOutlineView')}
          aria-label={t('ribbonOutlineView')}
          aria-pressed={viewMode === 'outline'}
          onclick={() => onViewMode('outline')}><Icon kind="OutlineView" size={14} /></button
        >
        <button
          class={`status-view-btn${readMode ? ' on' : ''}`}
          data-tip={t('ribbonReadMode')}
          aria-label={t('ribbonReadMode')}
          aria-pressed={readMode}
          onclick={() => onReadMode(!readMode)}><Icon kind="ReadMode" size={14} /></button
        >
      </div>
    {/if}
    <button
      class="zoom-btn"
      aria-label={t('ribbonZoomOut')}
      onclick={() => onZoom(stepDocsZoom(zoom, -1))}>−</button
    >
    <input
      class="zoom-slider"
      type="range"
      aria-label={t('ribbonZoomPercent')}
      min={DOCS_ZOOM_MIN}
      max={DOCS_ZOOM_MAX}
      step={10}
      value={Math.round(zoom)}
      oninput={(event) => onZoom(Number(event.currentTarget.value))}
    />
    <button
      class="zoom-btn"
      aria-label={t('ribbonZoomIn')}
      onclick={() => onZoom(stepDocsZoom(zoom, 1))}>+</button
    >
    <button
      class="zoom-value"
      data-tip={t('ribbonZoomDialog')}
      disabled={!hasDoc}
      onclick={onZoomDialog}>{Math.round(zoom)}%</button
    >
  </div>
</footer>

<style>
  @media (max-width: 639px) {
    .status-bar {
      height: auto;
      min-height: 24px;
      flex-wrap: wrap;
      gap: 4px 12px;
      padding: 4px 12px;
    }
    .status-left {
      flex: 1 1 100%;
      min-width: 0;
      flex-wrap: wrap;
      gap: 4px 12px;
      overflow: visible;
      white-space: normal;
    }
    .status-item {
      max-width: 100%;
      margin-right: 0;
      overflow-wrap: anywhere;
      text-align: start;
    }
    .status-msg {
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .status-right {
      flex: 1 1 100%;
      min-width: 0;
    }
    .zoom-slider {
      flex: 1 1 40px;
      width: auto;
      min-width: 40px;
    }
  }
</style>
