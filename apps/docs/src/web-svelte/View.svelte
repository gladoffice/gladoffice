<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { stepDocsZoom } from '../renderer/wheel-zoom'
  import type { ViewTabProps, WindowCommands } from '../renderer/view-controls'
  import Icon from './ViewIcon.svelte'
  let {
    hasDoc,
    zoom,
    onZoom,
    onZoomFit,
    onZoomDialog,
    aiAvailable = false,
    onToggleAi,
    darkPage,
    onDarkPage,
    showRuler,
    onShowRuler,
    showNav,
    onShowNav,
    viewMode,
    onViewMode,
    readMode,
    onReadMode,
    showGrid,
    onShowGrid,
    splitView,
    onSplitView,
    onPagePreview,
    windowCommands,
    lang,
  }: ViewTabProps & { windowCommands: WindowCommands; lang: Lang } = $props()
  const t: TFunc = (key, values) => translate(lang, key, values)
</script>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class={`rb-big ${viewMode === 'print' && !readMode ? 'active' : ''}`}
      aria-pressed={viewMode === 'print' && !readMode}
      disabled={!hasDoc}
      aria-label={t('ribbonPrintLayout')}
      data-tip={t('ribbonPrintLayoutTip')}
      data-command="view.ribbonPrintLayout"
      onclick={() => {
        onViewMode('print')
        onReadMode(false)
      }}
    >
      <span class="rb-big-icon">
        <Icon kind="PrintLayout" />
      </span>
      <span>{t('ribbonPrintLayout')}</span>
    </button>
    <button
      class={`rb-big ${viewMode === 'web' ? 'active' : ''}`}
      aria-pressed={viewMode === 'web'}
      disabled={!hasDoc}
      aria-label={t('ribbonWebLayout')}
      data-tip={t('ribbonWebLayoutTip')}
      data-command="view.ribbonWebLayout"
      onclick={() => onViewMode(viewMode === 'web' ? 'print' : 'web')}
    >
      <span class="rb-big-icon">
        <Icon kind="WebLayout" />
      </span>
      <span>{t('ribbonWebLayout')}</span>
    </button>
    <button
      class={`rb-big ${viewMode === 'outline' ? 'active' : ''}`}
      aria-pressed={viewMode === 'outline'}
      disabled={!hasDoc}
      aria-label={t('ribbonOutlineView')}
      data-tip={t('ribbonOutlineViewTip')}
      data-command="view.ribbonOutlineView"
      onclick={() => onViewMode(viewMode === 'outline' ? 'print' : 'outline')}
    >
      <span class="rb-big-icon">
        <Icon kind="OutlineView" />
      </span>
      <span>{t('ribbonOutlineView')}</span>
    </button>
    <button
      class={`rb-big ${readMode ? 'active' : ''}`}
      aria-pressed={readMode}
      disabled={!hasDoc}
      aria-label={t('ribbonReadMode')}
      data-tip={t('ribbonReadModeTip')}
      data-command="view.ribbonReadMode"
      onclick={() => onReadMode(!readMode)}
    >
      <span class="rb-big-icon">
        <Icon kind="ReadMode" />
      </span>
      <span>{t('ribbonReadMode')}</span>
    </button>
    <button
      class="rb-big"
      disabled={!hasDoc || viewMode !== 'print' || readMode}
      aria-label={t('ribbonPagePreview')}
      data-tip={t('ribbonPagePreviewTip')}
      data-command="view.ribbonPagePreview"
      onclick={onPagePreview}
    >
      <span class="rb-big-icon">
        <Icon kind="WholePage" />
      </span>
      <span>{t('ribbonPagePreview')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupViews')}</div>
</div>

<div class="ribbon-sep"></div>
<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class="rb-big"
      disabled={!hasDoc}
      aria-label={t('ribbonZoomDialog')}
      data-tip={t('ribbonZoomDialogTip')}
      data-command="view.ribbonZoomDialog"
      onclick={onZoomDialog}
    >
      <span class="rb-big-icon">
        <Icon kind="Zoom" />
      </span>
      <span>{t('ribbonZoomDialog')}</span>
    </button>
    <button
      class="rb-big"
      disabled={!hasDoc}
      data-tip={t('ribbonZoomOut')}
      data-command="view.ribbonZoomOut"
      onclick={() => onZoom(stepDocsZoom(zoom, -1))}
    >
      <span class="rb-big-icon">
        <Icon kind="ZoomOut" />
      </span>
      <span>{t('ribbonZoomOut')}</span>
    </button>
    <button
      class="rb-big"
      disabled={!hasDoc}
      data-tip={t('ribbonZoomIn')}
      data-command="view.ribbonZoomIn"
      onclick={() => onZoom(stepDocsZoom(zoom, 1))}
    >
      <span class="rb-big-icon">
        <Icon kind="ZoomIn" />
      </span>
      <span>{t('ribbonZoomIn')}</span>
    </button>
    <button
      class={`rb-big ${zoom === 100 ? 'active' : ''}`}
      aria-pressed={zoom === 100}
      disabled={!hasDoc}
      data-tip={t('ribbonZoom100Tip')}
      data-command="view.ribbonZoom100"
      aria-label={t('ribbonZoom100Tip')}
      onclick={() => onZoom(100)}
    >
      <span class="rb-big-icon">
        <Icon kind="Zoom100" />
      </span>
      <span>100%</span>
    </button>
    <button
      class="rb-big"
      disabled={!hasDoc}
      aria-label={t('ribbonPageWidth')}
      data-tip={t('ribbonPageWidthTip')}
      data-command="view.ribbonPageWidth"
      onclick={() => onZoomFit('width')}
    >
      <span class="rb-big-icon">
        <Icon kind="PageWidth" />
      </span>
      <span>{t('ribbonPageWidth')}</span>
    </button>
    <button
      class="rb-big"
      disabled={!hasDoc}
      aria-label={t('ribbonWholePage')}
      data-tip={t('ribbonWholePageTip')}
      data-command="view.ribbonWholePage"
      onclick={() => onZoomFit('page')}
    >
      <span class="rb-big-icon">
        <Icon kind="WholePage" />
      </span>
      <span>{t('ribbonWholePage')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupZoom')}</div>
</div>

<div class="ribbon-sep"></div>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    {#if aiAvailable}
      <button
        class="rb-big gladoffice-ai"
        aria-label={t('ribbonAiPanel')}
        data-tip={t('ribbonAiPanelTip')}
        data-command="view.ribbonAiPanel"
        onclick={() => {
          if (aiAvailable) onToggleAi()
        }}
      >
        <span class="rb-big-icon">
          <Icon kind="AiPanel" />
        </span>
        <span>{t('ribbonAiPanel')}</span>
      </button>
    {/if}
    <button
      class={`rb-big ${darkPage ? 'active' : ''}`}
      aria-pressed={darkPage}
      aria-label={t('ribbonDarkMode')}
      data-tip={t('ribbonDarkModeTip')}
      data-command="view.ribbonDarkMode"
      onclick={() => onDarkPage(!darkPage)}
    >
      <span class="rb-big-icon">
        <Icon kind="Moon" />
      </span>
      <span>{t('ribbonDarkMode')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupAppearance')}</div>
</div>

<div class="ribbon-sep"></div>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class={`rb-big ${showRuler ? 'active' : ''}`}
      aria-pressed={showRuler}
      disabled={!hasDoc}
      aria-label={t('ribbonRuler')}
      data-tip={t('ribbonRulerTip')}
      data-command="view.ribbonRuler"
      onclick={() => onShowRuler(!showRuler)}
    >
      <span class="rb-big-icon">
        <Icon kind="Ruler" />
      </span>
      <span>{t('ribbonRuler')}</span>
    </button>
    <button
      class={`rb-big ${showGrid ? 'active' : ''}`}
      aria-pressed={showGrid}
      disabled={!hasDoc}
      aria-label={t('ribbonGridlines')}
      data-tip={t('ribbonGridlinesTip')}
      data-command="view.ribbonGridlines"
      onclick={() => onShowGrid(!showGrid)}
    >
      <span class="rb-big-icon">
        <Icon kind="Gridlines" />
      </span>
      <span>{t('ribbonGridlines')}</span>
    </button>
    <button
      class={`rb-big ${showNav ? 'active' : ''}`}
      aria-pressed={showNav}
      disabled={!hasDoc}
      aria-label={t('ribbonNavPane')}
      data-tip={t('ribbonNavPaneTip')}
      data-command="view.ribbonNavPane"
      onclick={() => onShowNav(!showNav)}
    >
      <span class="rb-big-icon">
        <Icon kind="NavPane" />
      </span>
      <span>{t('ribbonNavPane')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupShow')}</div>
</div>

<div class="ribbon-sep"></div>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class="rb-big"
      aria-label={t('ribbonNewTab')}
      data-tip={t('ribbonNewTabTip')}
      data-command="view.ribbonNewTab"
      onclick={() => void windowCommands.openNew()}
    >
      <span class="rb-big-icon">
        <Icon kind="NewWindow" />
      </span>
      <span>{t('ribbonNewTab')}</span>
    </button>
    <button
      class={`rb-big ${splitView ? 'active' : ''}`}
      aria-pressed={splitView}
      disabled={!hasDoc}
      aria-label={t('ribbonSplit')}
      data-tip={t('ribbonSplitTip')}
      data-command="view.ribbonSplit"
      onclick={() => onSplitView(!splitView)}
    >
      <span class="rb-big-icon">
        <Icon kind="Split" />
      </span>
      <span>{t('ribbonSplit')}</span>
    </button>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupWindow')}</div>
</div>
