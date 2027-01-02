<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { EDIT_QUEUE_MAX } from '@gladoffice/docs-core/ai/edit-queue'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocsHost } from '../web/host'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { showToast } from '@gladoffice/ui/toast-bus'
  import {
    createDocumentController,
    type DocumentController,
    EMPTY_BLOCKS,
  } from '../renderer/document-controller.svelte'
  import { accessibilityPanel } from '../renderer/accessibility-panel.svelte'
  import { infoAccess } from '../renderer/info-access'
  import { twipsToPx } from '../renderer/units'
  import { previewStyle } from '../renderer/preview-style'
  import { docBodyFont, docThemeCss } from '../renderer/doc-style-css'
  import { setParaAttrs } from '../renderer/paragraph-actions'
  import { commentThreadAtCaret } from '../renderer/review-actions'
  import { wordRangeAtCaret } from '@gladoffice/docs-core/editor/comments'
  import { hfHasVisibleContent, hfStripGeom } from '@gladoffice/docs-core/editor/hf-dom'
  import {
    imageFilesFromDataTransfer,
    insertImageFilesAtCoords,
    isImageFileDrag,
  } from '@gladoffice/docs-core/editor/image-drop'
  import EditorSurface from './EditorSurface.svelte'
  import Pagination from './Pagination.svelte'
  import Ribbon from './Ribbon.svelte'
  import Find from './Find.svelte'
  import HeaderFooter from './HeaderFooter.svelte'
  import PageNotes from './PageNotes.svelte'
  import StatusBar from './StatusBar.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import type { MarkdownInsertRequest } from '../renderer/markdown-tools'
  import type { MarkdownKeymap } from '../renderer/markdown-keymap'
  import DocsDialogs from './DocsDialogs.svelte'
  import { docsDialogs } from './docs-dialogs'
  import { docsPanels } from './docs-panels'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { lazyToastHost, type LazyPart } from '@gladoffice/ui/svelte/lazy-part'
  // the shared toast, loaded with the first toast (shell.md, One editor toast)
  const toastHost = lazyToastHost()
  let {
    host,
    lang,
    onReady,
    aiAvailable = false,
    active = true,
    markdown = false,
    markdownKeymap,
  }: {
    host: DocsHost
    lang: Lang
    onReady?: (controller: DocumentController) => void
    aiAvailable?: boolean
    active?: boolean
    markdown?: boolean
    markdownKeymap?: typeof MarkdownKeymap | undefined
  } = $props()
  let root: HTMLDivElement
  const vm = createDocumentController({
    host: untrack(() => host),
    lang: () => lang,
    root: () => root ?? null,
    aiAvailable: () => aiAvailable,
    active: () => active,
    markdownKeymap: untrack(() => markdownKeymap),
  })
  const t: TFunc = (key, values) => translate(lang, key, values)
  /** a failure in the status bar, and as an error toast with Copy error details */
  function showStatusError(error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    vm.setStatus(message)
    showToast(message, 'error', error)
  }
  // Panels load when they first open. Find stays in the first open: what is typed right after
  // Ctrl+F would go into the document while it loads.
  const Ruler = $derived(docsPanels.ruler.component)
  const NavigationPane = $derived(docsPanels.navigation.component)
  const MarkdownTools = $derived(docsPanels.markdownTools.component)
  const CommentsPanel = $derived(docsPanels.comments.component)
  const StylesPane = $derived(docsPanels.styles.component)
  const ComparePanel = $derived(docsPanels.compare.component)
  const AccessibilityPanel = $derived(docsPanels.accessibility.component)
  const AiAskPopover = $derived(docsPanels.ask.component)
  const InkOverlay = $derived(docsPanels.ink.component)
  const PasteOptions = $derived(docsDialogs.pasteOptions.component)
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
    search={() =>
      import('./command-search').then((m) =>
        m.source({
          root: () => root,
          lang: () => lang,
          documentCommands: () => vm.documentCommands,
        }),
      )}
  />{/snippet}
<div
  bind:this={root}
  onclickcapture={(event) => (rootClick = event)}
  data-docs-root="svelte"
  class={`app ${vm.readMode ? 'read-mode' : ''}${vm.revisionDisplay !== 'all' ? ` rev-display-${vm.revisionDisplay}` : ''}${vm.revisionDisplay === 'all' && vm.viewMode === 'print' ? ' rev-balloon' : ''}`}
>
  <Pagination context={vm.paginationContext} />
  {#if toastHost.component}<toastHost.component
      copyError={{
        label: t('appCopyErrorDetails'),
        can: canCopyEditorError,
        copy: copyEditorError,
      }}
    />{/if}{#if vm.docCss}<svelte:element this={"style"} data-doc-css="">{vm.docCss}</svelte:element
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
    revisionsElsewhere={vm.revisionsElsewhere}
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
            outsideBody={vm.agentStores.outsideBody}
            replaceElsewhere={vm.agentStores.replaceElsewhere}
            {lang}
          />{/if}{#if vm.doc && vm.showNav}{#if need(docsPanels.navigation) && NavigationPane}<NavigationPane
              editor={editorIdentity}
              doc={vm.editor.state.doc}
              zoom={vm.zoom / 100}
              pageInfo={vm.pageInfo}
              onClose={vm.closeNav}
              {lang}
            />{/if}{/if}{#if vm.doc && aiAvailable && need(docsPanels.ask) && AiAskPopover}{#key vm.aiPanelKey}<AiAskPopover
              editor={editorIdentity}
              {lang}
              queueFull={vm.editQueue.length >= EDIT_QUEUE_MAX}
              getItem={vm.getQueueItem}
              onSendNow={vm.askSendNow}
              onQueueAdd={vm.queueAdd}
              onQueueUpdate={vm.queueUpdate}
              onQueueRemove={vm.queueRemove}
            />{/key}{/if}{#if vm.doc && docsDialogs.pasteOptions.need( () => {} ) && PasteOptions}<PasteOptions
            editor={editorIdentity}
            {lang}
          />{/if}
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
              onmousedown={vm.onDocMouseDown}
              oncontextmenu={vm.onDocContextMenu}
              ondblclick={vm.onDocDoubleClick}
              style={previewStyle({ ...vm.docZoomStyle, zoom: String(vm.zoom / 100) })}
            >
              {#if vm.showRuler && vm.rulerSection && need(docsPanels.ruler) && Ruler}<Ruler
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
                    original={vm.revisionDisplay === 'original'}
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
                  />{/if}<EditorSurface
                  editor={editorIdentity}
                />{#each vm.footnotesArea ?? [null] as area}
                  <PageNotes
                    canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
                    notes={vm.notesInOrder('footnote')}
                    skipIds={vm.gapNoteIds}
                    {area}
                    numberOf={(n, i) => vm.noteNo('footnote', n.id, i)}
                    onEdit={(id) => vm.editNote('footnote', id)}
                    onDelete={(id) => vm.deleteNote('footnote', id)}
                    {lang}
                    kind="footnote"
                  />
                {/each}{#each Array.isArray(vm.endnotesAreaTop) ? vm.endnotesAreaTop : [vm.endnotesAreaTop] as placement}
                  <PageNotes
                    canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable}
                    notes={vm.notesInOrder('endnote')}
                    area={typeof placement === 'object' ? placement : null}
                    top={typeof placement === 'number' ? placement : null}
                    numberOf={(n, i) => vm.noteNo('endnote', n.id, i)}
                    onEdit={(id) => vm.editNote('endnote', id)}
                    onDelete={(id) => vm.deleteNote('endnote', id)}
                    {lang}
                    kind="endnote"
                  />{/each}{#if Boolean(vm.multiHf || vm.footerAreaView !== 'default' || vm.hfAreaEditRequest?.kind === 'footer' || hfHasVisibleContent(vm.shownFooter, vm.hfImagesOf('footer')))}<HeaderFooter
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
                    original={vm.revisionDisplay === 'original'}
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
                  />{/if}{#if (vm.inkAnnotations.length > 0 || vm.inkTool !== 'select') && !vm.readMode && need(docsPanels.ink) && InkOverlay}<InkOverlay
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
        {#if vm.readMode && !vm.lockedElsewhere}<button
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
            />{/if}{/if}{#if vm.doc && accessibilityPanel.open}{#if need(docsPanels.accessibility) && AccessibilityPanel}<AccessibilityPanel
              editor={editorIdentity}
              documentKey={vm.doc}
              info={() => infoAccess(vm.fileCtxRef.current)}
              chosenInfo={vm.docInfo}
              pageColor={vm.pageColor}
              canEdit={!vm.readMode && !vm.isProtected}
              onClose={() => (accessibilityPanel.open = false)}
              onError={showStatusError}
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
        onShortcuts={() => vm.setShowShortcuts(true)}
        {lang}
      />
    </div>
  </div>
  <DocsDialogs
    {vm}
    {lang}
    {aiAvailable}
    getRoot={() => root}
    {t}
    {need}
    {editorIdentity}
    {markdownTableRequest}
    {markdownEquationRequest}
    {currentMarkdownRequest}
  />
</div>
