<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render View commands in Svelte and guard asynchronous window menus. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocsTabInfo } from '@gladoffice/docs-core/shared/ipc'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { stepDocsZoom } from '../renderer/wheel-zoom'
  import type { ViewTabProps, WindowCommands } from '../renderer/view-controls'
  import Icon from './ViewIcon.svelte'
  import Caret from './ClipboardIcon.svelte'
  let {
    hasDoc,
    zoom,
    onZoom,
    onZoomFit,
    onZoomDialog,
    showAi,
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
  let winMenuOpen = $state(false)
  let windows = $state<DocsTabInfo[]>([])
  let winMenu: HTMLDivElement
  let windowTrigger: HTMLButtonElement
  let request = 0
  let disposed = false
  function closeWindows() {
    ++request
    winMenuOpen = false
  }
  async function toggleWindows() {
    if (winMenuOpen) {
      closeWindows()
      return
    }
    const current = ++request
    windows = []
    winMenuOpen = true
    try {
      const tabs = await windowCommands.list()
      if (!disposed && winMenuOpen && request === current) windows = tabs
    } catch {
      if (!disposed && request === current) closeWindows()
    }
  }
  $effect(() => {
    if (!winMenuOpen) return
    const pointer = (event: PointerEvent) => {
      if (!winMenu.contains(event.target as Node)) closeWindows()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        closeWindows()
        windowTrigger.focus()
      }
    }
    document.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', closeWindows)
    return () => {
      document.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', closeWindows)
    }
  })
  onDestroy(() => {
    disposed = true
    closeWindows()
  })
</script>

<div class="ribbon-group">
  <div class="ribbon-group-items">
    <button
      class={`rb-big ${viewMode === 'print' && !readMode ? 'active' : ''}`}
      aria-pressed={viewMode === 'print' && !readMode}
      disabled={!hasDoc}
      data-tip={t('ribbonPrintLayoutTip')}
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
      data-tip={t('ribbonWebLayoutTip')}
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
      data-tip={t('ribbonOutlineViewTip')}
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
      data-tip={t('ribbonReadModeTip')}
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
      data-tip={t('ribbonPagePreviewTip')}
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
      data-tip={t('ribbonZoomDialogTip')}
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
      data-tip={t('ribbonPageWidthTip')}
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
      data-tip={t('ribbonWholePageTip')}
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
        class={`rb-big gladoffice-ai ${showAi ? 'active' : ''}`}
        aria-pressed={showAi}
        data-tip={t('ribbonAiPanelTip')}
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
      data-tip={t('ribbonDarkModeTip')}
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
      data-tip={t('ribbonRulerTip')}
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
      data-tip={t('ribbonGridlinesTip')}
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
      data-tip={t('ribbonNavPaneTip')}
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
      data-tip={t('ribbonNewTabTip')}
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
      data-tip={t('ribbonSplitTip')}
      onclick={() => onSplitView(!splitView)}
    >
      <span class="rb-big-icon">
        <Icon kind="Split" />
      </span>
      <span>{t('ribbonSplit')}</span>
    </button>
    <div class="rb-split-wrap" bind:this={winMenu}>
      <button
        class="rb-big"
        data-tip={t('ribbonSwitchTabsTip')}
        aria-expanded={winMenuOpen}
        aria-haspopup="menu"
        bind:this={windowTrigger}
        onclick={() => void toggleWindows()}
      >
        <span class="rb-big-icon">
          <Icon kind="SwitchWindows" />
          <Caret kind="caret" size={10} />
        </span>
        <span>{t('ribbonSwitchTabs')}</span>
      </button>
      {#if winMenuOpen}
        <div class="layout-menu align-right" role="menu">
          {#each windows as item (item.id)}
            <button
              role="menuitem"
              onclick={() => {
                void windowCommands.focus(item.id)
                closeWindows()
              }}
            >
              {item.focused ? '✓ ' : ''}{item.title || 'GladOffice Docs'}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
  <div class="ribbon-group-label">{t('ribbonGroupWindow')}</div>
</div>
