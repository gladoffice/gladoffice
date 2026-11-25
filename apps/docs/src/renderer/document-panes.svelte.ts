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
} from '@gladoffice/docx-engine'
import type { DeletedComment } from './review-actions'
import type { FontEmbedSetting } from '@gladoffice/platform/font-embed'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import type { InkAnnotation, InkTool } from '@gladoffice/docs-core/editor/ink'
import type { InkPenSettings } from './ink-controls'
import type { RevisionDisplayMode } from '@gladoffice/docs-core/editor/revision-view'
import { untrack } from 'svelte'
import { revisionDisplayState } from '@gladoffice/docs-core/editor/extensions'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanelsLate } from './document-panels.svelte'
import type { FootnoteArea } from './last-page-footnotes'

type SetStateAction<T> = T | ((previous: T) => T)

/**
 * The panels' first part: the side panes and their dialogs, comments, notes and sources,
 * watermark, ink, theme, tracked changes and protection (document-panels.svelte.ts).
 */
export function createDocumentPanes(st: DocumentState, late: DocumentPanelsLate) {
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

  let footnotesArea = $state.raw<FootnoteArea | null>(null)
  const setFootnotesArea = (value: FootnoteArea | null): void => {
    footnotesArea = value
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

  // the font embedding chosen in this session; null = the file's own
  // (docs/spec/font-embedding.md, 1): a change to the document, not an undo step
  let fontEmbedding = $state.raw<FontEmbedSetting | null>(null)
  const setFontEmbedding = (value: FontEmbedSetting | null): void => {
    fontEmbedding = value
  }
  // the Info chosen in this session; null = the file's own (docs/spec/document-info.md)
  let docInfo = $state.raw<DocInfo | null>(null)
  const setDocInfo = (value: DocInfo | null): void => {
    docInfo = value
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
    get footnotesArea() {
      return footnotesArea
    },
    setFootnotesArea,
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
    get fontEmbedding() {
      return fontEmbedding
    },
    setFontEmbedding,
    get docInfo() {
      return docInfo
    },
    setDocInfo,
    get modifyUnlocked() {
      return modifyUnlocked
    },
    setModifyUnlocked,
  }
}

export type DocumentPanes = ReturnType<typeof createDocumentPanes>
