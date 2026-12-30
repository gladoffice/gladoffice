<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { platformShortcuts, type Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { BookOpen, FileText, Globe, ListTree } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import type { ViewMode } from '../renderer/doc-state'
  import {
    clampDocsZoom,
    stepDocsZoom,
    DOCS_ZOOM_MAX,
    DOCS_ZOOM_MIN,
    type ZoomFitMode,
  } from '../renderer/wheel-zoom'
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
    onZoomFit,
    onShortcuts,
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
    onZoomFit(mode: ZoomFitMode): void
    /** opens the Keyboard Shortcuts list (editors.md, Keyboard shortcuts button) */
    onShortcuts(): void
    lang: Lang
  } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
  /** ScreenTips with no shortcut: Docs' Ctrl+0 (100 %) and Ctrl+Alt+0 (Normal style) are
   *  taken (docs/spec/editors.md, Docs and Sheets status bar icons and zoom group) */
  const tip = (label: string) => ({ 'data-tip': label })
</script>

<footer class="status-bar" data-status-bar>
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
    <!-- a live region, there before any message: the progress of a long action is announced
    and reaches every reader of the page (docs/spec/shell.md, Long actions) -->
    <span class="status-msg" role="status">{status ? ` — ${status}` : ''}</span>
  </div>
  <div class="status-right">
    {#if hasDoc}
      <div class="status-views" role="group" aria-label={t('ribbonGroupViews')}>
        <button
          class="status-icon-btn"
          data-tip={t('ribbonPrintLayout')}
          aria-label={t('ribbonPrintLayout')}
          aria-pressed={viewMode === 'print' && !readMode}
          onclick={() => {
            onViewMode('print')
            onReadMode(false)
          }}><Icon icon={FileText} /></button
        >
        <button
          class="status-icon-btn"
          data-tip={t('ribbonWebLayout')}
          aria-label={t('ribbonWebLayout')}
          aria-pressed={viewMode === 'web'}
          onclick={() => onViewMode('web')}><Icon icon={Globe} /></button
        >
        <button
          class="status-icon-btn"
          data-tip={t('ribbonOutlineView')}
          aria-label={t('ribbonOutlineView')}
          aria-pressed={viewMode === 'outline'}
          onclick={() => onViewMode('outline')}><Icon icon={ListTree} /></button
        >
        <button
          class="status-icon-btn"
          data-tip={t('ribbonReadMode')}
          aria-label={t('ribbonReadMode')}
          aria-pressed={readMode}
          onclick={() => onReadMode(!readMode)}><Icon icon={BookOpen} /></button
        >
      </div>
      <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button) -->
      <ShortcutsButton
        label={t('appScTitle')}
        keys={platformShortcuts('⌘/', lang)}
        onclick={onShortcuts}
      />
      <ZoomGroup
        zoom={zoom / 100}
        min={DOCS_ZOOM_MIN / 100}
        max={DOCS_ZOOM_MAX / 100}
        labels={{
          zoom: t('ribbonZoomDialog'),
          zoomOut: t('ribbonZoomOut'),
          zoomIn: t('ribbonZoomIn'),
          zoomLevel: t('ribbonZoomLevel'),
          fitWidth: t('ribbonFitWidth'),
          fitPage: t('ribbonFitWidthHeight'),
        }}
        {tip}
        onZoomTo={(value) => onZoom(clampDocsZoom(Math.round(value * 100)))}
        onZoomOut={() => onZoom(stepDocsZoom(zoom, -1))}
        onZoomIn={() => onZoom(stepDocsZoom(zoom, 1))}
        onFitWidth={() => onZoomFit('width')}
        onFitPage={() => onZoomFit('page')}
        class="status-zoom"
        buttonClass="status-icon-btn"
        sliderClass="status-zoom-slider"
        percentClass="status-zoom-percent"
        fieldClass="status-zoom-field"
      />
    {/if}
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
      flex-wrap: wrap;
    }
    /* as in the artboard and PDF editors, the phone row has no slider */
    .status-right :global(.status-zoom-slider) {
      display: none;
    }
  }
</style>
