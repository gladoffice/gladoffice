<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: compose the migrated Docs Svelte interface around the native document controller. -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
  import AiAskPopover from './AiAskPopover.svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
  import type { DocsWebHost } from '../web/host'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    createDocumentController,
    type DocumentController,
  } from '../renderer/document-controller.svelte'
  import { previewStyle } from '../renderer/preview-style'
  import type { ZoomFitMode } from '../renderer/wheel-zoom'
  import EditorSurface from './EditorSurface.svelte'
  import Pagination from './Pagination.svelte'
  import ToastHost from './ToastHost.svelte'
  import Ribbon from './Ribbon.svelte'
  import Find from './Find.svelte'
  import NavigationPane from './NavigationPane.svelte'
  import PasteOptions from './PasteOptions.svelte'
  import Ruler from './Ruler.svelte'
  import HeaderFooter from './HeaderFooter.svelte'
  import PageNotes from './PageNotes.svelte'
  import InkOverlay from './InkOverlay.svelte'
  import CommentsPanel from './CommentsPanel.svelte'
  import StylesPane from './StylesPane.svelte'
  import ComparePanel from './ComparePanel.svelte'
  import StatusBar from './StatusBar.svelte'
  import Shortcuts from './Shortcuts.svelte'
  import InsertDialog from './InsertDialog.svelte'
  import FieldDialog from './FieldDialog.svelte'
  import Zoom from './Zoom.svelte'
  import InsertEquation from './InsertEquation.svelte'
  import ContextMenu from './ContextMenu.svelte'
  import ImageViewer from './ImageViewer.svelte'
  import FontDialog from './FontDialog.svelte'
  import ParagraphDialog from './ParagraphDialog.svelte'
  import TablePropertiesDialog from './TablePropertiesDialog.svelte'
  import TableCellsDialog from './TableCellsDialog.svelte'
  import DefineBulletDialog from './DefineBulletDialog.svelte'
  import DefineNumberFormatDialog from './DefineNumberFormatDialog.svelte'
  import DefineMultilevelDialog from './DefineMultilevelDialog.svelte'
  import SetNumberingValueDialog from './SetNumberingValueDialog.svelte'
  import AdjustListIndentsDialog from './AdjustListIndentsDialog.svelte'
  import PromptModal from './PromptModal.svelte'
  import PagePreview from './PagePreview.svelte'
  import Print from './Print.svelte'
  import WordCount from './WordCount.svelte'
  import AutoCorrect from './AutoCorrect.svelte'
  import Preferences from './Preferences.svelte'
  import PasswordDialog from './PasswordDialog.svelte'
  import ProtectDialog from './ProtectDialog.svelte'
  import PageNumberFormat from './PageNumberFormat.svelte'
  import QuickActionIcon from './QuickActionIcon.svelte'
  import MarkdownTools from './MarkdownTools.svelte'
  import type { MarkdownInsertRequest } from '../renderer/markdown-tools'
  let {
    host,
    webHost,
    lang,
    onReady,
    aiAvailable = false,
    active = true,
    markdown = false,
    legacyWindowBridge = false,
    aiPanel,
  }: {
    host: DesktopApi
    webHost?: DocsWebHost
    lang: Lang
    onReady?: (controller: DocumentController) => void
    aiAvailable?: boolean
    active?: boolean
    markdown?: boolean
    legacyWindowBridge?: boolean
    aiPanel?: Snippet<[DocumentController]>
  } = $props()
  let root: HTMLDivElement
  const vm = createDocumentController({
    host: untrack(() => host),
    webHost: untrack(() => webHost),
    lang: () => lang,
    root: () => root ?? null,
    aiAvailable: () => aiAvailable,
    active: () => active,
    legacyWindowBridge: untrack(() => legacyWindowBridge),
  })
  const t: TFunc = (key, values) => translate(lang, key, values)
  let rootClick: MouseEvent | undefined
  let readModeFocusRequest: Element | null | undefined
  function setUiReadMode(value: boolean) {
    const focused = root.ownerDocument.activeElement
    const ownsInteraction = root.contains(focused) || (rootClick?.eventPhase ?? 0) > 0
    readModeFocusRequest = value && !vm.readMode && active && ownsInteraction ? focused : undefined
    vm.setReadMode(value)
  }
  function focusReadModeExit(node: HTMLButtonElement) {
    const previous = readModeFocusRequest
    readModeFocusRequest = undefined
    const document = node.ownerDocument
    if (
      active &&
      document.hasFocus() &&
      previous !== undefined &&
      (document.activeElement === previous || document.activeElement === document.body)
    )
      node.focus({ preventScroll: true })
  }
  // The controller getter also tracks transactions; tool listeners follow editor identity.
  const editorIdentity = $derived(vm.editor)
  const canEditMarkdown = $derived(
    markdown &&
      active &&
      !!vm.doc &&
      !vm.readMode &&
      !vm.isProtected &&
      vm.formatState.editable &&
      !vm.formatState.sub,
  )
  const ownedHfEditor = $derived(
    vm.hfEditing &&
      vm.formatState.sub &&
      vm.formatState.sub === vm.hfEditorRef.current?.editor &&
      !vm.formatState.sub.isDestroyed
      ? vm.formatState.sub
      : null,
  )
  let markdownTableRequest = $state.raw<MarkdownInsertRequest | null>(null)
  let markdownEquationRequest = $state.raw<MarkdownInsertRequest | null>(null)
  function currentMarkdownRequest(request: MarkdownInsertRequest) {
    return (
      !vm.disposed &&
      canEditMarkdown &&
      request.editor === vm.editor &&
      request.documentKey === vm.doc?.parsed &&
      request.isCurrent()
    )
  }
  function restoreMarkdownRequest(request: MarkdownInsertRequest) {
    return (
      currentMarkdownRequest(request) &&
      request.restoreSelection() &&
      currentMarkdownRequest(request)
    )
  }
  function markdownImage(request: MarkdownInsertRequest) {
    if (!restoreMarkdownRequest(request)) return
    void vm
      .pickDocumentImage(() => currentMarkdownRequest(request))
      .catch((error) => {
        if (currentMarkdownRequest(request))
          vm.setStatus(error instanceof Error ? error.message : String(error))
      })
  }
  $effect(() => {
    if (!vm.showTableModal) markdownTableRequest = null
    if (!vm.showEquationModal) markdownEquationRequest = null
  })
  untrack(() => onReady?.(vm))
</script>

{#snippet quickActions()}<button
    class="qa-btn"
    data-tip={t('appSaveShortcutTip')}
    aria-label={t('appSaveShortcutTip')}
    disabled={!vm.hasDoc || !vm.hasUnsavedChanges}
    onclick={() => void vm.save(false)}><QuickActionIcon size={16} kind="save" /></button
  ><button
    class="qa-btn"
    data-tip={t('appUndo')}
    aria-label={t('appUndo')}
    disabled={!vm.hasDoc || !vm.histState.canUndo}
    onclick={() => vm.editor?.chain().focus().undo().run()}
    ><QuickActionIcon size={16} kind="undo" /></button
  ><button
    class="qa-btn"
    data-tip={t('appRedo')}
    aria-label={t('appRedo')}
    disabled={!vm.hasDoc || !vm.histState.canRedo}
    onclick={() => vm.editor?.chain().focus().redo().run()}
    ><QuickActionIcon size={16} kind="redo" /></button
  ><label class={`autosave-toggle ${vm.autoSave ? 'on' : ''}`} data-tip={t('appAutoSaveTip')}
    ><span class="autosave-knob"></span><span class="autosave-text">{t('appAutoSave')}</span><input
      type="checkbox"
      checked={vm.autoSave}
      onchange={(e) => vm.setAutoSave(e.currentTarget.checked)}
    /></label
  ><span class="qa-sep" aria-hidden="true"></span>{/snippet}
<div
  bind:this={root}
  onclickcapture={(event) => (rootClick = event)}
  data-docs-root="svelte"
  class={`app ${vm.readMode ? 'read-mode' : ''}${vm.revisionDisplay !== 'all' ? ` rev-display-${vm.revisionDisplay}` : ''}${vm.revisionDisplay === 'all' && vm.viewMode === 'print' ? ' rev-balloon' : ''}`}
>
  <Pagination context={vm.paginationContext} />
  <ToastHost />{#if vm.docCss}<svelte:element this={"style"} data-doc-css=""
      >{vm.docCss}</svelte:element
    >{/if}{#if vm.liveLineFactor != null}<svelte:element this={"style"} data-doc-css=""
      >{`.doc-page { --doc-line-factor:${vm.liveLineFactor} }`}</svelte:element
    >{/if}{#if vm.doc && (vm.gridPitchPt ?? vm.mixedGridPitchPt) != null}<svelte:element
      this={"style"}
      >{`.doc-page { --doc-grid-pitch:${vm.gridPitchPt ?? vm.mixedGridPitchPt}pt }`}</svelte:element
    >{/if}{#if vm.doc && vm.charSpacePt != null}<svelte:element this={"style"}
      >{`.doc-page { --doc-char-space:${Math.round(vm.charSpacePt * 10000) / 10000}pt }`}</svelte:element
    >{/if}{#if vm.doc && vm.section}<svelte:element this={"style"}
      >{`.doc-page { --doc-margin-left:${vm.twipsToPx(vm.section.marginLeft)}px; --doc-margin-right:${vm.twipsToPx(vm.section.marginRight)}px; --doc-margin-top:${vm.twipsToPx((vm.canvasSection ?? vm.section).marginTop)}px }`}</svelte:element
    >{/if}{#if vm.doc}<svelte:element this={"style"} data-doc-css=""
      >{vm.docThemeCss(
        vm.themeFonts,
        vm.themeColors,
        !!vm.docBodyFont(vm.doc.parsed),
      )}</svelte:element
    >{/if}{#if vm.colFlow && vm.viewMode === 'print'}<svelte:element this={"style"}
      >{`.editor-scroll .doc-page { column-count: ${vm.colFlow.cols}; column-gap: ${vm.colFlow.gapPx}px; column-fill: balance; }
.editor-scroll .doc-page.measuring-columns { column-count: auto; width: ${vm.colFlow.colWidthPx + vm.twipsToPx(vm.canvasSection?.marginLeft ?? vm.section?.marginLeft ?? 0) + vm.twipsToPx(vm.canvasSection?.marginRight ?? vm.section?.marginRight ?? 0)}px; }`}</svelte:element
    >{/if}<Ribbon
    onActionsChange={(actions) => {
      vm.ribbonActionsRef.current = actions ?? {}
    }}
    {quickActions}
    {active}
    editor={editorIdentity}
    formatState={vm.formatState}
    hasDoc={!!vm.doc}
    documentKey={vm.doc?.parsed}
    onFind={() => {
      vm.setShowFind(true)
      vm.setFindFocusInput((n) => n + 1)
    }}
    onReplace={() => {
      vm.setShowFind(true)
      vm.setFindFocusReplace((n) => n + 1)
    }}
    blocks={vm.doc?.parsed.blocks ?? vm.EMPTY_BLOCKS}
    styles={vm.ribbonStyles}
    docDefaults={vm.doc?.parsed.docDefaults}
    documentListPresets={vm.documentLists}
    recentListPresets={vm.recentLists}
    showAi={vm.showAi}
    section={vm.sections[vm.activeSection]?.settings ?? vm.section}
    tableGridlines={vm.tableGridlines}
    activeSection={vm.sections.length > 1 ? vm.activeSection : null}
    mirrorMargins={vm.mirrorMargins}
    pageColor={vm.pageColor}
    watermark={vm.watermark}
    themeFonts={vm.themeFonts}
    themeColors={vm.themeColors}
    inkTool={vm.inkTool}
    inkPen={vm.inkPen}
    inkHighlighter={vm.inkHighlighter}
    inkCount={vm.inkAnnotations.length}
    sources={vm.sources}
    documentCommands={vm.documentCommands}
    zoteroAvailable={!(() => vm.webHost)()}
    zoteroNoteFields={vm.footnotes.some((note) => note.zoteroField) ||
      vm.endnotes.some((note) => note.zoteroField)}
    zoom={Math.round(vm.zoom)}
    darkPage={vm.darkPage}
    tabRequest={vm.ribbonTabRequest}
    header={vm.shownHeader}
    footer={vm.shownFooter}
    hfEditing={vm.hfEditingInfo}
    showMarks={vm.showMarks}
    showRuler={vm.showRuler}
    showNav={vm.showNav}
    showStylesPane={vm.showStylesPane}
    onShowStylesPane={vm.setShowStylesPane}
    commentCount={vm.comments.length}
    openCommentCount={vm.comments.filter((c) => !c.parentId && c.done !== true).length}
    resolvedCommentCount={vm.comments.filter((c) => !c.parentId && c.done === true).length}
    commentAtCaret={vm.commentThreadAtCaretImpl(vm.reviewCtxRef.current) !== null}
    canComment={!vm.editor.state.selection.empty || vm.wordRangeAtCaret(vm.editor) !== null}
    trackChanges={vm.trackChanges}
    spellcheck={vm.spellcheckActive}
    revisionDisplay={vm.revisionDisplay}
    revisionCount={vm.revisionCount}
    isProtected={vm.isProtected}
    commentsAllowed={vm.commentsAllowed}
    trackChangesForced={vm.trackChangesForced}
    protectActive={vm.isProtected ||
      vm.trackChangesForced ||
      (vm.doc?.encrypted ?? false) ||
      !!vm.writeProtection?.hash}
    filePath={vm.doc?.filePath ?? null}
    viewMode={vm.viewMode}
    readMode={vm.readMode}
    showGrid={vm.showGrid}
    splitView={vm.splitView}
    {...vm.ribbonActions}
    onReadMode={setUiReadMode}
    pickImage={() => host.pickImage()}
    windowCommands={{
      openNew: () =>
        host.openNewTab(vm.doc?.filePath ?? (vm.doc ? 'gladoffice:current-document' : null)),
      list: () => host.listDocsTabs(),
      focus: (id) => host.focusDocsTab(id),
    }}
    {aiAvailable}
    onZoteroCommand={vm.webHost ? undefined : (command) => host.zoteroCommand(command)}
    onError={(error) => vm.setStatus(error instanceof Error ? error.message : String(error))}
    {lang}
  />
  {#if markdown && vm.doc}<MarkdownTools
      editor={editorIdentity}
      {lang}
      documentKey={vm.doc.parsed}
      canEdit={canEditMarkdown}
      onInsertTable={(request) => {
        if (!restoreMarkdownRequest(request)) return
        markdownTableRequest = request
        vm.setShowTableModal(true)
      }}
      onInsertEquation={(request) => {
        if (!restoreMarkdownRequest(request)) return
        markdownEquationRequest = request
        vm.setShowEquationModal(true)
      }}
      onInsertImage={markdownImage}
    />{/if}
  <div class="app-main">
    {#if vm.doc && aiAvailable && aiPanel}<div class={`ai-dock${vm.showAi ? '' : ' collapsed'}`}>
        {#key vm.aiPanelKey}{@render aiPanel(vm)}{/key}
      </div>{/if}
    <div class="app-content">
      <div class={vm.workspaceClass}>
        {#if vm.doc && vm.showFind}<Find
            editor={editorIdentity}
            onClose={() => {
              vm.setShowFind(false)
              // else the next plain ⌘F remount would still see a truthy nonce
              // and land focus on the replace / go-to field
              vm.setFindFocusReplace(0)
              vm.setFindFocusGoTo(0)
            }}
            focusFindNonce={vm.findFocusInput}
            focusReplaceNonce={vm.findFocusReplace}
            focusGoToNonce={vm.findFocusGoTo}
            layout={() => vm.pageLayoutRef.current}
            {lang}
          />{/if}{#if vm.doc && vm.showNav}<NavigationPane
            editor={editorIdentity}
            doc={vm.editor.state.doc}
            zoom={vm.zoom / 100}
            pageInfo={vm.pageInfo}
            onClose={vm.closeNav}
            {lang}
          />{/if}{#if vm.doc && aiAvailable}{#key vm.aiPanelKey}<AiAskPopover
              editor={editorIdentity}
              {lang}
              queueFull={vm.editQueue.length >= EDIT_QUEUE_MAX}
              getItem={vm.getQueueItem}
              onSendNow={vm.askSendNow}
              onQueueAdd={vm.queueAdd}
              onQueueUpdate={vm.queueUpdate}
              onQueueRemove={vm.queueRemove}
            />{/key}{/if}{#if vm.doc}<PasteOptions editor={editorIdentity} {lang} />{/if}
        <div class="editor-area">
          <main
            class={`editor-scroll${vm.imageDragOver ? ' image-drop-target' : ''}${vm.doc ? '' : ' start-screen-host'}`}
            bind:this={vm.scrollContainerRef.current}
            onscroll={(e) => {
              vm.scrollPosRef.current = {
                left: e.currentTarget.scrollLeft,
                top: e.currentTarget.scrollTop,
              }
            }}
            ondragover={(e) => {
              if (!vm.editor?.isEditable || !vm.isImageFileDrag(e.dataTransfer)) return
              e.preventDefault()
              if (!vm.imageDragOver) vm.setImageDragOver(true)
            }}
            ondragleave={(e) => {
              const next = e.relatedTarget as Node | null
              if (!next || !e.currentTarget.contains(next)) vm.setImageDragOver(false)
            }}
            ondrop={(e) => {
              vm.setImageDragOver(false)
              const files = vm.imageFilesFromDataTransfer(e.dataTransfer)
              if (files.length === 0) return
              // a drop the editor's own handler did not take (read-only
              // islands, the page margin) still must not navigate the window
              const handledByEditor = e.defaultPrevented
              e.preventDefault()
              if (handledByEditor || !vm.editor) return
              if (vm.editor.view.dom.contains(e.target as Node)) {
                vm.insertImageFilesAtCoords(vm.editor, files, { left: e.clientX, top: e.clientY })
              }
            }}
          >
            <!-- Pointer handlers route document selection; keyboard editing belongs to the editor. -->
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div
              hidden={!vm.doc}
              class={vm.docZoomClass}
              onclick={vm.onDocClick}
              oncontextmenu={vm.onDocContextMenu}
              ondblclick={vm.onDocDoubleClick}
              style={previewStyle({ ...vm.docZoomStyle, zoom: String(vm.zoom / 100) })}
            >
              {#if vm.showRuler && vm.rulerSection}<Ruler
                  section={vm.rulerSection}
                  editor={editorIdentity}
                  onTabStopsChange={(stops, target) => {
                    const current = target ?? vm.editor
                    if (!current) return
                    vm.setParaAttrs(current, { tabStops: stops ? JSON.stringify(stops) : null })
                  }}
                  onIndentsChange={(attrs, target) => {
                    const current = target ?? vm.editor
                    if (current) vm.setParaAttrs(current, { ...attrs })
                  }}
                  onMarginsChange={({ left, right }) => {
                    const sec = vm.sections[vm.activeSection]?.settings ?? vm.section
                    vm.ribbonActions.onSection({
                      ...sec,
                      marginLeft: vm.rulerSwap ? right : left,
                      marginRight: vm.rulerSwap ? left : right,
                    })
                  }}
                  {lang}
                />{/if}
              <div
                class={`${vm.mixedPaper ? 'page-wrap paper-mixed' : 'page-wrap'}${vm.hfEditing ? ' hf-editing' : ''}`}
              >
                {#if vm.watermark && vm.watermarkDirty}<div
                    class="page-watermark"
                    aria-hidden="true"
                  >
                    {vm.watermark}
                  </div>{/if}{#if Boolean(vm.multiHf || vm.headerAreaView !== 'default' || vm.hfAreaEditRequest?.kind === 'header' || vm.hfHasVisibleContent(vm.shownHeader, vm.hfImagesOf('header')))}<HeaderFooter
                    kind="header"
                    ownerKey={vm.headerOwnerKey}
                    value={vm.shownHeader ?? { text: '' }}
                    images={vm.hfImagesOf('header')}
                    readOnly={vm.isProtected || vm.readMode}
                    onCommit={(next) => {
                      const target = vm.edgeHfTarget('header', vm.headerAreaView)
                      vm.commitHfAt(0, 'header', target.variant, next, target.owner)
                    }}
                    pageNo={vm.firstPageNoText}
                    pageTotal={vm.pageInfo.total}
                    sectionLabel={vm.hfSectionLabel('header', 0)}
                    editRequest={vm.hfAreaEditRequest?.kind === 'header'
                      ? vm.hfAreaEditRequest.nonce
                      : null}
                    onEditingChange={(editing, handle) => {
                      vm.hfEditorRef.current = editing ? handle : null
                      if (!editing) vm.setHfAreaEditRequest(null)
                      vm.setHfEditing(
                        editing
                          ? {
                              kind: 'header',
                              section: 0,
                              variant: vm.headerAreaView,
                              pageIdx: 0,
                              owner: vm.hfResolveAt(0, 'header', vm.headerAreaView).owner,
                            }
                          : null,
                      )
                    }}
                    style={vm.edgeHeaderStyle}
                    boxGeom={vm.canvasSection && vm.canvasBox
                      ? {
                          ...vm.hfStripGeom(vm.canvasSection),
                          stripLeft: vm.edgeHeaderStyle
                            ? vm.twipsToPx(vm.firstPageMargins!.left)
                            : (vm.paperW - vm.canvasBox.contentWidth) / 2,
                        }
                      : undefined}
                    {lang}
                  />{/if}<EditorSurface
                  {host}
                  editor={editorIdentity}
                  onReady={() => {}}
                /><PageNotes
                  canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
                  notes={vm.footnotes}
                  skipIds={vm.gapNoteIds}
                  numberOf={(n, i) => vm.noteNo('footnote', n.id, i)}
                  onEdit={(id) => vm.editNote('footnote', id)}
                  onDelete={(id) => vm.deleteNote('footnote', id)}
                  {lang}
                  kind="footnote"
                /><PageNotes
                  canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
                  notes={vm.endnotes}
                  top={vm.endnotesAreaTop}
                  numberOf={(n, i) => vm.noteNo('endnote', n.id, i)}
                  onEdit={(id) => vm.editNote('endnote', id)}
                  onDelete={(id) => vm.deleteNote('endnote', id)}
                  {lang}
                  kind="endnote"
                />{#if Boolean(vm.multiHf || vm.footerAreaView !== 'default' || vm.hfAreaEditRequest?.kind === 'footer' || vm.hfHasVisibleContent(vm.shownFooter, vm.hfImagesOf('footer')))}<HeaderFooter
                    kind="footer"
                    ownerKey={vm.footerOwnerKey}
                    value={vm.shownFooter ?? { text: '' }}
                    images={vm.hfImagesOf('footer')}
                    readOnly={vm.isProtected || vm.readMode}
                    onCommit={(next) => {
                      const target = vm.edgeHfTarget('footer', vm.footerAreaView)
                      vm.commitHfAt(vm.lastSectionIdx, 'footer', target.variant, next, target.owner)
                    }}
                    pageNo={vm.lastPageNoText}
                    pageTotal={vm.pageInfo.total}
                    linked={vm.hfLinkedAt(vm.lastSectionIdx, 'footer', vm.footerAreaView)}
                    sectionLabel={vm.hfSectionLabel('footer', vm.lastSectionIdx)}
                    editRequest={vm.hfAreaEditRequest?.kind === 'footer'
                      ? vm.hfAreaEditRequest.nonce
                      : null}
                    onEditingChange={(editing, handle) => {
                      vm.hfEditorRef.current = editing ? handle : null
                      if (!editing) vm.setHfAreaEditRequest(null)
                      vm.setHfEditing(
                        editing
                          ? {
                              kind: 'footer',
                              section: vm.lastSectionIdx,
                              variant: vm.footerAreaView,
                              pageIdx: vm.lastPageIdx,
                              owner: vm.hfResolveAt(vm.lastSectionIdx, 'footer', vm.footerAreaView)
                                .owner,
                            }
                          : null,
                      )
                    }}
                    style={vm.edgeFooterStyle}
                    boxGeom={vm.lastSection && vm.lastBox
                      ? {
                          ...vm.hfStripGeom(vm.lastSection),
                          stripLeft: vm.edgeFooterStyle
                            ? vm.twipsToPx(vm.lastPageMargins!.left)
                            : (vm.paperW - vm.lastBox.contentWidth) / 2,
                        }
                      : undefined}
                    {lang}
                  />{/if}{#if (vm.inkAnnotations.length > 0 || vm.inkTool !== 'select') && !vm.readMode}<InkOverlay
                    tool={vm.isProtected || !vm.formatState.editable ? 'select' : vm.inkTool}
                    color={vm.inkTool === 'highlighter' ? vm.inkHighlighter.color : vm.inkPen.color}
                    width={vm.inkTool === 'highlighter' ? vm.inkHighlighter.width : vm.inkPen.width}
                    zoom={vm.zoom}
                    annotations={vm.inkAnnotations}
                    onAdd={vm.addInk}
                    onRemove={vm.removeInks}
                  />{/if}
              </div>
            </div>
            {#if !vm.doc}<div class="start-screen start-booting">{t('appStartOpening')}</div>{/if}
          </main>
          {#if vm.doc && vm.splitView}<div class="split-pane">
              <div class="split-pane-bar">
                <span>{t('appSplitPaneLabel')}</span><button
                  class="split-pane-close"
                  data-tip={t('appRemoveSplit')}
                  aria-label={t('appRemoveSplit')}
                  onclick={() => vm.setSplitView(false)}
                  >×
                </button>
              </div>
              <div class="split-pane-scroll">
                <div
                  class={vm.docZoomClass}
                  style={previewStyle({ ...vm.docZoomStyle, zoom: String(vm.zoom / 100) })}
                >
                  <div class="page-wrap">
                    <div class="doc-page ProseMirror split-doc">{@html vm.splitHtml}</div>
                  </div>
                </div>
              </div>
            </div>{/if}
        </div>
        {#if vm.readMode}<button
            class="read-exit"
            use:focusReadModeExit
            onclick={() => vm.setReadMode(false)}>{t('appExitReadMode')}</button
          >{/if}{#if vm.doc && vm.showComments}<CommentsPanel
            anchorRoot={vm.editor && !vm.editor.isDestroyed ? vm.editor.view.dom : null}
            canEdit={!vm.readMode && (!vm.isProtected || vm.commentsAllowed)}
            comments={vm.comments}
            docNode={vm.editor.state.doc}
            composing={vm.commentComposing}
            onSubmitNew={vm.submitNewComment}
            onReply={vm.replyToComment}
            onEdit={vm.editComment}
            onResolve={vm.resolveComment}
            onCancelNew={vm.cancelNewComment}
            onDelete={vm.deleteComment}
            onClose={vm.closeCommentsPanel}
            focus={vm.commentFocus}
            {lang}
          />{/if}{#if vm.doc && vm.showStylesPane}<StylesPane
            editor={editorIdentity}
            styles={vm.ribbonStyles}
            docDefaults={vm.doc.parsed.docDefaults}
            fs={vm.formatState}
            canEdit={vm.formatState.editable}
            pending={vm.styleUpserts}
            onUpsert={vm.upsertStyleDef}
            onNotice={vm.setStatus}
            onClose={() => vm.setShowStylesPane(false)}
            {lang}
          />{/if}{#if vm.doc && vm.compareResult}<ComparePanel
            otherName={vm.compareResult.otherName}
            entries={vm.compareResult.entries}
            onClose={() => vm.setCompareResult(null)}
            {lang}
          />{/if}
      </div>
      <StatusBar
        hasDoc={!!vm.doc}
        pageInfo={vm.pageInfo}
        wordCount={vm.wordCount}
        status={vm.status}
        trackChanges={vm.trackChanges}
        trackDisabled={vm.isProtected || vm.trackChangesForced}
        zoom={vm.zoom}
        viewMode={vm.viewMode}
        readMode={vm.readMode}
        onGoTo={() => {
          vm.setShowFind(true)
          vm.setFindFocusGoTo((n) => n + 1)
        }}
        onStats={vm.openStats}
        onTrackChanges={vm.setTrackChanges}
        onViewMode={vm.setViewMode}
        onReadMode={setUiReadMode}
        onZoom={vm.setZoom}
        onZoomDialog={() => vm.setShowZoomDialog(true)}
        {lang}
      />
    </div>
  </div>
  {#if vm.showShortcuts}<Shortcuts
      onClose={() => vm.setShowShortcuts(false)}
      {lang}
    />{/if}{#if vm.showLinkModal}<InsertDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
      documentKey={vm.doc?.parsed}
      onClose={() => vm.setShowLinkModal(false)}
      {lang}
      kind="link"
    />{/if}{#if vm.fieldEdit}<FieldDialog
      instr={vm.fieldEdit.instr}
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      onClose={() => vm.setFieldEdit(null)}
      onSubmit={(instr) => {
        if (vm.fieldEdit) vm.setFieldInstr(vm.editor, vm.fieldEdit, instr, vm.fieldValue(instr))
      }}
      {lang}
    />{/if}{#if vm.showTableModal}<InsertDialog
      editor={editorIdentity}
      canEdit={!vm.readMode &&
        !vm.isProtected &&
        vm.formatState.editable &&
        (!markdownTableRequest || currentMarkdownRequest(markdownTableRequest))}
      documentKey={vm.doc?.parsed}
      onClose={() => vm.setShowTableModal(false)}
      onInserted={() => vm.setRibbonTabRequest({ tab: 'tableDesign', nonce: Date.now() })}
      {lang}
      kind="table"
    />{/if}{#if vm.showZoomDialog}<Zoom
      zoom={vm.zoom}
      fitValue={vm.fitZoomFor}
      onApply={(target: number | ZoomFitMode) =>
        typeof target === 'number' ? vm.setZoom(target) : vm.zoomFit(target)}
      onClose={() => vm.setShowZoomDialog(false)}
      {lang}
    />{/if}{#if vm.showEquationModal && vm.editor}<InsertEquation
      editor={editorIdentity}
      canEdit={!vm.readMode &&
        !vm.isProtected &&
        vm.formatState.editable &&
        (!markdownEquationRequest || currentMarkdownRequest(markdownEquationRequest))}
      documentKey={vm.doc?.parsed}
      onClose={() => vm.setShowEquationModal(false)}
      {lang}
    />{/if}{#if vm.eqEditTarget && vm.editor}<InsertEquation
      editor={editorIdentity}
      editTarget={vm.eqEditTarget}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
      documentKey={vm.doc?.parsed}
      onClose={() => vm.setEqEditTarget(null)}
      {lang}
    />{/if}{#if vm.doc && vm.ctxMenu}<ContextMenu
      {aiAvailable}
      documentKey={vm.doc?.parsed}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
      readOnly={vm.readMode || vm.isProtected}
      returnFocus={vm.editor.view.dom}
      editor={editorIdentity}
      menu={vm.ctxMenu}
      onClose={() => vm.setCtxMenu(null)}
      onFontDialog={() => vm.setShowFontDialog(true)}
      onParagraphDialog={() => vm.setShowParaDialog(true)}
      onLink={() => vm.setShowLinkModal(true)}
      onNewComment={vm.startNewComment}
      onViewImage={vm.setViewImage}
      onSaveImageAs={vm.saveImageAs}
      onAiPreset={vm.ribbonActions.onAiPreset}
      onRestartNumbering={vm.restartNumbering}
      onContinueNumbering={vm.continueNumbering}
      onSetNumberingValue={() => vm.setListDialog('value')}
      onAdjustListIndents={() => vm.setListDialog('indents')}
      onChangeListLevel={vm.changeListLevel}
      onUpdateFields={vm.updateFields}
      onEditField={vm.setFieldEdit}
      onOpenLink={(href) => vm.openLink(href, vm.ctxMenu?.link?.tocTitle)}
      onRespell={() => requestAnimationFrame(() => vm.setRespellNonce((n) => n + 1))}
      onTableDialog={vm.ribbonActions.onTableDialog}
      sectionContentWidthPx={vm.tableSectionWidthPx}
      {lang}
    />{/if}{#if vm.viewImage}<ImageViewer
      documentKey={vm.doc?.parsed}
      returnFocus={vm.editor.view.dom}
      src={vm.viewImage}
      lang={vm.lang}
      labels={{
        zoomIn: t('ribbonZoomIn'),
        zoomOut: t('ribbonZoomOut'),
        actualSize: t('appImgActualSize'),
        fitToWindow: t('appImgFitWindow'),
        save: t('appSaveImageAs'),
        close: t('appCloseEsc'),
      }}
      onClose={() => vm.setViewImage(null)}
      onSave={() => {
        if (vm.viewImage) void vm.saveImageAs(vm.viewImage)
      }}
    />{/if}{#if vm.doc && vm.showFontDialog}<FontDialog
      returnFocus={vm.editor.view.dom}
      editor={editorIdentity}
      canEdit={!vm.readMode &&
        !vm.isProtected &&
        vm.formatState.editable &&
        vm.formatDialogOwner === vm.doc?.parsed}
      onClose={() => vm.setShowFontDialog(false)}
      {lang}
    />{/if}{#if vm.doc && vm.showParaDialog}<ParagraphDialog
      returnFocus={vm.editor.view.dom}
      editor={editorIdentity}
      canEdit={!vm.readMode &&
        !vm.isProtected &&
        vm.formatState.editable &&
        vm.formatDialogOwner === vm.doc?.parsed}
      styles={vm.ribbonStyles}
      pageWidth={vm.section?.pageWidth}
      onClose={() => vm.setShowParaDialog(false)}
      {lang}
    />{/if}{#if vm.doc && vm.tableDialog === 'properties'}<TablePropertiesDialog
      initialTab={vm.tableDialogOptions.initialTab}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
      editor={editorIdentity}
      sectionContentWidthPx={vm.tableSectionWidthPx}
      onClose={() => vm.setTableDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.tableDialog === 'splitCells'}<TableCellsDialog
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
      editor={editorIdentity}
      onClose={() => vm.setTableDialog(null)}
      {lang}
      kind="splitCells"
    />{/if}{#if vm.doc && vm.tableDialog === 'insertCells'}<TableCellsDialog
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
      editor={editorIdentity}
      sectionContentWidthPx={vm.tableSectionWidthPx}
      onClose={() => vm.setTableDialog(null)}
      {lang}
      kind="insertCells"
    />{/if}{#if vm.doc && vm.tableDialog === 'deleteCells'}<TableCellsDialog
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
      editor={editorIdentity}
      onClose={() => vm.setTableDialog(null)}
      {lang}
      kind="deleteCells"
    />{/if}{#if vm.doc && vm.tableDialog === 'cellMargins'}<TableCellsDialog
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      documentKey={vm.doc?.parsed}
      returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
      editor={editorIdentity}
      sectionContentWidthPx={vm.tableSectionWidthPx}
      onClose={() => vm.setTableDialog(null)}
      {lang}
      kind="cellMargins"
    />{/if}{#if vm.doc && vm.listDialog === 'bullet'}<DefineBulletDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      ilvl={vm.listTarget?.ilvl ?? 0}
      onApply={(levels, picture) => {
        if (picture) {
          const id = vm.addPictureBullet(vm.numberingCtxRef.current, picture)
          const at = vm.listTarget?.ilvl ?? 0
          levels = levels.map((l, i) => (i === at ? { ...l, picBulletId: id } : l))
        }
        vm.applyDefinedList(levels, 'bullets')
      }}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.listDialog === 'number'}<DefineNumberFormatDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      ilvl={vm.listTarget?.ilvl ?? 0}
      onApply={(levels) => vm.applyDefinedList(levels, 'numbers')}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.listDialog === 'multi'}<DefineMultilevelDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      styles={[...vm.doc.parsed.styles.values()]}
      onApply={(levels) => vm.applyDefinedList(levels, 'multi')}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.listDialog === 'value' && vm.listTarget}<SetNumberingValueDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      numFmt={vm.listTarget.level?.numFmt ?? 'decimal'}
      lvlText={vm.listTarget.level?.lvlText ?? '%1.'}
      currentValue={vm.currentListValue(vm.editor, vm.listTarget.numId, vm.listTarget.ilvl)}
      canContinue={vm.hasPreviousList(vm.editor, vm.listTarget.numId)}
      onApply={(mode, value) => {
        vm.setNumberingValueImpl(vm.numberingCtxRef.current, { mode, value })
        vm.setListDialog(null)
        vm.editor?.commands.focus()
      }}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.listDialog === 'indents' && vm.listTarget}<AdjustListIndentsDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      level={vm.listTarget.level
        ? vm.customLevelFromNumberingLevel(vm.listTarget.level)
        : { numFmt: 'decimal', lvlText: '%1.', indentLeft: 720, hanging: 360 }}
      onApply={(patch) => {
        vm.editListLevelImpl(vm.numberingCtxRef.current, patch)
        vm.setListDialog(null)
        vm.editor?.commands.focus()
      }}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{#if vm.doc && vm.notePrompt}{#key `${vm.notePrompt.kind}:${vm.notePrompt.id ?? 'new'}`}<PromptModal
        documentKey={vm.doc.parsed}
        canSubmit={!vm.readMode &&
          !vm.isProtected &&
          vm.formatState.editable &&
          !vm.formatState.sub}
        returnFocus={vm.editor.view.dom}
        title={vm.notePrompt.id !== undefined
          ? vm.notePrompt.kind === 'footnote'
            ? t('appEditFootnote')
            : t('appEditEndnote')
          : vm.notePrompt.kind === 'footnote'
            ? t('appInsertFootnote')
            : t('appInsertEndnote')}
        placeholder={vm.notePrompt.kind === 'footnote'
          ? t('appFootnotePlaceholder')
          : t('appEndnotePlaceholder')}
        initial={vm.notePrompt.id !== undefined
          ? ((vm.notePrompt.kind === 'footnote' ? vm.footnotes : vm.endnotes).find(
              (n) => n.id === vm.notePrompt?.id,
            )?.text ?? '')
          : ''}
        multiline
        onSubmit={vm.submitNote}
        onClose={() => vm.setNotePrompt(null)}
        {lang}
      />{/key}{/if}{#if vm.doc && vm.showPagePreview && vm.section}<PagePreview
      source={vm.editor.view.dom}
      section={vm.section}
      canvasTop={vm.canvasTop}
      sections={vm.sections}
      mirrorMargins={vm.mirrorMargins}
      delSectBreaks={vm.delSectBreaks}
      hfParts={vm.doc.parsed.hfParts ?? {}}
      colFlow={vm.viewMode === 'print' ? vm.colFlow : null}
      colMode={vm.viewMode === 'print' ? vm.colMode : 'none'}
      hf={{
        header: vm.hfPhantom
          ? vm.hfWithPhantom(vm.header, vm.hfPhantom, vm.doc.parsed.headerImages)
          : vm.header,
        footer: vm.footer,
        ...vm.hfVariants,
        ...(vm.hfPhantom
          ? {
              headerFirst: vm.hfWithPhantom(
                vm.hfVariants.headerFirst,
                vm.hfPhantom,
                vm.doc.parsed.headerFirst?.images,
              ),
              headerEven: vm.hfWithPhantom(
                vm.hfVariants.headerEven,
                vm.hfPhantom,
                vm.doc.parsed.headerEven?.images,
              ),
            }
          : {}),
        titlePg: vm.titlePg,
        evenOddHf: vm.evenOddHf,
        images: {
          header: vm.doc.parsed.headerImages ?? undefined,
          footer: vm.doc.parsed.footerImages ?? undefined,
          headerFirst: vm.doc.parsed.headerFirst?.images,
          footerFirst: vm.doc.parsed.footerFirst?.images,
          headerEven: vm.doc.parsed.headerEven?.images,
          footerEven: vm.doc.parsed.footerEven?.images,
        },
      }}
      watermark={vm.watermark}
      watermarkDirty={vm.watermarkDirty}
      watermarkPicture={vm.pendingWatermarkImage}
      blockMetaOf={vm.blockMetaOf}
      pageFootnotesOf={vm.pageFootnotesOf}
      footnotesBeneathText={vm.doc.parsed.footnoteProps?.pos === 'beneathText'}
      endnoteItems={vm.endnoteItems}
      resolveHf={(secs, si, kind, variant) =>
        vm.hfLayoutResolved(
          kind,
          vm.resolveHf({ ...vm.hfState, sections: secs }, si, kind, variant),
          vm.hfPhantom,
        )}
      comments={vm.comments}
      anchorBlocks={vm.doc.parsed.blocks}
      revisionView={vm.revisionDisplay === 'all' && vm.viewMode === 'print'
        ? vm.editor?.view
        : null}
      clearPageGaps={() => {
        // column-layout decorations stay: the preview measures with the block widths
        // (line boxes must keep column wrapping); transforms are neutralized by its
        // measuring-columns state. Row-fill heights stay too: a split declared-height
        // row keeps its stretched height as real layout for the preview measure.
        if (vm.editor) vm.setPageGaps(vm.editor.view, [])
        const wrap = root?.querySelector('.editor-scroll .page-wrap')
        if (wrap) {
          vm.syncCutOverlays(wrap as HTMLElement, [], 1)
          vm.syncPageBorders(wrap as HTMLElement, null, 1)
          vm.syncLineNumbers(wrap as HTMLElement, wrap as HTMLElement, [], [], 1)
          vm.syncPageSheets(wrap as HTMLElement, 1, null)
          vm.clearMarginAnnotations(wrap as HTMLElement)
          vm.clearFloatShifts(wrap as HTMLElement)
        }
      }}
      onExportPdf={() => void vm.exportPdf()}
      onClose={() => vm.setShowPagePreview(false)}
      suppressEscape={vm.showPrintDialog}
      {lang}
    />{/if}{#if vm.doc && vm.showPrintDialog}<Print
      previewRoot={() => root?.querySelector<HTMLElement>('.pagination-preview') ?? null}
      print={(scale) => host.print(scale)}
      onClose={vm.closePrintDialog}
      setStatus={vm.setStatus}
      {lang}
    />{/if}{#if vm.stats}<WordCount
      stats={vm.stats}
      onClose={() => vm.setStats(null)}
      {lang}
    />{/if}{#if vm.showAutoCorrect}<AutoCorrect
      onClose={() => vm.setShowAutoCorrect(false)}
      {lang}
    />{/if}{#if vm.showPreferences}<Preferences
      onClose={() => vm.setShowPreferences(false)}
      {lang}
    />{/if}{#if vm.docPwdPrompt}<PasswordDialog
      title={t('appDocPwdTitle')}
      body={t('appDocPwdBody', { name: vm.docPwdPrompt.name })}
      label={t('appDocPwdLabel')}
      placeholder={t('appDocPwdPlaceholder')}
      value={vm.docPwdPrompt.value}
      error={vm.docPwdPrompt.errorKey ? t(vm.docPwdPrompt.errorKey) : ''}
      busy={vm.docPwdPrompt.busy}
      submitLabel={vm.docPwdPrompt.busy ? t('appStartOpening') : t('appOk')}
      cancelLabel={t('appCancel')}
      onChange={(value) => {
        vm.protectionActions.invalidate()
        if (vm.docPwdPrompt) vm.setDocPwdPrompt({ ...vm.docPwdPrompt, value, errorKey: '' })
      }}
      onSubmit={vm.protectionActions.submitOpenPassword}
      onCancel={vm.protectionActions.cancelOpenPassword}
      {lang}
    />{/if}{#if vm.showProtectDialog}<ProtectDialog
      canEdit={!!vm.doc && !vm.readMode}
      documentKey={vm.doc}
      encrypted={vm.doc?.encrypted ?? false}
      writeProtection={vm.writeProtection}
      protection={vm.protection}
      removePersonalInfo={vm.removePersonalInfo}
      onCancel={vm.protectionActions.cancelProtect}
      onApply={vm.protectionActions.apply}
      {lang}
    />{/if}{#if vm.modifyPwdPrompt && vm.doc}<PasswordDialog
      title={t('appModifyPwdTitle')}
      body={t('appModifyPwdBody', { name: vm.doc.fileName })}
      label={t('appDocPwdLabel')}
      placeholder={t('appModifyPwdPlaceholder')}
      value={vm.modifyPwdPrompt.value}
      error={vm.modifyPwdPrompt.errorKey ? t(vm.modifyPwdPrompt.errorKey) : ''}
      submitLabel={t('appOk')}
      cancelLabel={t('appOpenReadOnly')}
      onChange={(value) => {
        vm.protectionActions.invalidate()
        if (vm.modifyPwdPrompt)
          vm.setModifyPwdPrompt({ ...vm.modifyPwdPrompt, value, errorKey: '' })
      }}
      onSubmit={vm.protectionActions.submitModifyPassword}
      onCancel={vm.protectionActions.cancelModifyPassword}
      {lang}
    />{/if}{#if vm.pgNumModal}
    <PageNumberFormat
      {lang}
      initial={vm.pgNumModal}
      documentKey={vm.doc?.parsed}
      sectionIndex={vm.pgNumSectionIndex}
      sectionCount={vm.sections.length}
      canEdit={!vm.readMode &&
        !vm.isProtected &&
        vm.formatState.editable &&
        vm.pgNumFormatWritable &&
        (!vm.formatState.sub || !!ownedHfEditor)}
      returnFocus={ownedHfEditor?.view.dom ?? vm.editor.view.dom}
      onApply={(value) => {
        vm.setPgNumModal(value)
        vm.applyPgNumFormat()
      }}
      onClose={() => vm.setPgNumModal(null)}
    />
  {/if}
</div>
