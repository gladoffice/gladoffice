<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
  import type { TFunc } from '@gladoffice/docs-core/i18n/locale'
  import type { DocumentController } from '../renderer/document-controller.svelte'
  import { hfLayoutResolved, hfWithPhantom } from '../renderer/hf-phantom'
  import { resolveHf } from '../renderer/hf-sections'
  import { setFieldInstr } from '@gladoffice/docs-core/editor/field-codes'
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
  import type { MarkdownInsertRequest } from '../renderer/markdown-tools'
  import { docsDialogs } from './docs-dialogs'
  import { mailMergeDialog } from '../renderer/mail-merge-dialog.svelte'
  import { translateDialog } from '../renderer/translate-dialog.svelte'
  import { documentProperties } from '../renderer/document-properties.svelte'
  import { htmlExportDialog } from '../renderer/html-export-dialog.svelte'
  import type { LazyPart } from '@gladoffice/ui/svelte/lazy-part'
  /** the dialogs, the context menu and the image viewer of Docs.svelte, at the end of its root */
  let {
    vm,
    lang,
    aiAvailable,
    getRoot,
    t,
    need,
    editorIdentity,
    markdownTableRequest,
    markdownEquationRequest,
    currentMarkdownRequest,
  }: {
    vm: DocumentController
    lang: Lang
    aiAvailable: boolean
    getRoot: () => HTMLDivElement | undefined
    t: TFunc
    need: (part: LazyPart<unknown>) => unknown
    editorIdentity: DocumentController['editor']
    markdownTableRequest: MarkdownInsertRequest | null
    markdownEquationRequest: MarkdownInsertRequest | null
    currentMarkdownRequest: (request: MarkdownInsertRequest) => boolean
  } = $props()
  // Dialogs load when they first open (editors.md, Docs, First open).
  const ContextMenu = $derived(docsDialogs.contextMenu.component)
  // A right-click whose menu is still loading is dropped by the next pointer or key press, so
  // a late menu never pops up after the user moved on; a newer right-click replaces it. A
  // click in the shell (the AI dock's composer) reaches this frame only as its blur.
  $effect(() => {
    const pending = vm.ctxMenu
    if (!pending || ContextMenu) return
    const page = vm.editor.view.dom.ownerDocument
    const frame = page.defaultView
    const drop = () => {
      if (vm.ctxMenu?.seq === pending.seq) vm.setCtxMenu(null)
    }
    page.addEventListener('pointerdown', drop, true)
    page.addEventListener('keydown', drop, true)
    frame?.addEventListener('blur', drop)
    return () => {
      page.removeEventListener('pointerdown', drop, true)
      page.removeEventListener('keydown', drop, true)
      frame?.removeEventListener('blur', drop)
    }
  })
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
  // the list dialogs' numbering actions load with them (numbering-dialog-actions.ts)
  const listActions = $derived(docsDialogs.listActions.component)
  const PromptModal = $derived(docsDialogs.prompt.component)
  const PagePreview = $derived(docsDialogs.pagePreview.component)
  const Print = $derived(docsDialogs.print.component)
  const WordCount = $derived(docsDialogs.wordCount.component)
  const AutoCorrect = $derived(docsDialogs.autoCorrect.component)
  const Preferences = $derived(docsDialogs.preferences.component)
  const TranslateDialog = $derived(docsDialogs.translate.component)
  const MailMergeDialog = $derived(docsDialogs.mailMerge.component)
  const DocumentProperties = $derived(docsDialogs.documentProperties.component)
  const ExportHtmlDialog = $derived(docsDialogs.exportHtml.component)
  const ProtectDialog = $derived(docsDialogs.protect.component)
  const PasswordDialog = $derived(docsDialogs.password.component)
  const PageNumberFormat = $derived(docsDialogs.pageNumberFormat.component)
  const ownedHfEditor = $derived(
    vm.hfEditing &&
      vm.formatState.sub &&
      vm.formatState.sub === vm.hfEditorRef.current?.editor &&
      !vm.formatState.sub.isDestroyed
      ? vm.formatState.sub
      : null,
  )
</script>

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
      />{/if}{/key}{/if}{#if vm.doc && vm.ctxMenu && need(docsDialogs.contextMenu) && ContextMenu}<ContextMenu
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
      blocks={vm.doc.parsed.blocks}
      docDefaults={vm.doc.parsed.docDefaults}
      pageWidth={vm.section?.pageWidth}
      docGrid={vm.section?.docGrid}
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
        canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
        documentKey={vm.doc?.parsed}
        returnFocus={vm.tableDialogOptions.returnFocus ?? vm.editor.view.dom}
        editor={editorIdentity}
        sectionContentWidthPx={vm.tableSectionWidthPx}
        onClose={() => vm.setTableDialog(null)}
        {lang}
        {kind}
      />{/if}{/key}{/if}{#if vm.doc && vm.listDialog === 'bullet'}{#if need(docsDialogs.defineBullet) && DefineBulletDialog && need(docsDialogs.listActions) && listActions}<DefineBulletDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      ilvl={vm.listTarget?.ilvl ?? 0}
      onApply={(levels, picture) =>
        vm.numberingCtxRef.current.withStoreUndo(() => {
          if (picture) {
            const id = listActions.addPictureBullet(vm.numberingCtxRef.current, picture)
            const at = vm.listTarget?.ilvl ?? 0
            levels = levels.map((l, i) => (i === at ? { ...l, picBulletId: id } : l))
          }
          vm.applyDefinedList(levels, 'bullets')
        })}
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
    />{/if}{/if}{#if vm.doc && vm.listDialog === 'value' && vm.listTarget}{#if need(docsDialogs.setNumberingValue) && SetNumberingValueDialog && need(docsDialogs.listActions) && listActions}<SetNumberingValueDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      numFmt={vm.listTarget.level?.numFmt ?? 'decimal'}
      lvlText={vm.listTarget.level?.lvlText ?? '%1.'}
      currentValue={listActions.currentListValue(
        vm.editor,
        vm.listTarget.numId,
        vm.listTarget.ilvl,
      )}
      canContinue={listActions.hasPreviousList(vm.editor, vm.listTarget.numId)}
      onApply={(mode, value) => {
        listActions.setNumberingValue(vm.numberingCtxRef.current, { mode, value })
        vm.setListDialog(null)
        vm.editor?.commands.focus()
      }}
      onClose={() => vm.setListDialog(null)}
      {lang}
    />{/if}{/if}{#if vm.doc && vm.listDialog === 'indents' && vm.listTarget}{#if need(docsDialogs.adjustListIndents) && AdjustListIndentsDialog && need(docsDialogs.listActions) && listActions}<AdjustListIndentsDialog
      editor={editorIdentity}
      canEdit={!vm.readMode && !vm.isProtected && vm.formatState.editable && !vm.formatState.sub}
      level={vm.listTarget.level
        ? customLevelFromNumberingLevel(vm.listTarget.level)
        : { numFmt: 'decimal', lvlText: '%1.', indentLeft: 720, hanging: 360 }}
      onApply={(patch) => {
        listActions.editListLevel(vm.numberingCtxRef.current, patch)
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
      sectionEnds={vm.sectionEnds}
      hfParts={vm.doc.parsed.hfParts ?? {}}
      parsed={vm.doc.parsed}
      pageColor={vm.pageColor}
      pagePicture={vm.pagePicture}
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
      endnoteItems={vm.endnoteItems}
      resolveHf={(secs, si, kind, variant) =>
        hfLayoutResolved(
          kind,
          resolveHf({ ...vm.hfState, sections: secs }, si, kind, variant),
          vm.hfPhantom,
        )}
      comments={vm.revisionDisplay === 'none' ? undefined : vm.comments}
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
        const wrap = getRoot()?.querySelector('.editor-scroll .page-wrap')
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
      previewRoot={() => getRoot()?.querySelector<HTMLElement>('.pagination-preview') ?? null}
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
    />{/if}{/if}{#if htmlExportDialog.request}{#if need(docsDialogs.exportHtml) && ExportHtmlDialog}<ExportHtmlDialog
      onClose={() => (htmlExportDialog.request = null)}
      {lang}
    />{/if}{/if}{#if translateDialog.open}{#if need(docsDialogs.translate) && TranslateDialog}<TranslateDialog
      {vm}
      onClose={() => (translateDialog.open = false)}
      {lang}
    />{/if}{/if}{#if mailMergeDialog.open}{#if need(docsDialogs.mailMerge) && MailMergeDialog}<MailMergeDialog
      {vm}
      onClose={() => (mailMergeDialog.open = false)}
      {lang}
    />{/if}{/if}{#if documentProperties.open}{#if need(docsDialogs.documentProperties) && DocumentProperties}<DocumentProperties
      onClose={() => (documentProperties.open = false)}
      info={{
        opened: () => vm.doc?.parsed.internal.originalBytes,
        chosen: () => vm.fileCtxRef.current.docInfo ?? null,
        choose: (value: DocInfo) => vm.fileCtxRef.current.setDocInfo?.(value),
      }}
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
