<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
  import AiAskPopover from './AiAskPopover.svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocsHost } from '../web/host'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { showToast } from '@gladoffice/docs-core/components/toast-bus'
  import {
    createDocumentController,
    type DocumentController,
    EMPTY_BLOCKS,
  } from '../renderer/document-controller.svelte'
  import { twipsToPx } from '../renderer/units'
  import { previewStyle } from '../renderer/preview-style'
  import { docBodyFont, docThemeCss } from '../renderer/doc-style-css'
  import { hfLayoutResolved, hfWithPhantom } from '../renderer/hf-phantom'
  import { resolveHf } from '../renderer/hf-sections'
  import {
    addPictureBullet,
    currentListValue,
    editListLevel,
    hasPreviousList,
    setNumberingValue,
  } from '../renderer/numbering-actions'
  import { setParaAttrs } from '../renderer/paragraph-actions'
  import { commentThreadAtCaret } from '../renderer/review-actions'
  import { wordRangeAtCaret } from '@gladoffice/docs-core/editor/comments'
  import { setFieldInstr } from '@gladoffice/docs-core/editor/field-codes'
  import { hfHasVisibleContent, hfStripGeom } from '@gladoffice/docs-core/editor/hf-dom'
  import {
    imageFilesFromDataTransfer,
    insertImageFilesAtCoords,
    isImageFileDrag,
  } from '@gladoffice/docs-core/editor/image-drop'
  import { syncLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'
  import { clearMarginAnnotations } from '@gladoffice/docs-core/editor/margin-annotations'
  import {
    clearFloatShifts,
    setPageGaps,
    syncCutOverlays,
    syncPageBorders,
    syncPageSheets,
  } from '@gladoffice/docs-core/editor/pagination-gaps'
  import { customLevelFromNumberingLevel } from '@gladoffice/docx-engine'
  import type { ZoomFitMode } from '../renderer/wheel-zoom'
  import EditorSurface from './EditorSurface.svelte'
  import Pagination from './Pagination.svelte'
  import ToastHost from './ToastHost.svelte'
  import Ribbon from './Ribbon.svelte'
  import Find from './Find.svelte'
  import PasteOptions from './PasteOptions.svelte'
  import Ruler from './Ruler.svelte'
  import HeaderFooter from './HeaderFooter.svelte'
  import PageNotes from './PageNotes.svelte'
  import InkOverlay from './InkOverlay.svelte'
  import StatusBar from './StatusBar.svelte'
  import ContextMenu from './ContextMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import type { MarkdownInsertRequest } from '../renderer/markdown-tools'
  import { docsDialogs } from './docs-dialogs'
  import { docsPanels } from './docs-panels'
  import type { LazyPart } from './lazy-part.svelte'
  let {
    host,
    lang,
    onReady,
    aiAvailable = false,
    active = true,
    markdown = false,
  }: {
    host: DocsHost
    lang: Lang
    onReady?: (controller: DocumentController) => void
    aiAvailable?: boolean
    active?: boolean
    markdown?: boolean
  } = $props()
  let root: HTMLDivElement
  const vm = createDocumentController({
    host: untrack(() => host),
    lang: () => lang,
    root: () => root ?? null,
    aiAvailable: () => aiAvailable,
    active: () => active,
  })
  const t: TFunc = (key, values) => translate(lang, key, values)
  /** a failure in the status bar, and as an error toast with Copy error details */
  function showStatusError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    vm.setStatus(message)
    showToast(message, 'error', error)
  }
  // Dialogs load when they first open (editors.md, Docs, First open).
  const Shortcuts = $derived(docsDialogs.shortcuts.component)
  const InsertDialog = $derived(docsDialogs.insert.component)
  const FieldDialog = $derived(docsDialogs.field.component)
  const Zoom = $derived(docsDialogs.zoom.component)
  const InsertEquation = $derived(docsDialogs.equation.component)
  const ImageViewer = $derived(docsDialogs.imageViewer.component)
  const FontDialog = $derived(docsDialogs.font.component)
  const ParagraphDialog = $derived(docsDialogs.paragraph.component)
  const TablePropertiesDialog = $derived(docsDialogs.tableProperties.component)
  const TableCellsDialog = $derived(docsDialogs.tableCells.component)
  const DefineBulletDialog = $derived(docsDialogs.defineBullet.component)
  const DefineNumberFormatDialog = $derived(docsDialogs.defineNumberFormat.component)
  const DefineMultilevelDialog = $derived(docsDialogs.defineMultilevel.component)
  const SetNumberingValueDialog = $derived(docsDialogs.setNumberingValue.component)
  const AdjustListIndentsDialog = $derived(docsDialogs.adjustListIndents.component)
  const PromptModal = $derived(docsDialogs.prompt.component)
  const PagePreview = $derived(docsDialogs.pagePreview.component)
  const Print = $derived(docsDialogs.print.component)
  const WordCount = $derived(docsDialogs.wordCount.component)
  const AutoCorrect = $derived(docsDialogs.autoCorrect.component)
  const Preferences = $derived(docsDialogs.preferences.component)
  const ProtectDialog = $derived(docsDialogs.protect.component)
  const PasswordDialog = $derived(docsDialogs.password.component)
  const PageNumberFormat = $derived(docsDialogs.pageNumberFormat.component)
  // Panels load when they first open; Find stays in the first open.
  const NavigationPane = $derived(docsPanels.navigation.component)
  const MarkdownTools = $derived(docsPanels.markdownTools.component)
  const CommentsPanel = $derived(docsPanels.comments.component)
  const StylesPane = $derived(docsPanels.styles.component)
  const ComparePanel = $derived(docsPanels.compare.component)
  const need = (part: LazyPart<unknown>) => part.need(showStatusError)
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
        if (currentMarkdownRequest(request)) showStatusError(error)
      })
  }
  $effect(() => {
    if (!vm.showTableModal) markdownTableRequest = null
    if (!vm.showEquationModal) markdownEquationRequest = null
  })
  untrack(() => onReady?.(vm))
</script>

{#snippet quickActions()}<QuickAccess
    {lang}
    screenTips
    canSave={vm.hasDoc && vm.hasUnsavedChanges}
    canUndo={vm.hasDoc && vm.histState.canUndo}
    canRedo={vm.hasDoc && vm.histState.canRedo}
    onSave={() => void vm.save(false)}
    onUndo={() => vm.editor?.chain().focus().undo().run()}
    onRedo={() => vm.editor?.chain().focus().redo().run()}
  />{/snippet}
<div
  bind:this={root}
  onclickcapture={(event) => (rootClick = event)}
  data-docs-root="svelte"
  class={`app ${vm.readMode ? 'read-mode' : ''}${vm.revisionDisplay !== 'all' ? ` rev-display-${vm.revisionDisplay}` : ''}${vm.revisionDisplay === 'all' && vm.viewMode === 'print' ? ' rev-balloon' : ''}`}
>
  <Pagination context={vm.paginationContext} />
  <ToastHost {lang} />{#if vm.docCss}<svelte:element this={"style"} data-doc-css=""
      >{vm.docCss}</svelte:element
    >{/if}{#if vm.liveLineFactor != null}<svelte:element this={"style"} data-doc-css=""
      >{`.doc-page { --doc-line-factor:${vm.liveLineFactor} }`}</svelte:element
    >{/if}{#if vm.doc && (vm.gridPitchPt ?? vm.mixedGridPitchPt) != null}<svelte:element
      this={"style"}
      >{`.doc-page { --doc-grid-pitch:${vm.gridPitchPt ?? vm.mixedGridPitchPt}pt }`}</svelte:element
    >{/if}{#if vm.doc && vm.charSpacePt != null}<svelte:element this={"style"}
      >{`.doc-page { --doc-char-space:${Math.round(vm.charSpacePt * 10000) / 10000}pt }`}</svelte:element
    >{/if}{#if vm.doc && vm.section}<svelte:element this={"style"}
      >{`.doc-page { --doc-margin-left:${twipsToPx(vm.section.marginLeft)}px; --doc-margin-right:${twipsToPx(vm.section.marginRight)}px; --doc-margin-top:${twipsToPx((vm.canvasSection ?? vm.section).marginTop)}px }`}</svelte:element
    >{/if}{#if vm.doc}<svelte:element this={"style"} data-doc-css=""
      >{docThemeCss(vm.themeFonts, vm.themeColors, !!docBodyFont(vm.doc.parsed))}</svelte:element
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
    blocks={vm.doc?.parsed.blocks ?? EMPTY_BLOCKS}
    styles={vm.ribbonStyles}
    onUpsertStyle={vm.upsertStyleDef}
    pendingStyles={vm.styleUpserts}
    docDefaults={vm.doc?.parsed.docDefaults}
    documentListPresets={vm.documentLists}
    recentListPresets={vm.recentLists}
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
    commentAtCaret={commentThreadAtCaret(vm.reviewCtxRef.current) !== null}
    canComment={!vm.editor.state.selection.empty || wordRangeAtCaret(vm.editor) !== null}
    trackChanges={vm.trackChanges}
    spellcheck={vm.spellcheckActive}
    revisionDisplay={vm.revisionDisplay}
    revisionCount={vm.revisionCount}
    isProtected={vm.isProtected}
    commentsAllowed={vm.commentsAllowed}
    trackChangesForced={vm.trackChangesForced}
    protectActive={vm.isProtected || vm.trackChangesForced || !!vm.writeProtection?.hash}
    filePath={vm.doc?.filePath ?? null}
    viewMode={vm.viewMode}
    readMode={vm.readMode}
    showGrid={vm.showGrid}
    splitView={vm.splitView}
    {...vm.ribbonActions}
    onReadMode={setUiReadMode}
    pickImage={() => host.pickImage()}
    windowCommands={{
      openNew: async () => (vm.doc ? host.openCopy() : host.requestNew()),
    }}
    {aiAvailable}
    onError={showStatusError}
    {lang}
  />
  {#if markdown && vm.doc}{#if need(docsPanels.markdownTools) && MarkdownTools}<MarkdownTools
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
      />{/if}{/if}
  <div class="app-main">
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
          />{/if}{#if vm.doc && vm.showNav}{#if need(docsPanels.navigation) && NavigationPane}<NavigationPane
              editor={editorIdentity}
              doc={vm.editor.state.doc}
              zoom={vm.zoom / 100}
              pageInfo={vm.pageInfo}
              onClose={vm.closeNav}
              {lang}
            />{/if}{/if}{#if vm.doc && aiAvailable}{#key vm.aiPanelKey}<AiAskPopover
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
              if (!vm.editor?.isEditable || !isImageFileDrag(e.dataTransfer)) return
              e.preventDefault()
              if (!vm.imageDragOver) vm.setImageDragOver(true)
            }}
            ondragleave={(e) => {
              const next = e.relatedTarget as Node | null
              if (!next || !e.currentTarget.contains(next)) vm.setImageDragOver(false)
            }}
            ondrop={(e) => {
              vm.setImageDragOver(false)
              const files = imageFilesFromDataTransfer(e.dataTransfer)
              if (files.length === 0) return
              // a drop the editor's own handler did not take (read-only
              // islands, the page margin) still must not navigate the window
              const handledByEditor = e.defaultPrevented
              e.preventDefault()
              if (handledByEditor || !vm.editor) return
              if (vm.editor.view.dom.contains(e.target as Node)) {
                insertImageFilesAtCoords(vm.editor, files, { left: e.clientX, top: e.clientY })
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
                    setParaAttrs(current, { tabStops: stops ? JSON.stringify(stops) : null })
                  }}
                  onIndentsChange={(attrs, target) => {
                    const current = target ?? vm.editor
                    if (current) setParaAttrs(current, { ...attrs })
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
                class={`${vm.mixedPaper ? 'page-wrap paper-mixed' : 'page-wrap'}${vm.hfEditing ? ' hf-editing' : ''}${vm.isProtected || vm.readMode ? ' hf-locked' : ''}`}
              >
                {#if vm.watermark && vm.watermarkDirty}<div
                    class="page-watermark"
                    aria-hidden="true"
                  >
                    {vm.watermark}
                  </div>{/if}{#if Boolean(vm.multiHf || vm.headerAreaView !== 'default' || vm.hfAreaEditRequest?.kind === 'header' || hfHasVisibleContent(vm.shownHeader, vm.hfImagesOf('header')))}<HeaderFooter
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
                    fieldText={vm.headerFieldText}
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
                          ...hfStripGeom(vm.canvasSection),
                          stripLeft: vm.edgeHeaderStyle
                            ? twipsToPx(vm.firstPageMargins!.left)
                            : (vm.paperW - vm.canvasBox.contentWidth) / 2,
                        }
                      : undefined}
                    {lang}
                  />{/if}<EditorSurface editor={editorIdentity} /><PageNotes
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
                />{#if Boolean(vm.multiHf || vm.footerAreaView !== 'default' || vm.hfAreaEditRequest?.kind === 'footer' || hfHasVisibleContent(vm.shownFooter, vm.hfImagesOf('footer')))}<HeaderFooter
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
                    fieldText={vm.footerFieldText}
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
                          ...hfStripGeom(vm.lastSection),
                          stripLeft: vm.edgeFooterStyle
                            ? twipsToPx(vm.lastPageMargins!.left)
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
                    <!-- links follow the main editor's click rule: never navigate this frame -->
                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                    <div class="doc-page ProseMirror split-doc" onclick={vm.onDocClick}>
                      {@html trustedHtml(vm.splitHtml)}
                    </div>
                  </div>
                </div>
              </div>
            </div>{/if}
        </div>
        {#if vm.readMode}<button
            class="read-exit"
            use:focusReadModeExit
            onclick={() => vm.setReadMode(false)}>{t('appExitReadMode')}</button
          >{/if}{#if vm.doc && vm.showComments}{#if need(docsPanels.comments) && CommentsPanel}<CommentsPanel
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
            />{/if}{/if}{#if vm.doc && vm.showStylesPane}{#if need(docsPanels.styles) && StylesPane}<StylesPane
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
            />{/if}{/if}{#if vm.doc && vm.compareResult}{#if need(docsPanels.compare) && ComparePanel}<ComparePanel
              otherName={vm.compareResult.otherName}
              entries={vm.compareResult.entries}
              onClose={() => vm.setCompareResult(null)}
              {lang}
            />{/if}{/if}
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
        onZoomFit={vm.zoomFit}
        {lang}
      />
    </div>
  </div>
  {#if vm.showShortcuts}{#if need(docsDialogs.shortcuts) && Shortcuts}<Shortcuts
        onClose={() => vm.setShowShortcuts(false)}
        {aiAvailable}
        {lang}
      />{/if}{/if}{#if vm.showLinkModal}{#if need(docsDialogs.insert) && InsertDialog}<InsertDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
        documentKey={vm.doc?.parsed}
        onClose={() => vm.setShowLinkModal(false)}
        {lang}
        kind="link"
      />{/if}{/if}{#if vm.fieldEdit}{#if need(docsDialogs.field) && FieldDialog}<FieldDialog
        instr={vm.fieldEdit.instr}
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        documentKey={vm.doc?.parsed}
        onClose={() => vm.setFieldEdit(null)}
        onSubmit={(instr) => {
          if (vm.fieldEdit) setFieldInstr(vm.editor, vm.fieldEdit, instr, vm.fieldValue(instr))
        }}
        {lang}
      />{/if}{/if}{#if vm.showTableModal}{#if need(docsDialogs.insert) && InsertDialog}<InsertDialog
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
      />{/if}{/if}{#if vm.showZoomDialog}{#if need(docsDialogs.zoom) && Zoom}<Zoom
        zoom={vm.zoom}
        fitValue={vm.fitZoomFor}
        onApply={(target: number | ZoomFitMode) =>
          typeof target === 'number' ? vm.setZoom(target) : vm.zoomFit(target)}
        onClose={() => vm.setShowZoomDialog(false)}
        {lang}
      />{/if}{/if}{#if vm.editor && (vm.eqEditTarget || vm.showEquationModal)}{@const editing =
      vm.eqEditTarget ??
      undefined}{#key editing}{#if need(docsDialogs.equation) && InsertEquation}<InsertEquation
          editor={editorIdentity}
          editTarget={editing}
          canEdit={!vm.readMode &&
            !vm.isProtected &&
            vm.formatState.editable &&
            (!!editing ||
              !markdownEquationRequest ||
              currentMarkdownRequest(markdownEquationRequest))}
          documentKey={vm.doc?.parsed}
          onClose={() => (editing ? vm.setEqEditTarget(null) : vm.setShowEquationModal(false))}
          {lang}
        />{/if}{/key}{/if}{#if vm.doc && vm.ctxMenu}<ContextMenu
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
      onRemoveBackground={() => vm.ribbonActionsRef.current.removeBackground?.()}
      onEditPicture={() => vm.ribbonActionsRef.current.editPicture?.()}
      onEditPictureInTab={vm.ribbonActionsRef.current.editPictureInTab}
      onEditSvgInTab={vm.ribbonActionsRef.current.editSvgInTab}
      onAiPreset={vm.ribbonActions.onAiPreset}
      onRestartNumbering={vm.restartNumbering}
      onContinueNumbering={vm.continueNumbering}
      onSetNumberingValue={() => vm.setListDialog('value')}
      onAdjustListIndents={() => vm.setListDialog('indents')}
      onChangeListLevel={vm.changeListLevel}
      onUpdateFields={vm.updateFields}
      onEditField={vm.setFieldEdit}
      onOpenLink={(href) => vm.openLink(href, vm.ctxMenu?.link?.tocTitle)}
      onTableDialog={vm.ribbonActions.onTableDialog}
      sectionContentWidthPx={vm.tableSectionWidthPx}
      {lang}
    />{/if}{#if vm.viewImage}{#if need(docsDialogs.imageViewer) && ImageViewer}<ImageViewer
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
      />{/if}{/if}{#if vm.doc && vm.showFontDialog}{#if need(docsDialogs.font) && FontDialog}<FontDialog
        returnFocus={vm.editor.view.dom}
        editor={editorIdentity}
        canEdit={!vm.readMode &&
          !vm.isProtected &&
          vm.formatState.editable &&
          vm.formatDialogOwner === vm.doc?.parsed}
        onClose={() => vm.setShowFontDialog(false)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.showParaDialog}{#if need(docsDialogs.paragraph) && ParagraphDialog}<ParagraphDialog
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
      />{/if}{/if}{#if vm.doc && vm.tableDialog === 'properties'}{#if need(docsDialogs.tableProperties) && TablePropertiesDialog}<TablePropertiesDialog
        initialTab={vm.tableDialogOptions.initialTab}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        documentKey={vm.doc?.parsed}
        returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
        editor={editorIdentity}
        sectionContentWidthPx={vm.tableSectionWidthPx}
        onClose={() => vm.setTableDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.tableDialog && vm.tableDialog !== 'properties'}{@const kind =
      vm.tableDialog}{#key kind}{#if need(docsDialogs.tableCells) && TableCellsDialog}<TableCellsDialog
          canEdit={!vm.readMode &&
            !vm.isProtected &&
            vm.formatState.editable &&
            !vm.formatState.sub}
          documentKey={vm.doc?.parsed}
          returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
          editor={editorIdentity}
          sectionContentWidthPx={vm.tableSectionWidthPx}
          onClose={() => vm.setTableDialog(null)}
          {lang}
          {kind}
        />{/if}{/key}{/if}{#if vm.doc && vm.listDialog === 'bullet'}{#if need(docsDialogs.defineBullet) && DefineBulletDialog}<DefineBulletDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        ilvl={vm.listTarget?.ilvl ?? 0}
        onApply={(levels, picture) => {
          if (picture) {
            const id = addPictureBullet(vm.numberingCtxRef.current, picture)
            const at = vm.listTarget?.ilvl ?? 0
            levels = levels.map((l, i) => (i === at ? { ...l, picBulletId: id } : l))
          }
          vm.applyDefinedList(levels, 'bullets')
        }}
        onClose={() => vm.setListDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.listDialog === 'number'}{#if need(docsDialogs.defineNumberFormat) && DefineNumberFormatDialog}<DefineNumberFormatDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        ilvl={vm.listTarget?.ilvl ?? 0}
        onApply={(levels) => vm.applyDefinedList(levels, 'numbers')}
        onClose={() => vm.setListDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.listDialog === 'multi'}{#if need(docsDialogs.defineMultilevel) && DefineMultilevelDialog}<DefineMultilevelDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        styles={[...vm.doc.parsed.styles.values()]}
        onApply={(levels) => vm.applyDefinedList(levels, 'multi')}
        onClose={() => vm.setListDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.listDialog === 'value' && vm.listTarget}{#if need(docsDialogs.setNumberingValue) && SetNumberingValueDialog}<SetNumberingValueDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        numFmt={vm.listTarget.level?.numFmt ?? 'decimal'}
        lvlText={vm.listTarget.level?.lvlText ?? '%1.'}
        currentValue={currentListValue(vm.editor, vm.listTarget.numId, vm.listTarget.ilvl)}
        canContinue={hasPreviousList(vm.editor, vm.listTarget.numId)}
        onApply={(mode, value) => {
          setNumberingValue(vm.numberingCtxRef.current, { mode, value })
          vm.setListDialog(null)
          vm.editor?.commands.focus()
        }}
        onClose={() => vm.setListDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.listDialog === 'indents' && vm.listTarget}{#if need(docsDialogs.adjustListIndents) && AdjustListIndentsDialog}<AdjustListIndentsDialog
        editor={editorIdentity}
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        level={vm.listTarget.level
          ? customLevelFromNumberingLevel(vm.listTarget.level)
          : { numFmt: 'decimal', lvlText: '%1.', indentLeft: 720, hanging: 360 }}
        onApply={(patch) => {
          editListLevel(vm.numberingCtxRef.current, patch)
          vm.setListDialog(null)
          vm.editor?.commands.focus()
        }}
        onClose={() => vm.setListDialog(null)}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.notePrompt}{#key `${vm.notePrompt.kind}:${vm.notePrompt.id ?? 'new'}`}{#if need(docsDialogs.prompt) && PromptModal}<PromptModal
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
        />{/if}{/key}{/if}{#if vm.doc && vm.showPagePreview && vm.section}{#if need(docsDialogs.pagePreview) && PagePreview}<PagePreview
        source={vm.editor.view.dom}
        onOpenLink={(href) => vm.openLink(href)}
        section={vm.section}
        canvasTop={vm.canvasTop}
        sections={vm.sections}
        mirrorMargins={vm.mirrorMargins}
        delSectBreaks={vm.delSectBreaks}
        hfParts={vm.doc.parsed.hfParts ?? {}}
        styles={vm.doc.parsed.styles}
        pageColor={vm.pageColor}
        colMode={vm.viewMode === 'print' ? vm.colMode : 'none'}
        hf={{
          header: vm.hfPhantom
            ? hfWithPhantom(vm.header, vm.hfPhantom, vm.doc.parsed.headerImages)
            : vm.header,
          footer: vm.footer,
          ...vm.hfVariants,
          ...(vm.hfPhantom
            ? {
                headerFirst: hfWithPhantom(
                  vm.hfVariants.headerFirst,
                  vm.hfPhantom,
                  vm.doc.parsed.headerFirst?.images,
                ),
                headerEven: hfWithPhantom(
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
          hfLayoutResolved(
            kind,
            resolveHf({ ...vm.hfState, sections: secs }, si, kind, variant),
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
          if (vm.editor) setPageGaps(vm.editor.view, [])
          const wrap = root?.querySelector('.editor-scroll .page-wrap')
          if (wrap) {
            syncCutOverlays(wrap as HTMLElement, [], 1)
            syncPageBorders(wrap as HTMLElement, null, 1)
            syncLineNumbers(wrap as HTMLElement, wrap as HTMLElement, [], [], 1)
            syncPageSheets(wrap as HTMLElement, 1, null)
            clearMarginAnnotations(wrap as HTMLElement)
            clearFloatShifts(wrap as HTMLElement)
          }
        }}
        onExportPdf={() => void vm.exportPdf()}
        exportBusy={vm.exportBusy}
        exportStatus={vm.status}
        hidden={vm.previewHidden}
        onClose={vm.closePagePreview}
        suppressEscape={vm.showPrintDialog}
        {lang}
      />{/if}{/if}{#if vm.doc && vm.showPrintDialog}{#if need(docsDialogs.print) && Print}<Print
        previewRoot={() => root?.querySelector<HTMLElement>('.pagination-preview') ?? null}
        print={async () => {
          window.print()
          return { ok: true }
        }}
        onClose={vm.closePrintDialog}
        setStatus={vm.setStatus}
        {lang}
      />{/if}{/if}{#if vm.stats}{#if need(docsDialogs.wordCount) && WordCount}<WordCount
        stats={vm.stats}
        onClose={() => vm.setStats(null)}
        {lang}
      />{/if}{/if}{#if vm.showAutoCorrect}{#if need(docsDialogs.autoCorrect) && AutoCorrect}<AutoCorrect
        onClose={() => vm.setShowAutoCorrect(false)}
        {lang}
      />{/if}{/if}{#if vm.showPreferences}{#if need(docsDialogs.preferences) && Preferences}<Preferences
        onClose={() => vm.setShowPreferences(false)}
        {lang}
      />{/if}{/if}{#if vm.showProtectDialog}{#if need(docsDialogs.protect) && ProtectDialog}<ProtectDialog
        canEdit={!!vm.doc && !vm.readMode}
        documentKey={vm.doc}
        writeProtection={vm.writeProtection}
        protection={vm.protection}
        removePersonalInfo={vm.removePersonalInfo}
        onCancel={vm.protectionActions.cancelProtect}
        onApply={vm.protectionActions.apply}
        {lang}
      />{/if}{/if}{#if vm.modifyPwdPrompt && vm.doc}{#if need(docsDialogs.password) && PasswordDialog}<PasswordDialog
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
      />{/if}{/if}{#if vm.pgNumModal}
    {#if need(docsDialogs.pageNumberFormat) && PageNumberFormat}<PageNumberFormat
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
      />{/if}
  {/if}
</div>
