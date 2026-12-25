// SPDX-License-Identifier: Apache-2.0
import type { DocumentState } from './document-state.svelte'

/** What the controller (createDocumentController) hands on of the document's state, each read live. */
export function documentStateAccess(st: DocumentState) {
  const {
    protectionActions,
    setDocLoading,
    setModifyPwdPrompt,
    setSpellcheck,
    setRibbonTabRequest,
    setStatus,
    setZoom,
    scrollContainerRef,
    setPgNumModal,
    setHfEditing,
    edgeHfTarget,
    hfEditorRef,
    setHfAreaEditRequest,
    setShowNav,
    setViewMode,
    setSplitView,
    setShowPagePreview,
    closePagePreview,
    setShowFind,
    setImageDragOver,
    setFindFocusInput,
    setFindFocusReplace,
    setFindFocusGoTo,
    pageLayoutRef,
  } = st
  return {
    get disposed() {
      return st.disposed
    },
    get lang() {
      return st.lang
    },
    get doc() {
      return st.doc
    },
    get protectionActions() {
      return protectionActions
    },
    get docLoading() {
      return st.docLoading
    },
    get setDocLoading() {
      return setDocLoading
    },
    get showProtectDialog() {
      return st.showProtectDialog
    },
    get modifyPwdPrompt() {
      return st.modifyPwdPrompt
    },
    get setModifyPwdPrompt() {
      return setModifyPwdPrompt
    },
    get setSpellcheck() {
      return setSpellcheck
    },
    get spellcheckActive() {
      return st.spellcheckActive
    },
    get aiPanelKey() {
      return st.aiPanelKey
    },
    get ribbonTabRequest() {
      return st.ribbonTabRequest
    },
    get setRibbonTabRequest() {
      return setRibbonTabRequest
    },
    get status() {
      return st.status
    },
    get setStatus() {
      return setStatus
    },
    get zoom() {
      return st.zoom
    },
    get setZoom() {
      return setZoom
    },
    get scrollContainerRef() {
      return scrollContainerRef
    },
    get themeDark() {
      return st.themeDark
    },
    get docThemeDark() {
      return st.docThemeDark
    },
    get darkPage() {
      return st.darkPage
    },
    get section() {
      return st.section
    },
    /** the opened file's, which the pages show; `sections` is the text's (docs-insert-ui.md, Place) */
    get savedSections() {
      return st.sections
    },
    get activeSection() {
      return st.activeSection
    },
    get pageColor() {
      return st.pageColor
    },
    get header() {
      return st.header
    },
    get footer() {
      return st.footer
    },
    get hfVariants() {
      return st.hfVariants
    },
    get titlePg() {
      return st.titlePg
    },
    get evenOddHf() {
      return st.evenOddHf
    },
    get mirrorMargins() {
      return st.mirrorMargins
    },
    get pageInfo() {
      return st.pageInfo
    },
    get pgNumModal() {
      return st.pgNumModal
    },
    get setPgNumModal() {
      return setPgNumModal
    },
    get sectionHfEdits() {
      return st.sectionHfEdits
    },
    get hfEditing() {
      return st.hfEditing
    },
    get setHfEditing() {
      return setHfEditing
    },
    get edgeHfTarget() {
      return edgeHfTarget
    },
    get hfEditorRef() {
      return hfEditorRef
    },
    get hfAreaEditRequest() {
      return st.hfAreaEditRequest
    },
    get setHfAreaEditRequest() {
      return setHfAreaEditRequest
    },
    get multiHf() {
      return st.multiHf
    },
    get headerAreaView() {
      return st.headerAreaView
    },
    get footerAreaView() {
      return st.footerAreaView
    },
    get showMarks() {
      return st.showMarks
    },
    get showRuler() {
      return st.showRuler
    },
    get showNav() {
      return st.showNav
    },
    get setShowNav() {
      return setShowNav
    },
    get closeNav() {
      return st.closeNav
    },
    get viewMode() {
      return st.viewMode
    },
    get setViewMode() {
      return setViewMode
    },
    get readMode() {
      return st.readMode
    },
    get setReadMode() {
      return st.setReadMode
    },
    get showGrid() {
      return st.showGrid
    },
    get splitView() {
      return st.splitView
    },
    get setSplitView() {
      return setSplitView
    },
    get showPagePreview() {
      return st.showPagePreview
    },
    get setShowPagePreview() {
      return setShowPagePreview
    },
    get splitHtml() {
      return st.splitHtml
    },
    get showFind() {
      return st.showFind
    },
    get setShowFind() {
      return setShowFind
    },
    get imageDragOver() {
      return st.imageDragOver
    },
    get setImageDragOver() {
      return setImageDragOver
    },
    get findFocusInput() {
      return st.findFocusInput
    },
    get setFindFocusInput() {
      return setFindFocusInput
    },
    get findFocusReplace() {
      return st.findFocusReplace
    },
    get setFindFocusReplace() {
      return setFindFocusReplace
    },
    get findFocusGoTo() {
      return st.findFocusGoTo
    },
    get setFindFocusGoTo() {
      return setFindFocusGoTo
    },
    get pageLayoutRef() {
      return pageLayoutRef
    },
    get exportBusy() {
      return st.exportBusy
    },
    get previewHidden() {
      return st.previewHidden
    },
    get closePagePreview() {
      return closePagePreview
    },
  }
}
export type DocumentStateAccess = ReturnType<typeof documentStateAccess>
