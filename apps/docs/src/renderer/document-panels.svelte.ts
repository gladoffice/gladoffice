// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HeaderFooter, ParsedDocFull } from '@gladoffice/docx-engine'
import { untrack } from 'svelte'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import type { DocsEditQueueItem } from '@gladoffice/docs-core/ai/edit-queue'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import { docHasCjk, docLineFactor } from './doc-style-css'
import { DOC_CSS_COMMITTED_EVENT } from '@gladoffice/docs-core/editor/cjk-punct-shrink'
import type { DocStats } from './view-controls'
import type { FieldRange } from '@gladoffice/docs-core/editor/field-codes'
import type { ContextMenuState } from './context-menu-props'
import type { TablePropertiesTab, TableDialogKind } from './table-dialog-values'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import { Editor } from '@tiptap/core'
import { type Node as ProseMirrorNode, DOMParser as PmDOMParser } from '@tiptap/pm/model'
import { showToast } from '@gladoffice/ui/toast-bus'
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { cleanPastedHtml } from './paste-html-cleanup'
import type { DocumentState } from './document-state.svelte'
import { createDocumentPanes, type DocumentPanes } from './document-panes.svelte'
import type { resolveHf } from './hf-sections'

const TABLE_GRIDLINES_KEY = 'gladoffice.docs.tableGridlines'

/** what this state reads from parts of the controller created after it, read on use */
interface DocumentPanelsLate {
  readonly editor: Editor
  readonly shownHeader: ReturnType<typeof resolveHf>['value']
  readonly shownFooter: ReturnType<typeof resolveHf>['value']
  readonly lastPageIdx: number
}

/**
 * The document controller's own state, part two: panels and dialogs, comments, notes,
 * watermark, ink, theme, protection (those in document-panes.svelte.ts), the edit queue and
 * the editor's bookkeeping (document-controller.svelte.ts).
 */
export function createDocumentPanels(st: DocumentState, late: DocumentPanelsLate) {
  const { host, t } = st
  const panes = createDocumentPanes(st)

  let compareResult = $state.raw<{
    otherName: string
    entries: CompareEntry[]
  } | null>(null)
  const setCompareResult = (
    value:
      | {
          otherName: string
          entries: CompareEntry[]
        }
      | null
      | ((
          previous: {
            otherName: string
            entries: CompareEntry[]
          } | null,
        ) => {
          otherName: string
          entries: CompareEntry[]
        } | null),
  ): void => {
    compareResult =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                otherName: string
                entries: CompareEntry[]
              } | null,
            ) => {
              otherName: string
              entries: CompareEntry[]
            } | null
          )(compareResult)
        : value
  }

  let editQueue = $state.raw<DocsEditQueueItem[]>([])
  const setEditQueue = (
    value: DocsEditQueueItem[] | ((previous: DocsEditQueueItem[]) => DocsEditQueueItem[]),
  ): void => {
    editQueue =
      typeof value === 'function'
        ? (value as (previous: DocsEditQueueItem[]) => DocsEditQueueItem[])(editQueue)
        : value
  }

  const editQueueRef = {
    get current() {
      return editQueue
    },
  }

  const queueSeqRef = { current: 0 }

  $effect(() => {
    void [st.aiPanelKey]
    return untrack(() => {
      setEditQueue([])
    })
  })

  let docCss = $state.raw('')
  const setDocCss = (value: typeof docCss | ((previous: typeof docCss) => typeof docCss)): void => {
    docCss =
      typeof value === 'function'
        ? (value as (previous: typeof docCss) => typeof docCss)(docCss)
        : value
  }

  let liveDocCjk = $state.raw<boolean | null>(null)
  const setLiveDocCjk = (
    value: boolean | null | ((previous: boolean | null) => boolean | null),
  ): void => {
    liveDocCjk =
      typeof value === 'function'
        ? (value as (previous: boolean | null) => boolean | null)(liveDocCjk)
        : value
  }

  // layout-time field results (STYLEREF) of the edge header (page 1) and footer
  // (last page); only a changed result re-renders those areas (docs-layout-fields.md)
  let edgeFieldTexts = $state.raw<{
    header: Map<string, string>
    footer: Map<string, string>
    sig: string
  }>({ header: new Map(), footer: new Map(), sig: '' })
  const setLayoutFields = (
    value: LayoutFields | ((previous: LayoutFields) => LayoutFields),
  ): void => {
    const fields = typeof value === 'function' ? value(lastLayoutFields) : value
    lastLayoutFields = fields
    const collect = (v: HeaderFooter | null | undefined, pageIdx: number) => {
      const out = new Map<string, string>()
      for (const p of v?.paras ?? []) {
        for (const r of [...p.runs, ...(p.cells ?? []).flatMap((c) => c.paras.flat())]) {
          if (r.instrField === undefined) continue
          const shown = fields.hfField(r.instrField, pageIdx)
          if (shown !== null) out.set(r.instrField, shown)
        }
      }
      return out
    }
    const header = collect(
      untrack(() => late.shownHeader),
      0,
    )
    const footer = collect(
      untrack(() => late.shownFooter),
      untrack(() => late.lastPageIdx),
    )
    const sig = JSON.stringify([[...header], [...footer]])
    if (sig !== untrack(() => edgeFieldTexts.sig)) edgeFieldTexts = { header, footer, sig }
  }
  let lastLayoutFields: LayoutFields = { hfField: () => null, bodyField: () => null }

  let hfMeasureEpoch = $state.raw(0)
  const setHfMeasureEpoch = (
    value: typeof hfMeasureEpoch | ((previous: typeof hfMeasureEpoch) => typeof hfMeasureEpoch),
  ): void => {
    hfMeasureEpoch =
      typeof value === 'function'
        ? (value as (previous: typeof hfMeasureEpoch) => typeof hfMeasureEpoch)(hfMeasureEpoch)
        : value
  }

  const parsedDocCjk = $derived.by(() => {
    void [st.doc]
    return (() => (st.doc ? docHasCjk(st.doc.parsed) : false))()
  })

  const liveLineFactor = $derived(
    st.doc && liveDocCjk != null && liveDocCjk !== parsedDocCjk
      ? docLineFactor(st.doc.parsed, liveDocCjk)
      : null,
  )

  $effect(() => {
    void [docCss, liveLineFactor, panes.themeFonts, panes.themeColors]
    return untrack(() => {
      setHfMeasureEpoch((e) => e + 1)
      // measurement views that read computed alignment/spacing re-run once the
      // stylesheet is in the DOM (setContent measured against the previous one)
      document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    })
  })

  let stats = $state.raw<DocStats | null>(null)
  const setStats = (
    value: DocStats | null | ((previous: DocStats | null) => DocStats | null),
  ): void => {
    stats =
      typeof value === 'function'
        ? (value as (previous: DocStats | null) => DocStats | null)(stats)
        : value
  }

  let showLinkModal = $state.raw(false)
  const setShowLinkModal = (
    value: typeof showLinkModal | ((previous: typeof showLinkModal) => typeof showLinkModal),
  ): void => {
    showLinkModal =
      typeof value === 'function'
        ? (value as (previous: typeof showLinkModal) => typeof showLinkModal)(showLinkModal)
        : value
  }

  let fieldEdit = $state.raw<FieldRange | null>(null)
  const setFieldEdit = (
    value: FieldRange | null | ((previous: FieldRange | null) => FieldRange | null),
  ): void => {
    fieldEdit =
      typeof value === 'function'
        ? (value as (previous: FieldRange | null) => FieldRange | null)(fieldEdit)
        : value
  }

  let showTableModal = $state.raw(false)
  const setShowTableModal = (
    value: typeof showTableModal | ((previous: typeof showTableModal) => typeof showTableModal),
  ): void => {
    showTableModal =
      typeof value === 'function'
        ? (value as (previous: typeof showTableModal) => typeof showTableModal)(showTableModal)
        : value
  }

  let showZoomDialog = $state.raw(false)
  const setShowZoomDialog = (
    value: typeof showZoomDialog | ((previous: typeof showZoomDialog) => typeof showZoomDialog),
  ): void => {
    showZoomDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showZoomDialog) => typeof showZoomDialog)(showZoomDialog)
        : value
  }

  let showEquationModal = $state.raw(false)
  const setShowEquationModal = (
    value:
      typeof showEquationModal | ((previous: typeof showEquationModal) => typeof showEquationModal),
  ): void => {
    showEquationModal =
      typeof value === 'function'
        ? (value as (previous: typeof showEquationModal) => typeof showEquationModal)(
            showEquationModal,
          )
        : value
  }

  let eqEditTarget = $state.raw<{
    pos: number
    latex: string
    kind: 'inline' | 'block'
  } | null>(null)
  const setEqEditTarget = (
    value:
      | {
          pos: number
          latex: string
          kind: 'inline' | 'block'
        }
      | null
      | ((
          previous: {
            pos: number
            latex: string
            kind: 'inline' | 'block'
          } | null,
        ) => {
          pos: number
          latex: string
          kind: 'inline' | 'block'
        } | null),
  ): void => {
    eqEditTarget =
      typeof value === 'function'
        ? (
            value as (
              previous: {
                pos: number
                latex: string
                kind: 'inline' | 'block'
              } | null,
            ) => {
              pos: number
              latex: string
              kind: 'inline' | 'block'
            } | null
          )(eqEditTarget)
        : value
  }

  let ctxMenu = $state.raw<ContextMenuState | null>(null)
  const setCtxMenu = (
    value:
      ContextMenuState | null | ((previous: ContextMenuState | null) => ContextMenuState | null),
  ): void => {
    ctxMenu =
      typeof value === 'function'
        ? (value as (previous: ContextMenuState | null) => ContextMenuState | null)(ctxMenu)
        : value
  }

  /** Counts menu openings: each one is its own menu session, even at the same spot. */
  let ctxSeq = 0

  let viewImage = $state.raw<string | null>(null)
  const setViewImage = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    viewImage =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(viewImage)
        : value
  }

  const saveImageAs = $derived.by(() => {
    void []
    return (src: string) => void host.saveImageAs(src)
  })

  let formatDialogOwner = $state.raw<unknown>(null)
  let showFontDialog = $state.raw(false)
  const setShowFontDialog = (
    value: typeof showFontDialog | ((previous: typeof showFontDialog) => typeof showFontDialog),
  ): void => {
    showFontDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showFontDialog) => typeof showFontDialog)(showFontDialog)
        : value
    if (showFontDialog) formatDialogOwner = st.doc?.parsed
  }

  let showParaDialog = $state.raw(false)
  const setShowParaDialog = (
    value: typeof showParaDialog | ((previous: typeof showParaDialog) => typeof showParaDialog),
  ): void => {
    showParaDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showParaDialog) => typeof showParaDialog)(showParaDialog)
        : value
    if (showParaDialog) formatDialogOwner = st.doc?.parsed
  }

  let tableDialogOptions = $state.raw<{
    initialTab?: TablePropertiesTab
    returnFocus?: HTMLElement
  }>({})
  let tableDialog = $state.raw<TableDialogKind | null>(null)
  const setTableDialog = (
    value: TableDialogKind | null | ((previous: TableDialogKind | null) => TableDialogKind | null),
  ): void => {
    tableDialog =
      typeof value === 'function'
        ? (value as (previous: TableDialogKind | null) => TableDialogKind | null)(tableDialog)
        : value
  }

  let tableGridlines = $state.raw(readLocalPref(TABLE_GRIDLINES_KEY) === '1')
  const setTableGridlines = (
    value: typeof tableGridlines | ((previous: typeof tableGridlines) => typeof tableGridlines),
  ): void => {
    tableGridlines =
      typeof value === 'function'
        ? (value as (previous: typeof tableGridlines) => typeof tableGridlines)(tableGridlines)
        : value
  }

  const toggleTableGridlines = $derived.by(() => {
    void []
    return () =>
      setTableGridlines((on) => {
        writeLocalPref(TABLE_GRIDLINES_KEY, on ? '0' : '1')
        return !on
      })
  })

  const tableSection = $derived(st.sections[st.activeSection]?.settings ?? st.section)

  const tableSectionWidthPx = $derived(
    tableSection
      ? Math.max(
          1,
          (tableSection.pageWidth - tableSection.marginLeft - tableSection.marginRight) / 15,
        )
      : 624,
  )

  let activeDraft = $state.raw<{
    editor: Editor
    baseline: ProseMirrorNode
    owner: ParsedDocFull | undefined
  } | null>(null)
  let editorEpoch = $state(0)
  const forceRender = () => {
    editorEpoch += 1
  }

  const dirtyRef = { current: false }

  const editorRef: { current: Editor | null } = { current: null }
  // Pictures from other sites that the clipboard HTML's parse turned into links
  // (transformPastedHTML runs before handlePaste); the notice shows only when that HTML
  // is what gets pasted
  let linkedPictures = 0
  /** pictures the clipboard names but does not hold (paste-word.ts) */
  let missingPictures = 0
  const noteLinkedPictures = (count = linkedPictures) => {
    // one notice, as a second one would take its place
    const said = [
      ...(missingPictures ? [t('editorPastedMissingPictures')] : []),
      ...(count ? [t('editorPastedRemotePictures')] : []),
    ]
    linkedPictures = missingPictures = 0
    if (said.length) showToast(said.join(' '), 'info')
  }
  /**
   * The HTML of a Markdown paste, inserted at the selection as it is now; false when it
   * cannot be (the caller pastes the text as it is).
   */
  const insertMarkdownHtml = (view: Editor['view'], markdownHtml: string): boolean => {
    try {
      // cleanPastedHtml unwraps <li><p>…</p></li> from loose lists —
      // docListItem only allows inline content and would shatter them.
      const pictures = linkRemotePictures(markdownHtml)
      const dom = new window.DOMParser().parseFromString(
        trustedHtml(cleanPastedHtml(markdownHtml, pictures)),
        'text/html',
      )
      const parser = PmDOMParser.fromSchema(view.state.schema)
      const { $from: fromPosition, empty: selEmpty } = view.state.selection
      if (
        selEmpty &&
        fromPosition.parent.isTextblock &&
        fromPosition.parent.content.size === 0 &&
        fromPosition.depth === 1
      ) {
        // same wholesale replace as block HTML onto an empty paragraph
        const parsed = parser.parse(dom.body)
        if (parsed.content.childCount === 0) return false
        view.dispatch(
          view.state.tr.replaceWith(fromPosition.before(1), fromPosition.after(1), parsed.content),
        )
      } else {
        view.dispatch(view.state.tr.replaceSelection(parser.parseSlice(dom.body)).scrollIntoView())
      }
      noteLinkedPictures(pictures.linked)
      return true
    } catch {
      return false
    }
  }

  const own = {
    get compareResult() {
      return compareResult
    },
    setCompareResult,
    get editQueue() {
      return editQueue
    },
    setEditQueue,
    editQueueRef,
    queueSeqRef,
    get docCss() {
      return docCss
    },
    setDocCss,
    setLiveDocCjk,
    get edgeFieldTexts() {
      return edgeFieldTexts
    },
    setLayoutFields,
    get hfMeasureEpoch() {
      return hfMeasureEpoch
    },
    setHfMeasureEpoch,
    get liveLineFactor() {
      return liveLineFactor
    },
    get stats() {
      return stats
    },
    setStats,
    get showLinkModal() {
      return showLinkModal
    },
    setShowLinkModal,
    get fieldEdit() {
      return fieldEdit
    },
    setFieldEdit,
    get showTableModal() {
      return showTableModal
    },
    setShowTableModal,
    get showZoomDialog() {
      return showZoomDialog
    },
    setShowZoomDialog,
    get showEquationModal() {
      return showEquationModal
    },
    setShowEquationModal,
    get eqEditTarget() {
      return eqEditTarget
    },
    setEqEditTarget,
    get ctxMenu() {
      return ctxMenu
    },
    setCtxMenu,
    get ctxSeq() {
      return ctxSeq
    },
    set ctxSeq(value) {
      ctxSeq = value
    },
    get viewImage() {
      return viewImage
    },
    setViewImage,
    get saveImageAs() {
      return saveImageAs
    },
    get formatDialogOwner() {
      return formatDialogOwner
    },
    get showFontDialog() {
      return showFontDialog
    },
    setShowFontDialog,
    get showParaDialog() {
      return showParaDialog
    },
    setShowParaDialog,
    get tableDialogOptions() {
      return tableDialogOptions
    },
    set tableDialogOptions(value) {
      tableDialogOptions = value
    },
    get tableDialog() {
      return tableDialog
    },
    setTableDialog,
    get tableGridlines() {
      return tableGridlines
    },
    get toggleTableGridlines() {
      return toggleTableGridlines
    },
    get tableSectionWidthPx() {
      return tableSectionWidthPx
    },
    get activeDraft() {
      return activeDraft
    },
    set activeDraft(value) {
      activeDraft = value
    },
    get editorEpoch() {
      return editorEpoch
    },
    forceRender,
    dirtyRef,
    editorRef,
    get linkedPictures() {
      return linkedPictures
    },
    set linkedPictures(value) {
      linkedPictures = value
    },
    set missingPictures(value: number) {
      missingPictures = value
    },
    noteLinkedPictures,
    insertMarkdownHtml,
  }
  // the panes part keeps its live getters: copy its property descriptors, not its values
  return Object.defineProperties(own, Object.getOwnPropertyDescriptors(panes)) as typeof own &
    DocumentPanes
}

export type DocumentPanels = ReturnType<typeof createDocumentPanels>
