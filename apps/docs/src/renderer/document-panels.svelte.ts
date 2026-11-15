// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  type DefaultFonts,
  type StyleUpsert,
  type CommentInfo,
  type WatermarkSpec,
  type PictureWatermarkSpec,
  pictureWatermarkPreviewImage,
  type NoteInfo,
  type SourceInfo,
  type ThemeFonts,
  type ThemeColors,
  type DocProtection,
  type WriteProtection,
  type HeaderFooter,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'
import type { DeletedComment } from './review-actions'
import type { InkAnnotation, InkTool } from '@gladoffice/docs-core/editor/ink'
import type { InkPenSettings } from './ink-controls'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import { untrack } from 'svelte'
import { revisionDisplayState } from '@gladoffice/docs-core/editor/extensions'
import type { CompareEntry } from '@gladoffice/docs-core/editor/compare'
import type { DocsEditQueueItem } from '@gladoffice/docs-core/ai/edit-queue'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import { docHasCjk, docLineFactor } from './doc-style-css'
import { DOC_CSS_COMMITTED_EVENT } from '@gladoffice/docs-core/editor/cjk-punct-shrink'
import type { DocStats } from './view-controls'
import type { FieldRange } from '@gladoffice/docs-core/editor/field-codes'
import type { ContextMenuState } from './context-menu-props'
import type { TablePropertiesTab, TableDialogKind } from './table-dialog-values'
import { readLocalPref, writeLocalPref } from './local-pref'
import { Editor } from '@tiptap/core'
import { type Node as ProseMirrorNode, DOMParser as PmDOMParser } from '@tiptap/pm/model'
import { showToast } from '@gladoffice/docs-core/components/toast-bus'
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { cleanPastedHtml } from './paste-html-cleanup'
import type { DocumentState } from './document-state.svelte'
import type { resolveHf } from './hf-sections'

type SetStateAction<T> = T | ((previous: T) => T)

/** what this state reads from parts of the controller created after it, read on use */
interface DocumentPanelsLate {
  readonly editor: Editor
  readonly shownHeader: ReturnType<typeof resolveHf>['value']
  readonly shownFooter: ReturnType<typeof resolveHf>['value']
  readonly lastPageIdx: number
}

/**
 * The document controller's own state, part two: panels and dialogs, comments, notes,
 * watermark, ink, theme, protection, the edit queue and the editor's bookkeeping (document-
 * controller.svelte.ts).
 */
export function createDocumentPanels(st: DocumentState, late: DocumentPanelsLate) {
  const { host, t } = st
  let showShortcuts = $state.raw(false)
  const setShowShortcuts = (
    value: typeof showShortcuts | ((previous: typeof showShortcuts) => typeof showShortcuts),
  ): void => {
    showShortcuts =
      typeof value === 'function'
        ? (value as (previous: typeof showShortcuts) => typeof showShortcuts)(showShortcuts)
        : value
  }

  let showAutoCorrect = $state.raw(false)
  const setShowAutoCorrect = (
    value: typeof showAutoCorrect | ((previous: typeof showAutoCorrect) => typeof showAutoCorrect),
  ): void => {
    showAutoCorrect =
      typeof value === 'function'
        ? (value as (previous: typeof showAutoCorrect) => typeof showAutoCorrect)(showAutoCorrect)
        : value
  }

  let showPreferences = $state.raw(false)
  const setShowPreferences = (
    value: typeof showPreferences | ((previous: typeof showPreferences) => typeof showPreferences),
  ): void => {
    showPreferences =
      typeof value === 'function'
        ? (value as (previous: typeof showPreferences) => typeof showPreferences)(showPreferences)
        : value
  }

  const ribbonActionsRef: {
    current: {
      stepFontSize?: (dir: 1 | -1) => void
      nudgeFontSize?: (dir: 1 | -1) => void
      removeBackground?: () => void
      editPicture?: () => void
      editPictureInTab?: () => void
      editSvgInTab?: () => void
    }
  } = { current: {} }

  let showComments = $state.raw(false)
  const setShowComments = (
    value: typeof showComments | ((previous: typeof showComments) => typeof showComments),
  ): void => {
    showComments =
      typeof value === 'function'
        ? (value as (previous: typeof showComments) => typeof showComments)(showComments)
        : value
  }

  let showStylesPane = $state.raw(false)
  const setShowStylesPane = (
    value: typeof showStylesPane | ((previous: typeof showStylesPane) => typeof showStylesPane),
  ): void => {
    showStylesPane =
      typeof value === 'function'
        ? (value as (previous: typeof showStylesPane) => typeof showStylesPane)(showStylesPane)
        : value
  }

  let commentFocus = $state.raw<{ id: string; nonce: number } | null>(null)
  const setCommentFocus = (
    value:
      | { id: string; nonce: number }
      | null
      | ((previous: { id: string; nonce: number } | null) => { id: string; nonce: number } | null),
  ): void => {
    commentFocus =
      typeof value === 'function'
        ? (
            value as (
              previous: { id: string; nonce: number } | null,
            ) => { id: string; nonce: number } | null
          )(commentFocus)
        : value
  }

  let defaultFonts = $state.raw<DefaultFonts | undefined>(undefined)
  const setDefaultFonts = (
    value:
      DefaultFonts | undefined | ((previous: DefaultFonts | undefined) => DefaultFonts | undefined),
  ): void => {
    defaultFonts =
      typeof value === 'function'
        ? (value as (previous: DefaultFonts | undefined) => DefaultFonts | undefined)(defaultFonts)
        : value
  }

  const fontSettingsVersionRef = { current: 0 }

  const fontSettingsPendingRef: { current: Promise<void> | null } = { current: null }

  let styleUpserts = $state.raw<Record<string, StyleUpsert>>({})
  const setStyleUpserts = (
    value:
      | Record<string, StyleUpsert>
      | ((previous: Record<string, StyleUpsert>) => Record<string, StyleUpsert>),
  ): void => {
    styleUpserts =
      typeof value === 'function'
        ? (value as (previous: Record<string, StyleUpsert>) => Record<string, StyleUpsert>)(
            styleUpserts,
          )
        : value
  }

  let comments = $state.raw<CommentInfo[]>([])
  const setCommentsState = (
    value: CommentInfo[] | ((previous: CommentInfo[]) => CommentInfo[]),
  ): void => {
    comments =
      typeof value === 'function'
        ? (value as (previous: CommentInfo[]) => CommentInfo[])(comments)
        : value
  }

  const commentsLiveRef: { current: CommentInfo[] } = { current: [] }
  /** bodies of deleted comments, for Undo (review-actions.ts, reconcileDeletedComments) */
  const deletedComments = new Map<string, DeletedComment>()

  const setComments = $derived.by(() => {
    void []
    return (action: SetStateAction<CommentInfo[]>) => {
      commentsLiveRef.current =
        typeof action === 'function' ? action(commentsLiveRef.current) : action
      setCommentsState(commentsLiveRef.current)
    }
  })

  let commentsDirty = $state.raw(false)
  const setCommentsDirty = (
    value: typeof commentsDirty | ((previous: typeof commentsDirty) => typeof commentsDirty),
  ): void => {
    commentsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof commentsDirty) => typeof commentsDirty)(commentsDirty)
        : value
  }

  let watermark = $state.raw<string | null>(null)
  const setWatermark = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    watermark =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(watermark)
        : value
  }

  let watermarkDirty = $state.raw(false)
  const setWatermarkDirty = (
    value: typeof watermarkDirty | ((previous: typeof watermarkDirty) => typeof watermarkDirty),
  ): void => {
    watermarkDirty =
      typeof value === 'function'
        ? (value as (previous: typeof watermarkDirty) => typeof watermarkDirty)(watermarkDirty)
        : value
  }

  let watermarkStyle = $state.raw<Omit<WatermarkSpec, 'text'> | null>(null)
  const setWatermarkStyle = (
    value:
      | Omit<WatermarkSpec, 'text'>
      | null
      | ((previous: Omit<WatermarkSpec, 'text'> | null) => Omit<WatermarkSpec, 'text'> | null),
  ): void => {
    watermarkStyle =
      typeof value === 'function'
        ? (
            value as (
              previous: Omit<WatermarkSpec, 'text'> | null,
            ) => Omit<WatermarkSpec, 'text'> | null
          )(watermarkStyle)
        : value
  }

  let watermarkPicture = $state.raw<PictureWatermarkSpec | null>(null)
  const setWatermarkPicture = (
    value:
      | PictureWatermarkSpec
      | null
      | ((previous: PictureWatermarkSpec | null) => PictureWatermarkSpec | null),
  ): void => {
    watermarkPicture =
      typeof value === 'function'
        ? (value as (previous: PictureWatermarkSpec | null) => PictureWatermarkSpec | null)(
            watermarkPicture,
          )
        : value
  }

  const pendingWatermarkImage = $derived.by(() => {
    void [watermarkDirty, watermarkPicture, st.sections, st.section]
    return (() => {
      if (!watermarkDirty || !watermarkPicture) return null
      const s = st.sections[st.sections.length - 1]?.settings ?? st.section
      const box = s
        ? {
            widthPt: (s.pageWidth - s.marginLeft - s.marginRight) / 20,
            heightPt: (s.pageHeight - s.marginTop - s.marginBottom) / 20,
          }
        : null
      return pictureWatermarkPreviewImage(watermarkPicture, box)
    })()
  })

  let inkAnnotations = $state.raw<InkAnnotation[]>([])
  const setInkAnnotations = (
    value: InkAnnotation[] | ((previous: InkAnnotation[]) => InkAnnotation[]),
  ): void => {
    inkAnnotations =
      typeof value === 'function'
        ? (value as (previous: InkAnnotation[]) => InkAnnotation[])(inkAnnotations)
        : value
  }

  let inksDirty = $state.raw(false)
  const setInksDirty = (
    value: typeof inksDirty | ((previous: typeof inksDirty) => typeof inksDirty),
  ): void => {
    inksDirty =
      typeof value === 'function'
        ? (value as (previous: typeof inksDirty) => typeof inksDirty)(inksDirty)
        : value
  }

  let inkTool = $state.raw<InkTool>('select')
  const setInkTool = (value: InkTool | ((previous: InkTool) => InkTool)): void => {
    inkTool =
      typeof value === 'function' ? (value as (previous: InkTool) => InkTool)(inkTool) : value
  }

  let inkPen = $state.raw<InkPenSettings>({ color: 'C00000', width: 2 })
  const setInkPen = (
    value: InkPenSettings | ((previous: InkPenSettings) => InkPenSettings),
  ): void => {
    inkPen =
      typeof value === 'function'
        ? (value as (previous: InkPenSettings) => InkPenSettings)(inkPen)
        : value
  }

  let inkHighlighter = $state.raw<InkPenSettings>({
    color: 'FFFF00',
    width: 10,
  })
  const setInkHighlighter = (
    value: InkPenSettings | ((previous: InkPenSettings) => InkPenSettings),
  ): void => {
    inkHighlighter =
      typeof value === 'function'
        ? (value as (previous: InkPenSettings) => InkPenSettings)(inkHighlighter)
        : value
  }

  let footnotes = $state.raw<NoteInfo[]>([])
  const setFootnotes = (value: NoteInfo[] | ((previous: NoteInfo[]) => NoteInfo[])): void => {
    footnotes =
      typeof value === 'function'
        ? (value as (previous: NoteInfo[]) => NoteInfo[])(footnotes)
        : value
  }

  let gapNoteIds = $state.raw<Set<string>>(new Set())
  const setGapNoteIds = (value: Set<string> | ((previous: Set<string>) => Set<string>)): void => {
    gapNoteIds =
      typeof value === 'function'
        ? (value as (previous: Set<string>) => Set<string>)(gapNoteIds)
        : value
  }

  let endnotes = $state.raw<NoteInfo[]>([])
  const setEndnotes = (value: NoteInfo[] | ((previous: NoteInfo[]) => NoteInfo[])): void => {
    endnotes =
      typeof value === 'function'
        ? (value as (previous: NoteInfo[]) => NoteInfo[])(endnotes)
        : value
  }

  let endnotesAreaTop = $state.raw<number | null>(null)
  const setEndnotesAreaTop = (
    value: number | null | ((previous: number | null) => number | null),
  ): void => {
    endnotesAreaTop =
      typeof value === 'function'
        ? (value as (previous: number | null) => number | null)(endnotesAreaTop)
        : value
  }

  let notesDirty = $state.raw(false)
  const setNotesDirty = (
    value: typeof notesDirty | ((previous: typeof notesDirty) => typeof notesDirty),
  ): void => {
    notesDirty =
      typeof value === 'function'
        ? (value as (previous: typeof notesDirty) => typeof notesDirty)(notesDirty)
        : value
  }

  let sources = $state.raw<SourceInfo[]>([])
  const setSources = (value: SourceInfo[] | ((previous: SourceInfo[]) => SourceInfo[])): void => {
    sources =
      typeof value === 'function'
        ? (value as (previous: SourceInfo[]) => SourceInfo[])(sources)
        : value
  }

  let sourcesDirty = $state.raw(false)
  const setSourcesDirty = (
    value: typeof sourcesDirty | ((previous: typeof sourcesDirty) => typeof sourcesDirty),
  ): void => {
    sourcesDirty =
      typeof value === 'function'
        ? (value as (previous: typeof sourcesDirty) => typeof sourcesDirty)(sourcesDirty)
        : value
  }

  let themeFonts = $state.raw<ThemeFonts | null>(null)
  const setThemeFonts = (
    value: ThemeFonts | null | ((previous: ThemeFonts | null) => ThemeFonts | null),
  ): void => {
    themeFonts =
      typeof value === 'function'
        ? (value as (previous: ThemeFonts | null) => ThemeFonts | null)(themeFonts)
        : value
  }

  let themeFontsDirty = $state.raw(false)
  const setThemeFontsDirty = (
    value: typeof themeFontsDirty | ((previous: typeof themeFontsDirty) => typeof themeFontsDirty),
  ): void => {
    themeFontsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof themeFontsDirty) => typeof themeFontsDirty)(themeFontsDirty)
        : value
  }

  let themeColors = $state.raw<ThemeColors | null>(null)
  const setThemeColors = (
    value: ThemeColors | null | ((previous: ThemeColors | null) => ThemeColors | null),
  ): void => {
    themeColors =
      typeof value === 'function'
        ? (value as (previous: ThemeColors | null) => ThemeColors | null)(themeColors)
        : value
  }

  let themeColorsDirty = $state.raw(false)
  const setThemeColorsDirty = (
    value:
      typeof themeColorsDirty | ((previous: typeof themeColorsDirty) => typeof themeColorsDirty),
  ): void => {
    themeColorsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof themeColorsDirty) => typeof themeColorsDirty)(
            themeColorsDirty,
          )
        : value
  }

  let commentComposing = $state.raw(false)
  const setCommentComposing = (
    value:
      typeof commentComposing | ((previous: typeof commentComposing) => typeof commentComposing),
  ): void => {
    commentComposing =
      typeof value === 'function'
        ? (value as (previous: typeof commentComposing) => typeof commentComposing)(
            commentComposing,
          )
        : value
  }

  let trackChanges = $state.raw(false)
  const setTrackChanges = (
    value: typeof trackChanges | ((previous: typeof trackChanges) => typeof trackChanges),
  ): void => {
    trackChanges =
      typeof value === 'function'
        ? (value as (previous: typeof trackChanges) => typeof trackChanges)(trackChanges)
        : value
  }

  let revisionDisplay = $state.raw<RevisionDisplayMode>('all')
  const setRevisionDisplay = (
    value: RevisionDisplayMode | ((previous: RevisionDisplayMode) => RevisionDisplayMode),
  ): void => {
    revisionDisplay =
      typeof value === 'function'
        ? (value as (previous: RevisionDisplayMode) => RevisionDisplayMode)(revisionDisplay)
        : value
  }

  const markupPickedRef = { current: false }

  const revisionDisplayRef = {
    get current() {
      return revisionDisplay
    },
  }

  $effect(() => {
    void [revisionDisplay]
    return untrack(() => {
      revisionDisplayState.mode = revisionDisplay
      if (late.editor)
        late.editor.view.dispatch(late.editor.state.tr.setMeta('addToHistory', false))
    })
  })

  const delSectBreaks = $derived.by(() => {
    void [st.doc, revisionDisplay]
    return (() =>
      revisionDisplay === 'original'
        ? undefined
        : new Set(
            (st.doc?.parsed.blocks ?? [])
              .filter((b) => b.paraMarkDel && b.docxIndex != null)
              .map((b) => b.docxIndex as number),
          ))()
  })

  let protection = $state.raw<DocProtection | null>(null)
  const setProtection = (
    value: DocProtection | null | ((previous: DocProtection | null) => DocProtection | null),
  ): void => {
    protection =
      typeof value === 'function'
        ? (value as (previous: DocProtection | null) => DocProtection | null)(protection)
        : value
  }

  let protectionDirty = $state.raw(false)
  const setProtectionDirty = (
    value: typeof protectionDirty | ((previous: typeof protectionDirty) => typeof protectionDirty),
  ): void => {
    protectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof protectionDirty) => typeof protectionDirty)(protectionDirty)
        : value
  }

  let writeProtection = $state.raw<WriteProtection | null>(null)
  const setWriteProtection = (
    value: WriteProtection | null | ((previous: WriteProtection | null) => WriteProtection | null),
  ): void => {
    writeProtection =
      typeof value === 'function'
        ? (value as (previous: WriteProtection | null) => WriteProtection | null)(writeProtection)
        : value
  }

  let writeProtectionDirty = $state.raw(false)
  const setWriteProtectionDirty = (
    value:
      | typeof writeProtectionDirty
      | ((previous: typeof writeProtectionDirty) => typeof writeProtectionDirty),
  ): void => {
    writeProtectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof writeProtectionDirty) => typeof writeProtectionDirty)(
            writeProtectionDirty,
          )
        : value
  }

  let removePersonalInfo = $state.raw(false)
  const setRemovePersonalInfo = (
    value:
      | typeof removePersonalInfo
      | ((previous: typeof removePersonalInfo) => typeof removePersonalInfo),
  ): void => {
    removePersonalInfo =
      typeof value === 'function'
        ? (value as (previous: typeof removePersonalInfo) => typeof removePersonalInfo)(
            removePersonalInfo,
          )
        : value
  }

  let removePersonalInfoDirty = $state.raw(false)
  const setRemovePersonalInfoDirty = (
    value:
      | typeof removePersonalInfoDirty
      | ((previous: typeof removePersonalInfoDirty) => typeof removePersonalInfoDirty),
  ): void => {
    removePersonalInfoDirty =
      typeof value === 'function'
        ? (value as (previous: typeof removePersonalInfoDirty) => typeof removePersonalInfoDirty)(
            removePersonalInfoDirty,
          )
        : value
  }

  let modifyUnlocked = $state.raw(true)
  const setModifyUnlocked = (
    value: typeof modifyUnlocked | ((previous: typeof modifyUnlocked) => typeof modifyUnlocked),
  ): void => {
    modifyUnlocked =
      typeof value === 'function'
        ? (value as (previous: typeof modifyUnlocked) => typeof modifyUnlocked)(modifyUnlocked)
        : value
  }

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
    void [docCss, liveLineFactor, themeFonts, themeColors]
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

  let tableGridlines = $state.raw(readLocalPref('gladoffice-docs.tableGridlines') === '1')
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
        writeLocalPref('gladoffice-docs.tableGridlines', on ? '0' : '1')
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
  const noteLinkedPictures = (count = linkedPictures) => {
    linkedPictures = 0
    if (count) showToast(t('editorPastedRemotePictures'), 'info')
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

  return {
    get showShortcuts() {
      return showShortcuts
    },
    setShowShortcuts,
    get showAutoCorrect() {
      return showAutoCorrect
    },
    setShowAutoCorrect,
    get showPreferences() {
      return showPreferences
    },
    setShowPreferences,
    ribbonActionsRef,
    get showComments() {
      return showComments
    },
    setShowComments,
    get showStylesPane() {
      return showStylesPane
    },
    setShowStylesPane,
    get commentFocus() {
      return commentFocus
    },
    setCommentFocus,
    get defaultFonts() {
      return defaultFonts
    },
    setDefaultFonts,
    fontSettingsVersionRef,
    fontSettingsPendingRef,
    get styleUpserts() {
      return styleUpserts
    },
    setStyleUpserts,
    get comments() {
      return comments
    },
    commentsLiveRef,
    deletedComments,
    get setComments() {
      return setComments
    },
    get commentsDirty() {
      return commentsDirty
    },
    setCommentsDirty,
    get watermark() {
      return watermark
    },
    setWatermark,
    get watermarkDirty() {
      return watermarkDirty
    },
    setWatermarkDirty,
    get watermarkStyle() {
      return watermarkStyle
    },
    setWatermarkStyle,
    get watermarkPicture() {
      return watermarkPicture
    },
    setWatermarkPicture,
    get pendingWatermarkImage() {
      return pendingWatermarkImage
    },
    get inkAnnotations() {
      return inkAnnotations
    },
    setInkAnnotations,
    get inksDirty() {
      return inksDirty
    },
    setInksDirty,
    get inkTool() {
      return inkTool
    },
    setInkTool,
    get inkPen() {
      return inkPen
    },
    setInkPen,
    get inkHighlighter() {
      return inkHighlighter
    },
    setInkHighlighter,
    get footnotes() {
      return footnotes
    },
    setFootnotes,
    get gapNoteIds() {
      return gapNoteIds
    },
    setGapNoteIds,
    get endnotes() {
      return endnotes
    },
    setEndnotes,
    get endnotesAreaTop() {
      return endnotesAreaTop
    },
    setEndnotesAreaTop,
    get notesDirty() {
      return notesDirty
    },
    setNotesDirty,
    get sources() {
      return sources
    },
    setSources,
    get sourcesDirty() {
      return sourcesDirty
    },
    setSourcesDirty,
    get themeFonts() {
      return themeFonts
    },
    setThemeFonts,
    get themeFontsDirty() {
      return themeFontsDirty
    },
    setThemeFontsDirty,
    get themeColors() {
      return themeColors
    },
    setThemeColors,
    get themeColorsDirty() {
      return themeColorsDirty
    },
    setThemeColorsDirty,
    get commentComposing() {
      return commentComposing
    },
    setCommentComposing,
    get trackChanges() {
      return trackChanges
    },
    setTrackChanges,
    get revisionDisplay() {
      return revisionDisplay
    },
    setRevisionDisplay,
    markupPickedRef,
    revisionDisplayRef,
    get delSectBreaks() {
      return delSectBreaks
    },
    get protection() {
      return protection
    },
    setProtection,
    get protectionDirty() {
      return protectionDirty
    },
    setProtectionDirty,
    get writeProtection() {
      return writeProtection
    },
    setWriteProtection,
    get writeProtectionDirty() {
      return writeProtectionDirty
    },
    setWriteProtectionDirty,
    get removePersonalInfo() {
      return removePersonalInfo
    },
    setRemovePersonalInfo,
    get removePersonalInfoDirty() {
      return removePersonalInfoDirty
    },
    setRemovePersonalInfoDirty,
    get modifyUnlocked() {
      return modifyUnlocked
    },
    setModifyUnlocked,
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
    noteLinkedPictures,
    insertMarkdownHtml,
  }
}

export type DocumentPanels = ReturnType<typeof createDocumentPanels>
