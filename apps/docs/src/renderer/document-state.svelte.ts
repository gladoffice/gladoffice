// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type PendingNumbering,
  EMPTY_PENDING_NUMBERING,
  pendingNumberingDirty,
  type HfView,
  restingHfAreaVariant,
  type ViewMode,
} from './doc-state'
import type { ProtectionActionsContext } from './protection-actions'
import type { SectionInfo, HeaderFooter, ParsedDocFull } from '@gladoffice/docx-engine'
import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import { readLocalPref } from '@gladoffice/platform/local-pref'
import { SHOW_NAV_KEY } from './nav-pane-pref'
import type { PageLayout } from '@gladoffice/docs-core/editor/goto'
import type { FileActionContext } from './file-actions'
import { createDocumentCoreState, type DocumentCoreState } from './document-core-state.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

/** what the state reads from parts of the controller created after it, read on use */
export interface DocumentStateLate {
  readonly fileCtxRef: { readonly current: FileActionContext }
  readonly writeProtection: ProtectionActionsContext['writeProtection']
  readonly dirtyRef: ProtectionActionsContext['dirtyRef']
  readonly setWriteProtection: ProtectionActionsContext['setWriteProtection']
  readonly setWriteProtectionDirty: ProtectionActionsContext['setWriteProtectionDirty']
  readonly setModifyUnlocked: ProtectionActionsContext['setModifyUnlocked']
  readonly setProtection: ProtectionActionsContext['setProtection']
  readonly setProtectionDirty: ProtectionActionsContext['setProtectionDirty']
  readonly setRemovePersonalInfo: ProtectionActionsContext['setRemovePersonalInfo']
  readonly setRemovePersonalInfoDirty: ProtectionActionsContext['setRemovePersonalInfoDirty']
}

/**
 * The document controller's own state, part one: the open document, loading, page setup,
 * headers and footers (those in document-core-state.svelte.ts), page numbers and the view
 * switches (document-controller.svelte.ts).
 */
export function createDocumentState(options: DocumentControllerOptions, late: DocumentStateLate) {
  const core = createDocumentCoreState(options, late, {
    get readMode() {
      return readMode
    },
  })
  const { t, protectionActions, setStatus, setTitlePg, setTitlePgDirty } = core

  let pageInfo = $state.raw({ current: 1, total: 1 })
  const setPageInfo = (
    value: typeof pageInfo | ((previous: typeof pageInfo) => typeof pageInfo),
  ): void => {
    pageInfo =
      typeof value === 'function'
        ? (value as (previous: typeof pageInfo) => typeof pageInfo)(pageInfo)
        : value
  }

  let lastPageNo = $state.raw<{ text: string; num: number } | null>(null)
  const setLastPageNo = (
    value:
      | { text: string; num: number }
      | null
      | ((previous: { text: string; num: number } | null) => { text: string; num: number } | null),
  ): void => {
    lastPageNo =
      typeof value === 'function'
        ? (
            value as (
              previous: { text: string; num: number } | null,
            ) => { text: string; num: number } | null
          )(lastPageNo)
        : value
  }

  let pgNumModal = $state.raw<{ fmt: string; start: string } | null>(null)
  let pgNumTarget = $state.raw<{
    owner: ParsedDocFull
    section: SectionInfo
    index: number
  } | null>(null)
  const setPgNumModal = (
    value:
      | { fmt: string; start: string }
      | null
      | ((
          previous: { fmt: string; start: string } | null,
        ) => { fmt: string; start: string } | null),
  ): void => {
    pgNumModal =
      typeof value === 'function'
        ? (
            value as (
              previous: { fmt: string; start: string } | null,
            ) => { fmt: string; start: string } | null
          )(pgNumModal)
        : value
    if (!pgNumModal) pgNumTarget = null
  }

  let pgNumEdit = $state.raw<{ fmt?: string; start?: number } | null>(null)
  const setPgNumEdit = (
    value:
      | { fmt?: string; start?: number }
      | null
      | ((
          previous: { fmt?: string; start?: number } | null,
        ) => { fmt?: string; start?: number } | null),
  ): void => {
    pgNumEdit =
      typeof value === 'function'
        ? (
            value as (
              previous: { fmt?: string; start?: number } | null,
            ) => { fmt?: string; start?: number } | null
          )(pgNumEdit)
        : value
  }

  let pgNumDirtySections = $state.raw<number[]>([])
  const setPgNumDirtySections = (value: number[] | ((previous: number[]) => number[])): void => {
    pgNumDirtySections =
      typeof value === 'function'
        ? (value as (previous: number[]) => number[])(pgNumDirtySections)
        : value
  }

  let pendingNumbering = $state.raw<PendingNumbering>(EMPTY_PENDING_NUMBERING)
  const setPendingNumbering = (
    value: PendingNumbering | ((previous: PendingNumbering) => PendingNumbering),
  ): void => {
    pendingNumbering =
      typeof value === 'function'
        ? (value as (previous: PendingNumbering) => PendingNumbering)(pendingNumbering)
        : value
  }

  const numberingDirty = $derived(pendingNumberingDirty(pendingNumbering))

  let sectionHfEdits = $state.raw<Record<string, HeaderFooter>>({})
  const setSectionHfEdits = (
    value:
      | Record<string, HeaderFooter>
      | ((previous: Record<string, HeaderFooter>) => Record<string, HeaderFooter>),
  ): void => {
    sectionHfEdits =
      typeof value === 'function'
        ? (value as (previous: Record<string, HeaderFooter>) => Record<string, HeaderFooter>)(
            sectionHfEdits,
          )
        : value
  }

  let hfLinks = $state.raw<Record<string, true>>({})
  const setHfLinks = (
    value: Record<string, true> | ((previous: Record<string, true>) => Record<string, true>),
  ): void => {
    hfLinks =
      typeof value === 'function'
        ? (value as (previous: Record<string, true>) => Record<string, true>)(hfLinks)
        : value
  }

  let hfEditing = $state.raw<{
    kind: 'header' | 'footer'
    section: number
    variant: HfView
    /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
    pageIdx: number
    /** section whose part the strip showed when the editor opened */
    owner: number
  } | null>(null)
  const setHfEditing = (
    value:
      | {
          kind: 'header' | 'footer'
          section: number
          variant: HfView
          /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
          pageIdx: number
          /** section whose part the strip showed when the editor opened */
          owner: number
        }
      | null
      | ((
          previous: {
            kind: 'header' | 'footer'
            section: number
            variant: HfView
            /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
            pageIdx: number
            /** section whose part the strip showed when the editor opened */
            owner: number
          } | null,
        ) => {
          kind: 'header' | 'footer'
          section: number
          variant: HfView
          /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
          pageIdx: number
          /** section whose part the strip showed when the editor opened */
          owner: number
        } | null),
  ): void => {
    hfEditing =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                kind: 'header' | 'footer'
                section: number
                variant: HfView
                /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
                pageIdx: number
                /** section whose part the strip showed when the editor opened */
                owner: number
              } | null,
            ) => {
              kind: 'header' | 'footer'
              section: number
              variant: HfView
              /** absolute page index of the strip (formatted numbers repeat across restarted sections) */
              pageIdx: number
              /** section whose part the strip showed when the editor opened */
              owner: number
            } | null
          )(hfEditing)
        : value
  }

  const hfEditingRef = {
    get current() {
      return hfEditing
    },
  }

  const edgeHfTarget = (kind: 'header' | 'footer', view: HfView) => {
    const open = hfEditingRef.current
    return open?.kind === kind
      ? { variant: open.variant, owner: open.owner }
      : { variant: view, owner: undefined }
  }

  let docVersion = $state.raw(0)
  const setDocVersion = (
    value: typeof docVersion | ((previous: typeof docVersion) => typeof docVersion),
  ): void => {
    docVersion =
      typeof value === 'function'
        ? (value as (previous: typeof docVersion) => typeof docVersion)(docVersion)
        : value
  }

  const hfEditorRef: { current: HfEditorHandle | null } = { current: null }

  let hfAreaEditRequest = $state.raw<{
    kind: 'header' | 'footer'
    nonce: number
  } | null>(null)
  const setHfAreaEditRequest = (
    value:
      | {
          kind: 'header' | 'footer'
          nonce: number
        }
      | null
      | ((
          previous: {
            kind: 'header' | 'footer'
            nonce: number
          } | null,
        ) => {
          kind: 'header' | 'footer'
          nonce: number
        } | null),
  ): void => {
    hfAreaEditRequest =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                kind: 'header' | 'footer'
                nonce: number
              } | null,
            ) => {
              kind: 'header' | 'footer'
              nonce: number
            } | null
          )(hfAreaEditRequest)
        : value
  }

  const multiHf = $derived(core.sections.length > 1)

  const areaView = (kind: 'header' | 'footer'): HfView =>
    restingHfAreaVariant(kind, {
      // the header area is section 0's page 1; core.titlePg is the last section's flag
      titlePg:
        kind === 'header' && core.sections.length > 1 ? !!core.sections[0]?.titlePg : core.titlePg,
      evenOddHf: core.evenOddHf,
      pageCount: pageInfo.total,
      ...(lastPageNo ? { lastPageNo: lastPageNo.num } : {}),
    })

  const headerAreaView = $derived(areaView('header'))

  const footerAreaView = $derived(areaView('footer'))

  const toggleTitlePg = (on: boolean) => {
    hfEditorRef.current?.exit()
    setTitlePg(on)
    setTitlePgDirty(true)
    setStatus(on ? t('appTitlePgOn') : t('appTitlePgOff'))
  }

  let showMarks = $state.raw(false)
  const setShowMarks = (
    value: typeof showMarks | ((previous: typeof showMarks) => typeof showMarks),
  ): void => {
    showMarks =
      typeof value === 'function'
        ? (value as (previous: typeof showMarks) => typeof showMarks)(showMarks)
        : value
  }

  let showRuler = $state.raw(false)
  const setShowRuler = (
    value: typeof showRuler | ((previous: typeof showRuler) => typeof showRuler),
  ): void => {
    showRuler =
      typeof value === 'function'
        ? (value as (previous: typeof showRuler) => typeof showRuler)(showRuler)
        : value
  }

  let showNav = $state.raw(readLocalPref(SHOW_NAV_KEY) === '1')
  const setShowNav = (
    value: typeof showNav | ((previous: typeof showNav) => typeof showNav),
  ): void => {
    showNav =
      typeof value === 'function'
        ? (value as (previous: typeof showNav) => typeof showNav)(showNav)
        : value
  }

  const closeNav = $derived.by(() => {
    void []
    return () => setShowNav(false)
  })

  let viewMode = $state.raw<ViewMode>('print')
  const setViewMode = (value: ViewMode | ((previous: ViewMode) => ViewMode)): void => {
    viewMode =
      typeof value === 'function' ? (value as (previous: ViewMode) => ViewMode)(viewMode) : value
  }

  let readModeChosen = $state.raw(false)
  // the file is edited in another window (shell.md, Same file in several windows): apart from the
  // choice, which loading a document and Escape take back
  let lockedElsewhere = $state.raw(false)
  const readMode = $derived(readModeChosen || lockedElsewhere)

  const setReadMode = $derived.by(() => {
    void [protectionActions]
    return (value: boolean) => {
      if (value) protectionActions.invalidate()
      readModeChosen = value
    }
  })
  const setLockedElsewhere = (value: boolean): void => {
    if (value) {
      protectionActions.invalidate()
      // a header, text box, cell or equation being typed in is the last edit made here
      window.dispatchEvent(new CustomEvent('ai-docs-commit-tables', { detail: 'end' }))
    }
    lockedElsewhere = value
  }

  let showGrid = $state.raw(false)
  const setShowGrid = (
    value: typeof showGrid | ((previous: typeof showGrid) => typeof showGrid),
  ): void => {
    showGrid =
      typeof value === 'function'
        ? (value as (previous: typeof showGrid) => typeof showGrid)(showGrid)
        : value
  }

  let splitView = $state.raw(false)
  const setSplitView = (
    value: typeof splitView | ((previous: typeof splitView) => typeof splitView),
  ): void => {
    splitView =
      typeof value === 'function'
        ? (value as (previous: typeof splitView) => typeof splitView)(splitView)
        : value
  }

  let showPagePreview = $state.raw(false)
  const setShowPagePreview = (
    value: typeof showPagePreview | ((previous: typeof showPagePreview) => typeof showPagePreview),
  ): void => {
    showPagePreview =
      typeof value === 'function'
        ? (value as (previous: typeof showPagePreview) => typeof showPagePreview)(showPagePreview)
        : value
    // opened again (or closed for good) while hidden for an export: it shows as asked
    previewHidden = false
  }
  // the preview takes the page gaps off the canvas: each one closed asks for a new layout
  let previewsClosed = $state.raw(0)
  $effect(() => {
    if (showPagePreview) return () => (previewsClosed += 1)
  })
  // the print preview measures the canvas: whatever the view, it is in Print Layout meanwhile.
  // Derived, so that opening it from Print Layout changes neither and starts no new layout
  const shownView = $derived<ViewMode>(showPagePreview ? 'print' : viewMode)
  const reading = $derived(readMode && !showPagePreview)

  // a PDF or page-image export of the user's runs; closing the preview meanwhile only
  // hides it until the export ends (docs/spec/docs-pdf-export.md, Progress)
  let exportBusy = $state.raw(false)
  let previewHidden = $state.raw(false)
  const setExportBusy = (busy: boolean): void => {
    exportBusy = busy
    if (!busy && previewHidden) {
      previewHidden = false
      showPagePreview = false
    }
  }
  /** The preview's Close and Esc: an export it feeds keeps going, so the preview only hides. */
  const closePagePreview = (): void => {
    if (exportBusy) previewHidden = true
    else showPagePreview = false
  }

  let splitHtml = $state.raw('')
  const setSplitHtml = (
    value: typeof splitHtml | ((previous: typeof splitHtml) => typeof splitHtml),
  ): void => {
    splitHtml =
      typeof value === 'function'
        ? (value as (previous: typeof splitHtml) => typeof splitHtml)(splitHtml)
        : value
  }

  let showFind = $state.raw(false)
  const setShowFind = (
    value: typeof showFind | ((previous: typeof showFind) => typeof showFind),
  ): void => {
    showFind =
      typeof value === 'function'
        ? (value as (previous: typeof showFind) => typeof showFind)(showFind)
        : value
  }

  let imageDragOver = $state.raw(false)
  const setImageDragOver = (
    value: typeof imageDragOver | ((previous: typeof imageDragOver) => typeof imageDragOver),
  ): void => {
    imageDragOver =
      typeof value === 'function'
        ? (value as (previous: typeof imageDragOver) => typeof imageDragOver)(imageDragOver)
        : value
  }

  let findFocusInput = $state.raw(0)
  const setFindFocusInput = (
    value: typeof findFocusInput | ((previous: typeof findFocusInput) => typeof findFocusInput),
  ): void => {
    findFocusInput =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusInput) => typeof findFocusInput)(findFocusInput)
        : value
  }

  let findFocusReplace = $state.raw(0)
  const setFindFocusReplace = (
    value:
      typeof findFocusReplace | ((previous: typeof findFocusReplace) => typeof findFocusReplace),
  ): void => {
    findFocusReplace =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusReplace) => typeof findFocusReplace)(
            findFocusReplace,
          )
        : value
  }

  let findFocusGoTo = $state.raw(0)
  const setFindFocusGoTo = (
    value: typeof findFocusGoTo | ((previous: typeof findFocusGoTo) => typeof findFocusGoTo),
  ): void => {
    findFocusGoTo =
      typeof value === 'function'
        ? (value as (previous: typeof findFocusGoTo) => typeof findFocusGoTo)(findFocusGoTo)
        : value
  }

  const pageLayoutRef: { current: PageLayout | null } = { current: null }

  const own = {
    get pageInfo() {
      return pageInfo
    },
    setPageInfo,
    get lastPageNo() {
      return lastPageNo
    },
    setLastPageNo,
    get pgNumModal() {
      return pgNumModal
    },
    get pgNumTarget() {
      return pgNumTarget
    },
    set pgNumTarget(value) {
      pgNumTarget = value
    },
    setPgNumModal,
    get pgNumEdit() {
      return pgNumEdit
    },
    setPgNumEdit,
    get pgNumDirtySections() {
      return pgNumDirtySections
    },
    setPgNumDirtySections,
    get pendingNumbering() {
      return pendingNumbering
    },
    setPendingNumbering,
    get numberingDirty() {
      return numberingDirty
    },
    get sectionHfEdits() {
      return sectionHfEdits
    },
    setSectionHfEdits,
    get hfLinks() {
      return hfLinks
    },
    setHfLinks,
    get hfEditing() {
      return hfEditing
    },
    setHfEditing,
    edgeHfTarget,
    get docVersion() {
      return docVersion
    },
    setDocVersion,
    hfEditorRef,
    get hfAreaEditRequest() {
      return hfAreaEditRequest
    },
    setHfAreaEditRequest,
    get multiHf() {
      return multiHf
    },
    get headerAreaView() {
      return headerAreaView
    },
    get footerAreaView() {
      return footerAreaView
    },
    toggleTitlePg,
    get showMarks() {
      return showMarks
    },
    setShowMarks,
    get showRuler() {
      return showRuler
    },
    setShowRuler,
    get showNav() {
      return showNav
    },
    setShowNav,
    get closeNav() {
      return closeNav
    },
    get viewMode() {
      return shownView
    },
    setViewMode,
    get readMode() {
      return reading
    },
    get setReadMode() {
      return setReadMode
    },
    get lockedElsewhere() {
      return lockedElsewhere
    },
    setLockedElsewhere,
    get showGrid() {
      return showGrid
    },
    setShowGrid,
    get splitView() {
      return splitView
    },
    setSplitView,
    get showPagePreview() {
      return showPagePreview
    },
    setShowPagePreview,
    get previewsClosed() {
      return previewsClosed
    },
    get exportBusy() {
      return exportBusy
    },
    get previewHidden() {
      return previewHidden
    },
    setExportBusy,
    closePagePreview,
    get splitHtml() {
      return splitHtml
    },
    setSplitHtml,
    get showFind() {
      return showFind
    },
    setShowFind,
    get imageDragOver() {
      return imageDragOver
    },
    setImageDragOver,
    get findFocusInput() {
      return findFocusInput
    },
    setFindFocusInput,
    get findFocusReplace() {
      return findFocusReplace
    },
    setFindFocusReplace,
    get findFocusGoTo() {
      return findFocusGoTo
    },
    setFindFocusGoTo,
    pageLayoutRef,
  }
  // the core part keeps its live getters: copy its property descriptors, not its values
  return Object.defineProperties(own, Object.getOwnPropertyDescriptors(core)) as typeof own &
    DocumentCoreState
}

export type DocumentState = ReturnType<typeof createDocumentState>
