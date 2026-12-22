// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type TFunc, translate } from '@gladoffice/docs-core/i18n/locale'
import { createDocumentTheme } from './document-preferences.svelte'
import {
  type DocState,
  type HfVariantsState,
  EMPTY_HF_VARIANTS,
  type HfVariantKey,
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
import type { SectionSettings, SectionInfo, HeaderFooter } from '@gladoffice/docx-engine'
import type { DocumentControllerOptions } from './document-controller.svelte'
import type { DocumentStateLate } from './document-state.svelte'
import { isComposing } from '@gladoffice/ui/composing'

/**
 * The state's first part: the open document and its loading, protection, spellcheck, status,
 * zoom, dark page, section settings, page colour, headers and footers and their switches
 * (document-state.svelte.ts).
 */
export function createDocumentCoreState(
  options: DocumentControllerOptions,
  late: DocumentStateLate,
  later: {
    readonly readMode: boolean
  },
) {
  let disposed = false
  const host = options.host
  const lang = $derived(options.lang())
  const t: TFunc = (key, values) => translate(options.lang(), key, values)
  // Safari focuses no button on a click, so after a press on the ribbon or the preview the
  // keys go to the page's body: they belong to the document last pressed
  let pressedHere = false
  $effect(() => {
    const press = (event: Event) => {
      pressedHere = !!options.root()?.contains(event.target as Node)
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  })
  const ownsKeyboardEvent = (event: KeyboardEvent): boolean => {
    if (disposed || options.active?.() === false || isComposing(event)) return false
    const root = options.root()
    const target = event.target
    const active = document.activeElement
    return (
      !!root &&
      ((target instanceof Node && root.contains(target)) ||
        (active instanceof Node && root.contains(active)) ||
        (pressedHere && target === document.body))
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
        readMode: later.readMode,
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
  }
}

export type DocumentCoreState = ReturnType<typeof createDocumentCoreState>
