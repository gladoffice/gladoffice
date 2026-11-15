// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type TFunc, translate } from '@gladoffice/docs-core/i18n/locale'
import { createDocumentTheme } from './document-preferences.svelte'
import {
  type DocState,
  type HfVariantsState,
  EMPTY_HF_VARIANTS,
  type HfVariantKey,
  type PendingNumbering,
  EMPTY_PENDING_NUMBERING,
  pendingNumberingDirty,
  type HfView,
  restingHfAreaVariant,
  type ViewMode,
} from './doc-state'
import {
  type ProtectionActionsContext,
  createProtectionActions,
  type ModifyPasswordPrompt,
} from './protection-actions'
import { spellcheckEnabled } from './spellcheck-pref'
import { createStatusLine } from './status-line.svelte'
import { readDarkPagePref, writeDarkPagePref } from './dark-page-pref'
import { untrack } from 'svelte'
import type {
  SectionSettings,
  SectionInfo,
  HeaderFooter,
  ParsedDocFull,
} from '@gladoffice/docx-engine'
import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import { readLocalPref } from './local-pref'
import type { PageLayout } from '@gladoffice/docs-core/editor/goto'
import type { FileActionContext } from './file-actions'
import type { DocumentControllerOptions } from './document-controller.svelte'

/** what the state reads from parts of the controller created after it, read on use */
interface DocumentStateLate {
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
 * headers and footers, page numbers and the view switches (document-controller.svelte.ts).
 */
export function createDocumentState(options: DocumentControllerOptions, late: DocumentStateLate) {
  let disposed = false
  const host = options.host
  const lang = $derived(options.lang())
  const t: TFunc = (key, values) => translate(options.lang(), key, values)
  const ownsKeyboardEvent = (event: KeyboardEvent): boolean => {
    if (disposed || options.active?.() === false || event.isComposing) return false
    const root = options.root()
    const target = event.target
    const active = document.activeElement
    return (
      !!root &&
      ((target instanceof Node && root.contains(target)) ||
        (active instanceof Node && root.contains(active)))
    )
  }
  /** Test automation reads the live editor from `window.__gladofficeDocs`. */
  function exposeOnWindow(values: Record<string, unknown>): () => void {
    const target = window as unknown as Record<string, unknown>
    Object.assign(target, values)
    return () => {
      for (const [key, value] of Object.entries(values)) {
        if (target[key] === value) delete target[key]
      }
    }
  }
  const theme = createDocumentTheme()
  let doc = $state.raw<DocState | null>(null)
  const setDoc = (
    value: DocState | null | ((previous: DocState | null) => DocState | null),
  ): void => {
    doc =
      typeof value === 'function'
        ? (value as (previous: DocState | null) => DocState | null)(doc)
        : value
  }

  const protectionContextRef = {
    get current(): ProtectionActionsContext {
      return {
        lifetime: protectionLifetime.current,
        doc: late.fileCtxRef.current.doc,
        editor: late.fileCtxRef.current.editor,
        readMode,
        modifyPwdPrompt,
        showProtectDialog,
        writeProtection: late.writeProtection,
        dirtyRef: late.dirtyRef,
        t,
        setModifyPwdPrompt,
        setShowProtectDialog,
        setWriteProtection: late.setWriteProtection,
        setWriteProtectionDirty: late.setWriteProtectionDirty,
        setModifyUnlocked: late.setModifyUnlocked,
        setProtection: late.setProtection,
        setProtectionDirty: late.setProtectionDirty,
        setRemovePersonalInfo: late.setRemovePersonalInfo,
        setRemovePersonalInfoDirty: late.setRemovePersonalInfoDirty,
        setStatus,
      }
    },
  }

  const protectionLifetime = { current: {} }

  const protectionActions = (() => createProtectionActions(() => protectionContextRef.current))()

  let preparedLoading = $state.raw(false)
  let preparedGeneration = 0
  let docLoading = $state.raw(false)
  const setDocLoading = (
    value: typeof docLoading | ((previous: typeof docLoading) => typeof docLoading),
  ): void => {
    docLoading =
      typeof value === 'function'
        ? (value as (previous: typeof docLoading) => typeof docLoading)(docLoading)
        : value
  }

  const bootHandledRef = { current: false }

  let showProtectDialog = $state.raw(false)
  const setShowProtectDialog = (
    value:
      typeof showProtectDialog | ((previous: typeof showProtectDialog) => typeof showProtectDialog),
  ): void => {
    showProtectDialog =
      typeof value === 'function'
        ? (value as (previous: typeof showProtectDialog) => typeof showProtectDialog)(
            showProtectDialog,
          )
        : value
  }

  let modifyPwdPrompt = $state.raw<ModifyPasswordPrompt | null>(null)
  const setModifyPwdPrompt = (
    value:
      | ModifyPasswordPrompt
      | null
      | ((previous: ModifyPasswordPrompt | null) => ModifyPasswordPrompt | null),
  ): void => {
    modifyPwdPrompt =
      typeof value === 'function'
        ? (value as (previous: ModifyPasswordPrompt | null) => ModifyPasswordPrompt | null)(
            modifyPwdPrompt,
          )
        : value
  }

  let spellcheck = $state.raw(spellcheckEnabled())
  const setSpellcheck = (
    value: typeof spellcheck | ((previous: typeof spellcheck) => typeof spellcheck),
  ): void => {
    spellcheck =
      typeof value === 'function'
        ? (value as (previous: typeof spellcheck) => typeof spellcheck)(spellcheck)
        : value
  }

  let largeDocSpellOff = $state.raw(false)
  const setLargeDocSpellOff = (
    value:
      typeof largeDocSpellOff | ((previous: typeof largeDocSpellOff) => typeof largeDocSpellOff),
  ): void => {
    largeDocSpellOff =
      typeof value === 'function'
        ? (value as (previous: typeof largeDocSpellOff) => typeof largeDocSpellOff)(
            largeDocSpellOff,
          )
        : value
  }

  const spellcheckActive = $derived(spellcheck && !largeDocSpellOff)

  let aiPanelKey = $state.raw(0)
  const setAiPanelKey = (
    value: typeof aiPanelKey | ((previous: typeof aiPanelKey) => typeof aiPanelKey),
  ): void => {
    aiPanelKey =
      typeof value === 'function'
        ? (value as (previous: typeof aiPanelKey) => typeof aiPanelKey)(aiPanelKey)
        : value
  }

  let ribbonTabRequest = $state.raw<{ tab: string; nonce: number } | null>(null)
  const setRibbonTabRequest = (
    value:
      | { tab: string; nonce: number }
      | null
      | ((
          previous: { tab: string; nonce: number } | null,
        ) => { tab: string; nonce: number } | null),
  ): void => {
    ribbonTabRequest =
      typeof value === 'function'
        ? (
            value as (
              previous: { tab: string; nonce: number } | null,
            ) => { tab: string; nonce: number } | null
          )(ribbonTabRequest)
        : value
  }

  // a message translated from a key follows a live language switch
  const statusLine = createStatusLine(t)
  const status = $derived(statusLine.text)
  const setStatus = (value: string | ((previous: string) => string)): void => statusLine.set(value)

  let zoom = $state.raw(100)
  const setZoom = (value: typeof zoom | ((previous: typeof zoom) => typeof zoom)): void => {
    zoom =
      typeof value === 'function' ? (value as (previous: typeof zoom) => typeof zoom)(zoom) : value
  }

  const scrollContainerRef: { current: HTMLElement | null } = { current: null }

  const themeDark = $derived(theme.uiDark)

  const docThemeDark = $derived(theme.documentDark)

  let darkPage = $state.raw((() => readDarkPagePref() ?? docThemeDark)())
  const setDarkPage = (
    value: typeof darkPage | ((previous: typeof darkPage) => typeof darkPage),
  ): void => {
    darkPage =
      typeof value === 'function'
        ? (value as (previous: typeof darkPage) => typeof darkPage)(darkPage)
        : value
  }

  $effect(() => {
    void [docThemeDark]
    return untrack(() => {
      if (readDarkPagePref() === null) setDarkPage(docThemeDark)
    })
  })

  const updateDarkPage = $derived.by(() => {
    void []
    return (next: boolean) => {
      writeDarkPagePref(next)
      setDarkPage(next)
    }
  })

  let section = $state.raw<SectionSettings | null>(null)
  const setSection = (
    value: SectionSettings | null | ((previous: SectionSettings | null) => SectionSettings | null),
  ): void => {
    section =
      typeof value === 'function'
        ? (value as (previous: SectionSettings | null) => SectionSettings | null)(section)
        : value
  }

  let sections = $state.raw<SectionInfo[]>([])
  const setSections = (
    value: SectionInfo[] | ((previous: SectionInfo[]) => SectionInfo[]),
  ): void => {
    sections =
      typeof value === 'function'
        ? (value as (previous: SectionInfo[]) => SectionInfo[])(sections)
        : value
  }

  let sectionDirty = $state.raw(false)
  const setSectionDirty = (
    value: typeof sectionDirty | ((previous: typeof sectionDirty) => typeof sectionDirty),
  ): void => {
    sectionDirty =
      typeof value === 'function'
        ? (value as (previous: typeof sectionDirty) => typeof sectionDirty)(sectionDirty)
        : value
  }

  let activeSection = $state.raw(0)
  const setActiveSection = (
    value: typeof activeSection | ((previous: typeof activeSection) => typeof activeSection),
  ): void => {
    activeSection =
      typeof value === 'function'
        ? (value as (previous: typeof activeSection) => typeof activeSection)(activeSection)
        : value
  }

  let caretPageNo = $state.raw(1)
  const setCaretPageNo = (
    value: typeof caretPageNo | ((previous: typeof caretPageNo) => typeof caretPageNo),
  ): void => {
    caretPageNo =
      typeof value === 'function'
        ? (value as (previous: typeof caretPageNo) => typeof caretPageNo)(caretPageNo)
        : value
  }

  const locateCaretPageRef: { current: () => void } = { current: () => {} }

  let sectionsDirty = $state.raw<number[]>([])
  const setSectionsDirty = (value: number[] | ((previous: number[]) => number[])): void => {
    sectionsDirty =
      typeof value === 'function'
        ? (value as (previous: number[]) => number[])(sectionsDirty)
        : value
  }

  let trailingStartType = $state.raw<SectionInfo['startType'] | null>(null)
  const setTrailingStartType = (
    value:
      | SectionInfo['startType']
      | null
      | ((previous: SectionInfo['startType'] | null) => SectionInfo['startType'] | null),
  ): void => {
    trailingStartType =
      typeof value === 'function'
        ? (value as (previous: SectionInfo['startType'] | null) => SectionInfo['startType'] | null)(
            trailingStartType,
          )
        : value
  }

  let pageColor = $state.raw<string | null>(null)
  const setPageColor = (
    value: string | null | ((previous: string | null) => string | null),
  ): void => {
    pageColor =
      typeof value === 'function'
        ? (value as (previous: string | null) => string | null)(pageColor)
        : value
  }

  let pageColorDirty = $state.raw(false)
  const setPageColorDirty = (
    value: typeof pageColorDirty | ((previous: typeof pageColorDirty) => typeof pageColorDirty),
  ): void => {
    pageColorDirty =
      typeof value === 'function'
        ? (value as (previous: typeof pageColorDirty) => typeof pageColorDirty)(pageColorDirty)
        : value
  }

  let header = $state.raw<HeaderFooter | null>(null)
  const setHeader = (
    value: HeaderFooter | null | ((previous: HeaderFooter | null) => HeaderFooter | null),
  ): void => {
    header =
      typeof value === 'function'
        ? (value as (previous: HeaderFooter | null) => HeaderFooter | null)(header)
        : value
  }

  let headerDirty = $state.raw(false)
  const setHeaderDirty = (
    value: typeof headerDirty | ((previous: typeof headerDirty) => typeof headerDirty),
  ): void => {
    headerDirty =
      typeof value === 'function'
        ? (value as (previous: typeof headerDirty) => typeof headerDirty)(headerDirty)
        : value
  }

  let footer = $state.raw<HeaderFooter | null>(null)
  const setFooter = (
    value: HeaderFooter | null | ((previous: HeaderFooter | null) => HeaderFooter | null),
  ): void => {
    footer =
      typeof value === 'function'
        ? (value as (previous: HeaderFooter | null) => HeaderFooter | null)(footer)
        : value
  }

  let footerDirty = $state.raw(false)
  const setFooterDirty = (
    value: typeof footerDirty | ((previous: typeof footerDirty) => typeof footerDirty),
  ): void => {
    footerDirty =
      typeof value === 'function'
        ? (value as (previous: typeof footerDirty) => typeof footerDirty)(footerDirty)
        : value
  }

  let hfVariants = $state.raw<HfVariantsState>(EMPTY_HF_VARIANTS)
  const setHfVariants = (
    value: HfVariantsState | ((previous: HfVariantsState) => HfVariantsState),
  ): void => {
    hfVariants =
      typeof value === 'function'
        ? (value as (previous: HfVariantsState) => HfVariantsState)(hfVariants)
        : value
  }

  let hfVariantsDirty = $state.raw<HfVariantKey[]>([])
  const setHfVariantsDirty = (
    value: HfVariantKey[] | ((previous: HfVariantKey[]) => HfVariantKey[]),
  ): void => {
    hfVariantsDirty =
      typeof value === 'function'
        ? (value as (previous: HfVariantKey[]) => HfVariantKey[])(hfVariantsDirty)
        : value
  }

  let titlePg = $state.raw(false)
  const setTitlePg = (
    value: typeof titlePg | ((previous: typeof titlePg) => typeof titlePg),
  ): void => {
    titlePg =
      typeof value === 'function'
        ? (value as (previous: typeof titlePg) => typeof titlePg)(titlePg)
        : value
  }

  let titlePgDirty = $state.raw(false)
  const setTitlePgDirty = (
    value: typeof titlePgDirty | ((previous: typeof titlePgDirty) => typeof titlePgDirty),
  ): void => {
    titlePgDirty =
      typeof value === 'function'
        ? (value as (previous: typeof titlePgDirty) => typeof titlePgDirty)(titlePgDirty)
        : value
  }

  let evenOddHf = $state.raw(false)
  const setEvenOddHf = (
    value: typeof evenOddHf | ((previous: typeof evenOddHf) => typeof evenOddHf),
  ): void => {
    evenOddHf =
      typeof value === 'function'
        ? (value as (previous: typeof evenOddHf) => typeof evenOddHf)(evenOddHf)
        : value
  }

  let evenOddHfDirty = $state.raw(false)
  const setEvenOddHfDirty = (
    value: typeof evenOddHfDirty | ((previous: typeof evenOddHfDirty) => typeof evenOddHfDirty),
  ): void => {
    evenOddHfDirty =
      typeof value === 'function'
        ? (value as (previous: typeof evenOddHfDirty) => typeof evenOddHfDirty)(evenOddHfDirty)
        : value
  }

  let mirrorMargins = $state.raw(false)
  const setMirrorMargins = (
    value: typeof mirrorMargins | ((previous: typeof mirrorMargins) => typeof mirrorMargins),
  ): void => {
    mirrorMargins =
      typeof value === 'function'
        ? (value as (previous: typeof mirrorMargins) => typeof mirrorMargins)(mirrorMargins)
        : value
  }

  let mirrorMarginsDirty = $state.raw(false)
  const setMirrorMarginsDirty = (
    value:
      | typeof mirrorMarginsDirty
      | ((previous: typeof mirrorMarginsDirty) => typeof mirrorMarginsDirty),
  ): void => {
    mirrorMarginsDirty =
      typeof value === 'function'
        ? (value as (previous: typeof mirrorMarginsDirty) => typeof mirrorMarginsDirty)(
            mirrorMarginsDirty,
          )
        : value
  }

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

  const multiHf = $derived(sections.length > 1)

  const areaView = (kind: 'header' | 'footer'): HfView =>
    restingHfAreaVariant(kind, {
      titlePg,
      evenOddHf,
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

  let showNav = $state.raw(readLocalPref('gladoffice-docs.showNav') === '1')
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

  let readMode = $state.raw(false)
  const setReadModeState = (
    value: typeof readMode | ((previous: typeof readMode) => typeof readMode),
  ): void => {
    readMode =
      typeof value === 'function'
        ? (value as (previous: typeof readMode) => typeof readMode)(readMode)
        : value
  }

  const setReadMode = $derived.by(() => {
    void [protectionActions]
    return (value: boolean) => {
      if (value) protectionActions.invalidate()
      setReadModeState(value)
    }
  })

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

  return {
    get disposed() {
      return disposed
    },
    set disposed(value) {
      disposed = value
    },
    host,
    get lang() {
      return lang
    },
    t,
    ownsKeyboardEvent,
    exposeOnWindow,
    get doc() {
      return doc
    },
    setDoc,
    protectionActions,
    get preparedLoading() {
      return preparedLoading
    },
    set preparedLoading(value) {
      preparedLoading = value
    },
    get preparedGeneration() {
      return preparedGeneration
    },
    set preparedGeneration(value) {
      preparedGeneration = value
    },
    get docLoading() {
      return docLoading
    },
    setDocLoading,
    bootHandledRef,
    get showProtectDialog() {
      return showProtectDialog
    },
    setShowProtectDialog,
    get modifyPwdPrompt() {
      return modifyPwdPrompt
    },
    setModifyPwdPrompt,
    get spellcheck() {
      return spellcheck
    },
    setSpellcheck,
    get largeDocSpellOff() {
      return largeDocSpellOff
    },
    setLargeDocSpellOff,
    get spellcheckActive() {
      return spellcheckActive
    },
    get aiPanelKey() {
      return aiPanelKey
    },
    setAiPanelKey,
    get ribbonTabRequest() {
      return ribbonTabRequest
    },
    setRibbonTabRequest,
    get status() {
      return status
    },
    setStatus,
    get zoom() {
      return zoom
    },
    setZoom,
    scrollContainerRef,
    get themeDark() {
      return themeDark
    },
    get docThemeDark() {
      return docThemeDark
    },
    get darkPage() {
      return darkPage
    },
    get updateDarkPage() {
      return updateDarkPage
    },
    get section() {
      return section
    },
    setSection,
    get sections() {
      return sections
    },
    setSections,
    get sectionDirty() {
      return sectionDirty
    },
    setSectionDirty,
    get activeSection() {
      return activeSection
    },
    setActiveSection,
    get caretPageNo() {
      return caretPageNo
    },
    setCaretPageNo,
    locateCaretPageRef,
    get sectionsDirty() {
      return sectionsDirty
    },
    setSectionsDirty,
    get trailingStartType() {
      return trailingStartType
    },
    setTrailingStartType,
    get pageColor() {
      return pageColor
    },
    setPageColor,
    get pageColorDirty() {
      return pageColorDirty
    },
    setPageColorDirty,
    get header() {
      return header
    },
    setHeader,
    get headerDirty() {
      return headerDirty
    },
    setHeaderDirty,
    get footer() {
      return footer
    },
    setFooter,
    get footerDirty() {
      return footerDirty
    },
    setFooterDirty,
    get hfVariants() {
      return hfVariants
    },
    setHfVariants,
    get hfVariantsDirty() {
      return hfVariantsDirty
    },
    setHfVariantsDirty,
    get titlePg() {
      return titlePg
    },
    setTitlePg,
    get titlePgDirty() {
      return titlePgDirty
    },
    setTitlePgDirty,
    get evenOddHf() {
      return evenOddHf
    },
    setEvenOddHf,
    get evenOddHfDirty() {
      return evenOddHfDirty
    },
    setEvenOddHfDirty,
    get mirrorMargins() {
      return mirrorMargins
    },
    setMirrorMargins,
    get mirrorMarginsDirty() {
      return mirrorMarginsDirty
    },
    setMirrorMarginsDirty,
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
      return viewMode
    },
    setViewMode,
    get readMode() {
      return readMode
    },
    get setReadMode() {
      return setReadMode
    },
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
}

export type DocumentState = ReturnType<typeof createDocumentState>
