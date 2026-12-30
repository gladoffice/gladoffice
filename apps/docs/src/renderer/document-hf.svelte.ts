// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { SectionInfo, HeaderFooter } from '@gladoffice/docx-engine'
import {
  sectionsInText,
  storeStrips,
  type SectionInText,
} from '@gladoffice/docs-core/editor/sections-in-text'
import { isPhasedContentPending } from '@gladoffice/docs-core/phased-content'
import {
  sameSectionInfos,
  sectionColumns,
  sectionVertical,
} from '@gladoffice/docs-core/pagination-sections'
import {
  type HfSectionState,
  type HfStrips,
  resolveHf,
  hfLinked,
  hfCommit,
  withHfLink,
  withStrips,
} from '@gladoffice/docs-core/editor/hf-sections'
import type { HfView } from './doc-state'
import { untrack } from 'svelte'
import {
  subscribeSubEditorState,
  getActiveSubEditor,
} from '@gladoffice/docs-core/editor/active-editor'
import { writeLocalPref } from '@gladoffice/platform/local-pref'
import { platform } from '@gladoffice/platform'
import { SPELLCHECK_KEY } from './spellcheck-pref'
import { SHOW_NAV_KEY } from './nav-pane-pref'
import { createZoomWheelClassifier } from '@gladoffice/ui/wheel-zoom'
import { nextDocsZoom } from './wheel-zoom'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentControllerOptions, StoreUndo } from './document-controller.svelte'

/**
 * Headers and footers per section as the document shows and commits them, the scroll and zoom
 * anchor kept across zoom changes (document-controller.svelte.ts).
 */
export function createDocumentHf(
  options: DocumentControllerOptions,
  ed: DocumentEditor,
  st: DocumentState,
  panels: DocumentPanels,
  late: StoreUndo,
) {
  const { editor } = ed
  const { setSectionHfEdits, t, hfEditorRef, setHfLinks, host, scrollContainerRef, setZoom } = st
  const { dirtyRef, forceRender } = panels
  const hfSectionsMemoRef: { current: SectionInfo[] | null } = { current: null }

  let read: { of: unknown[]; list: SectionInText[] } | undefined
  /** the sections with their places in the text as it is now */
  const textSections = (): SectionInText[] => {
    const { doc } = editor.state
    const opening = isPhasedContentPending(editor.view)
    const of = [doc, st.doc, st.sections, st.titlePg, panels.delSectBreaks, opening]
    if (!read || of.some((value, i) => value !== read!.of[i])) {
      // Different First Page is kept beside the last section
      const saved = st.sections.map((info, i, { length }) =>
        i === length - 1 ? { ...info, titlePg: st.titlePg } : info,
      )
      const list = sectionsInText(doc, saved, st.doc?.parsed, panels.delSectBreaks, opening)
      read = { of, list }
    }
    return read.list
  }
  /** the elements that end the sections but the last, of `count` when pages are laid out that
   *  know fewer */
  const sectionEnds = (count = textSections().length) => {
    const lasts = textSections().map(({ last }) => last)
    const places = new Set(lasts.slice(0, Math.max(0, count - 1)))
    const ends = new Set<Node | null>()
    editor.state.doc.forEach((_node, pos, place) => {
      if (places.has(place)) ends.add(editor.view.nodeDOM(pos))
    })
    return ends
  }

  const hfSections = $derived.by(() => {
    void [editor, st.sections, st.doc, panels.delSectBreaks, st.docVersion]
    const notes = panels.footnotes.length + panels.endnotes.length > 0
    return (() => {
      if (!editor) return st.sections
      const next = textSections().map(({ info }) =>
        notes && sectionVertical(info.settings) && sectionColumns(info) > 1
          ? { ...info, oneColumn: true as const }
          : info,
      )
      // every transaction re-runs this memo, and a streaming open appends a
      // chunk per frame: a fresh array per chunk re-ran the pagination effect
      // (a synchronous whole-document pass each) for every chunk. Unchanged
      // content keeps the previous identity.
      const prev = hfSectionsMemoRef.current
      if (prev && sameSectionInfos(prev, next)) return prev
      hfSectionsMemoRef.current = next
      return next
      // docVersion: the doc identity is what changes, and it is not a React value
    })()
  })

  const caretSection = $derived(hfSections[st.activeSection]?.settings ?? st.section)

  const stateOf = (sections: SectionInfo[]): HfSectionState =>
    withStrips({
      sections,
      edits: st.sectionHfEdits,
      links: st.hfLinks,
      docStrips: { header: st.header, footer: st.footer, variants: st.hfVariants },
      parsed: st.doc?.parsed ?? null,
    })

  const hfState = $derived.by<HfSectionState>(() => {
    void [hfSections, st.sectionHfEdits, st.hfLinks, st.header, st.footer, st.hfVariants, st.doc]
    return stateOf(hfSections)
  })

  // another change of this turn (Remove Page Numbers on both strips, an editor's exit racing an
  // assistant's) is in the stores and the text already, so these read both again
  const liveState = () => stateOf(textSections().map(({ info }) => info))
  const storeHf = (next: HfStrips) =>
    late.withStoreUndo(() => {
      const { edits, links } = storeStrips(editor, textSections(), next)
      setSectionHfEdits(edits)
      setHfLinks(links)
    })

  const hfResolveAt = $derived.by(() => {
    void [hfState]
    return (si: number, kind: 'header' | 'footer', variant: HfView) =>
      resolveHf(hfState, si, kind, variant)
  })

  const hfValueAt = $derived.by(() => {
    void [hfState]
    return (si: number, kind: 'header' | 'footer', variant: HfView) =>
      resolveHf(hfState, si, kind, variant).value
  })

  const hfLinkedAt = (si: number, kind: 'header' | 'footer', variant: HfView) =>
    hfLinked(hfState, si, kind, variant)

  const lastSectionIdx = $derived(Math.max(0, hfSections.length - 1))

  const shownHeader = $derived(hfValueAt(0, 'header', st.headerAreaView))

  const shownFooter = $derived(hfValueAt(lastSectionIdx, 'footer', st.footerAreaView))

  const headerOwner = $derived(hfResolveAt(0, 'header', st.headerAreaView).owner)

  const footerOwner = $derived(hfResolveAt(lastSectionIdx, 'footer', st.footerAreaView).owner)

  const headerOwnerKey = $derived.by(() => {
    void [st.doc?.parsed, st.headerAreaView, headerOwner]
    return (() => ({
      document: st.doc?.parsed,
      section: 0,
      variant: st.headerAreaView,
      owner: headerOwner,
    }))()
  })

  const footerOwnerKey = $derived.by(() => {
    void [st.doc?.parsed, lastSectionIdx, st.footerAreaView, footerOwner]
    return (() => ({
      document: st.doc?.parsed,
      section: lastSectionIdx,
      variant: st.footerAreaView,
      owner: footerOwner,
    }))()
  })

  const hfImagesOf = (kind: 'header' | 'footer') =>
    hfResolveAt(
      kind === 'header' ? 0 : lastSectionIdx,
      kind,
      kind === 'header' ? st.headerAreaView : st.footerAreaView,
    ).images?.filter((img) => !img.floating)

  const commitHfAt = (
    si: number,
    kind: 'header' | 'footer',
    variant: HfView,
    next: HeaderFooter,
    ownerAtOpen?: number,
  ): boolean => {
    const state = liveState()
    const commit = hfCommit(state, si, kind, variant, next, ownerAtOpen)
    if (!commit) return false
    storeHf({ edits: commit(state.edits), links: state.links })
    return true
  }

  const setHfLink = async (si: number, kind: 'header' | 'footer', variant: HfView, on: boolean) => {
    if (
      on &&
      !(await platform.dialogs.confirm(
        t(kind === 'header' ? 'appHfLinkConfirmHeader' : 'appHfLinkConfirmFooter'),
      ))
    )
      return
    // the open editor holds the strip being discarded: it must not commit it anywhere
    if (on) hfEditorRef.current?.discard()
    const state = liveState()
    const next = withHfLink(state, si, kind, variant, on)
    if (next && next !== state) storeHf(next)
  }

  const setHfDistance = (si: number, kind: 'header' | 'footer', twips: number) => {
    const cur = hfSections[si]?.settings
    if (!cur) return
    const settings = { ...cur, [kind === 'header' ? 'headerDist' : 'footerDist']: twips }
    late.withStoreUndo(() => late.pageSetup().set(si, { settings }))
  }

  $effect(() => {
    void []
    return untrack(() =>
      subscribeSubEditorState((docChanged) => {
        const sub = getActiveSubEditor()
        if (sub && !options.root()?.contains(sub.view.dom)) return
        if (sub !== panels.activeDraft?.editor) {
          panels.activeDraft = sub
            ? { editor: sub, baseline: sub.state.doc, owner: st.doc?.parsed }
            : null
        }
        if (docChanged) {
          dirtyRef.current = true
          host.changed('a header, footer or text box the user is typing in')
        }
        forceRender()
      }),
    )
  })

  $effect(() => {
    void [st.showNav]
    return untrack(() => {
      writeLocalPref(SHOW_NAV_KEY, st.showNav ? '1' : '0')
    })
  })

  $effect(() => {
    void [editor, st.spellcheck, st.spellcheckActive]
    return untrack(() => {
      writeLocalPref(SPELLCHECK_KEY, st.spellcheck ? '1' : '0')
      // setOptions (not a direct DOM write): ProseMirror re-applies editorProps
      // attributes on every updateState, so only the props route sticks
      editor.setOptions({
        editorProps: {
          ...editor.options.editorProps,
          attributes: {
            ...(editor.options.editorProps.attributes as Record<string, string>),
            spellcheck: st.spellcheckActive ? 'true' : 'false',
          },
        },
      })
    })
  })

  const zoomAnchorRef: { current: { vx: number; vy: number } | null } = { current: null }

  $effect(() => {
    void []
    return untrack(() => {
      const zoomWheel = createZoomWheelClassifier()
      const onWheel = (e: WheelEvent) => {
        if (st.disposed || options.active?.() === false || (!e.ctrlKey && !e.metaKey)) return
        const target = e.target as HTMLElement | null
        if (
          !target ||
          !options.root()?.contains(target) ||
          target.closest?.('.editor-scroll') !== scrollContainerRef.current
        )
          return
        e.preventDefault()
        const intent = zoomWheel.feed(e, e.timeStamp)
        if (!intent) return
        const rect = scrollContainerRef.current?.getBoundingClientRect()
        const anchor = rect ? { vx: e.clientX - rect.left, vy: e.clientY - rect.top } : null
        setZoom((z) => {
          const next = nextDocsZoom(z, intent, e.deltaY)
          if (next !== z) zoomAnchorRef.current = anchor
          return next
        })
      }
      window.addEventListener('wheel', onWheel, { passive: false })
      return () => window.removeEventListener('wheel', onWheel)
    })
  })

  const scrollPosRef = { current: { left: 0, top: 0 } }

  const prevZoomRef = { current: untrack(() => st.zoom) }

  $effect(() => {
    void [st.zoom]
    return untrack(() => {
      const prevZoom = prevZoomRef.current
      prevZoomRef.current = st.zoom
      const anchor = zoomAnchorRef.current
      zoomAnchorRef.current = null
      const container = scrollContainerRef.current
      const page = container?.querySelector<HTMLElement>('.doc-zoom')
      if (!container || !page || prevZoom === st.zoom) return

      const ratio = st.zoom / prevZoom
      const vx = anchor ? anchor.vx : container.clientWidth / 2
      const vy = anchor ? anchor.vy : container.clientHeight / 2
      const cs = getComputedStyle(container)
      const padLeft = parseFloat(cs.paddingLeft) || 0
      const innerWidth = container.clientWidth - padLeft - (parseFloat(cs.paddingRight) || 0)
      const containerRect = container.getBoundingClientRect()
      const pageRect = page.getBoundingClientRect()
      const pageLeft = pageRect.left - containerRect.left + container.scrollLeft
      const pageTop = pageRect.top - containerRect.top + container.scrollTop
      const prevPageLeft = padLeft + Math.max(0, (innerWidth - pageRect.width / ratio) / 2)
      const prev = scrollPosRef.current

      const docX = Math.max(0, prev.left + vx - prevPageLeft)
      const docY = Math.max(0, prev.top + vy - pageTop)
      container.scrollLeft = pageLeft + docX * ratio - vx
      container.scrollTop = pageTop + docY * ratio - vy
      scrollPosRef.current = { left: container.scrollLeft, top: container.scrollTop }
    })
  })

  return {
    get hfSections() {
      return hfSections
    },
    textSections,
    sectionEnds,
    get caretSection() {
      return caretSection
    },
    get hfState() {
      return hfState
    },
    get hfResolveAt() {
      return hfResolveAt
    },
    get hfValueAt() {
      return hfValueAt
    },
    hfLinkedAt,
    get lastSectionIdx() {
      return lastSectionIdx
    },
    get shownHeader() {
      return shownHeader
    },
    get shownFooter() {
      return shownFooter
    },
    get headerOwnerKey() {
      return headerOwnerKey
    },
    get footerOwnerKey() {
      return footerOwnerKey
    },
    hfImagesOf,
    commitHfAt,
    setHfLink,
    setHfDistance,
    scrollPosRef,
  }
}

export type DocumentHf = ReturnType<typeof createDocumentHf>
