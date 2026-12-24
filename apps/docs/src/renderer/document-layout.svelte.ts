// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { MARKUP_AREA_W, type MarginHandlers } from '@gladoffice/docs-core/editor/margin-annotations'
import { twipsToPx } from './units'
import { type ZoomFitMode, clampDocsZoom } from './wheel-zoom'
import { untrack } from 'svelte'
import type { Node as PmNode } from '@tiptap/pm/model'
import {
  resolveNoteStyle,
  noteRunStyle,
  textHasCjk,
  noteLineHeightPx,
  noteSeparatorPx,
  cssFontFamily,
  estimateFootnoteHeight,
  hfHeaderGeom,
} from '@gladoffice/docs-core/line-metrics'
import type { NoteInfo, SectionSettings, Block, SectionInfo } from '@gladoffice/docx-engine'
import type { NoteKind } from '@gladoffice/docs-core/note-format'
import { docLineFactor } from './doc-style-css'
import { measureNoteHeightDom } from './note-dom'
import {
  docGridPitchPt,
  sectionGridPitchPt,
  docCharSpacePt,
  type SectionHfHeights,
  effectiveTopPx,
  effectiveBottomPx,
  sectionPageBox,
  canvasContentTopPx,
  type BlockMeta,
  tableRowFlags,
  type BlockBox,
  type PageSlice,
  type PageNoteItem,
  pageAt,
  sectionColumns,
  sectionVertical,
  type SectionGeom,
  measureBlocks,
  footnoteMarks,
  hfVariantOf,
  offsetsInBlock,
  sectionFirstPages,
  liveSections,
  type SliceOutputs,
  assignSections,
  sliceWithLineSplit,
  sectionGeoms,
  markPagesBefore,
  pageNumbers,
} from '@gladoffice/docs-core/pagination'
import { hfPhantomSpec, hfLayoutResolved } from './hf-phantom'
import { hfReservedHeightPx } from '@gladoffice/docs-core/editor/hf-dom'
import { type HfSectionState, resolveHf } from './hf-sections'
import type { HfView } from './doc-state'
import { paraPaginationMeta, tableBreakBefore } from '@gladoffice/docs-core/editor/para-flags'
import { noteAnchors } from '@gladoffice/docs-core/ai/note-ops'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import type { PaginationContext } from './pagination-controller'
import { sectionIndexAtBlock } from '@gladoffice/docs-core/ai/pending-sections'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentHf } from './document-hf.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentActions } from './document-actions.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

function blockNoteScanRuns(b: Block): NonNullable<Block['runs']> {
  const out: NonNullable<Block['runs']> = []
  if (b.runs) out.push(...b.runs)
  const walkTable = (table: NonNullable<Block['table']> | undefined): void => {
    for (const row of table?.rows ?? []) {
      for (const cell of row) {
        for (const p of cell.richParas ?? []) out.push(...p.runs)
        for (const nested of cell.nestedTables ?? []) walkTable(nested)
      }
    }
  }
  if (b.table) walkTable(b.table)
  return out
}

/** what this part reads from parts of the controller created after it, read on use */
interface DocumentLayoutLate {
  readonly marginHandlersRef: { readonly current: MarginHandlers }
}

/**
 * Page geometry and pagination inputs: zoom fitting, notes, header and footer heights, block
 * metadata and the pagination context (document-controller.svelte.ts).
 */
export function createDocumentLayout(
  options: DocumentControllerOptions,
  panels: DocumentPanels,
  st: DocumentState,
  hf: DocumentHf,
  ed: DocumentEditor,
  actions: DocumentActions,
  late: DocumentLayoutLate,
) {
  const {
    dirtyRef,
    setEndnotesAreaTop,
    setFootnotesArea,
    setGapNoteIds,
    setHfMeasureEpoch,
    setLayoutFields,
  } = panels
  const {
    setZoom,
    scrollContainerRef,
    setPageInfo,
    setLastPageNo,
    pageLayoutRef,
    locateCaretPageRef,
    setActiveSection,
    setCaretPageNo,
  } = st
  const { editor } = ed
  const markupExtra = $derived.by(() => {
    void [panels.comments, panels.revisionDisplay]
    return (() =>
      panels.revisionDisplay !== 'simple' && panels.comments.some((c) => !c.parentId && !c.done)
        ? MARKUP_AREA_W
        : 0)()
  })

  const rawFitWidth = $derived.by(() => {
    void [st.section, markupExtra]
    return () => {
      if (!st.section) return null
      const scroller = options.root()?.querySelector('.editor-scroll')
      if (!scroller) return null
      return ((scroller.clientWidth - 48) / (twipsToPx(st.section.pageWidth) + markupExtra)) * 100
    }
  })

  const lastFitRef: { current: { mode: ZoomFitMode; value: number } | null } = { current: null }

  const zoomLiveRef = { current: untrack(() => st.zoom) }

  $effect(() => {
    void [st.zoom]
    return untrack(() => {
      zoomLiveRef.current = st.zoom
    })
  })

  const fitZoomFor = $derived.by(() => {
    void [st.section, markupExtra]
    return (mode: ZoomFitMode): number | null => {
      if (!st.section) return null
      const scroller = options.root()?.querySelector('.editor-scroll')
      if (!scroller) return null
      const pad = 48
      const wFit =
        ((scroller.clientWidth - pad) / (twipsToPx(st.section.pageWidth) + markupExtra)) * 100
      const hFit = ((scroller.clientHeight - pad) / twipsToPx(st.section.pageHeight)) * 100
      const textW = twipsToPx(st.section.pageWidth - st.section.marginLeft - st.section.marginRight)
      const tFit = ((scroller.clientWidth - pad) / (textW + markupExtra)) * 100
      // whole page = the entire page visible, so it must fit both dimensions;
      // floor, not round: rounding up would push the page past the pane edge
      const next = mode === 'width' ? wFit : mode === 'text' ? tFit : Math.min(wFit, hFit)
      return clampDocsZoom(Math.floor(next))
    }
  })

  const zoomFit = $derived.by(() => {
    void [fitZoomFor]
    return (mode: ZoomFitMode) => {
      const applied = fitZoomFor(mode)
      if (applied == null) return
      lastFitRef.current = { mode, value: applied }
      setZoom(applied)
    }
  })

  $effect(() => {
    void [st.doc, zoomFit, rawFitWidth]
    return untrack(() => {
      const el = options.root()?.querySelector('.editor-scroll')
      if (!st.doc || !el) return
      let lastWidth = -1
      const ro = new ResizeObserver(() => {
        const raw = rawFitWidth()
        if (raw == null) return
        const widthChanged = el.clientWidth !== lastWidth
        lastWidth = el.clientWidth
        const lf = lastFitRef.current
        if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) {
          zoomFit(lf.mode) // fit mode: follow the container in the user's chosen fit
          return
        }
        // The overflow test uses the uncapped ratio: a manual zoom that still
        // fits (or is smaller than fit) is the user's choice and must be kept.
        // A height-only change (a classic horizontal scrollbar appearing for the
        // zoomed-in page) must not clamp a zoom the user just chose.
        if (!widthChanged || zoomLiveRef.current <= raw + 0.5) return
        zoomFit('width')
      })
      ro.observe(el)
      return () => ro.disconnect()
    })
  })

  $effect(() => {
    void [st.doc, markupExtra, rawFitWidth, zoomFit]
    return untrack(() => {
      if (!st.doc) return
      const raw = rawFitWidth()
      if (raw == null) return
      const lf = lastFitRef.current
      if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) zoomFit(lf.mode)
      else if (zoomLiveRef.current > raw + 0.5) zoomFit('width')
    })
  })

  const preReadZoomRef: {
    current: {
      zoom: number
      fit: { mode: ZoomFitMode; value: number } | null
    } | null
  } = { current: null }

  $effect(() => {
    void [st.readMode]
    return untrack(() => {
      if (st.readMode) {
        preReadZoomRef.current = { zoom: zoomLiveRef.current, fit: lastFitRef.current }
        lastFitRef.current = null
        zoomLiveRef.current = 100
        setZoom(100)
      } else if (preReadZoomRef.current) {
        const prev = preReadZoomRef.current
        preReadZoomRef.current = null
        lastFitRef.current = prev.fit
        zoomLiveRef.current = prev.zoom
        setZoom(prev.zoom)
      }
    })
  })

  const noteStyleOf = $derived.by(() => {
    void [st.doc]
    return (() => {
      const cache = new Map<string, ReturnType<typeof resolveNoteStyle>>()
      return (note?: Pick<NoteInfo, 'styleId' | 'spacing' | 'indent' | 'richParas'>) => {
        const runStyle = noteRunStyle(note?.richParas)
        const key = `${note?.styleId ?? ''}|${JSON.stringify(note?.spacing ?? null)}|${JSON.stringify(note?.indent ?? null)}|${runStyle.fontFamily ?? ''}|${runStyle.sizeHalfPoints ?? ''}`
        let v = cache.get(key)
        if (!v) {
          v = st.doc
            ? {
                ...resolveNoteStyle(st.doc.parsed, note?.styleId, note?.spacing, note?.indent),
                ...runStyle,
              }
            : {}
          cache.set(key, v)
        }
        return v
      }
    })()
  })

  const noteRenderInfoOf = $derived.by(() => {
    void [st.doc, panels.footnotes, panels.endnotes, noteStyleOf]
    return (() => {
      const cache = new Map<
        string,
        {
          height: number
          lineHeightPx: number
          fontSizePt: number
          fontFamily?: string
          spaceBeforePx: number
          spaceAfterPx: number
          indentLeftPx?: number
          indentFirstLinePx?: number
        }
      >()
      return (fn: NoteInfo | undefined, no: number, sec: SectionSettings, kind: NoteKind) => {
        const contentW = twipsToPx(sec.pageWidth - sec.marginLeft - sec.marginRight)
        const key = `${kind}|${fn?.id ?? ''}|${no}|${Math.round(contentW)}|${fn?.styleId ?? ''}|${fn?.text ?? ''}`
        let v = cache.get(key)
        if (!v) {
          const style = noteStyleOf(fn)
          const spaceBeforePx = twipsToPx(style.spaceBeforeTwips ?? 0)
          const spaceAfterPx = twipsToPx(style.spaceAfterTwips ?? 0)
          const eaFactor =
            st.doc && fn?.text && textHasCjk(fn.text) ? docLineFactor(st.doc.parsed, true) : 0
          const lineHeightPx = noteLineHeightPx(sec.docGrid, style, eaFactor)
          const fontSizePt = style.sizeHalfPoints ? style.sizeHalfPoints / 2 : 10
          const fontFamily = style.fontFamily ? cssFontFamily(style.fontFamily) : undefined
          const indent = {
            ...(style.indentLeftTwips ? { indentLeftPx: twipsToPx(style.indentLeftTwips) } : {}),
            ...(style.indentFirstLineTwips
              ? { indentFirstLinePx: twipsToPx(style.indentFirstLineTwips) }
              : {}),
          }
          const height =
            measureNoteHeightDom(
              {
                no,
                text: fn?.text ?? '',
                spaceBeforePx,
                spaceAfterPx,
                ...indent,
                ...(fn?.richParas ? { richParas: fn.richParas } : {}),
                ...(fn?.noRefMark ? { noRefMark: true as const } : {}),
              },
              kind,
              contentW,
              lineHeightPx,
              fontSizePt,
              fontFamily,
            ) ??
            estimateFootnoteHeight(
              fn?.text ?? '',
              contentW,
              sec.docGrid,
              undefined,
              style,
              fn?.richParas,
            )
          v = {
            height,
            lineHeightPx,
            fontSizePt,
            spaceBeforePx,
            spaceAfterPx,
            ...indent,
            ...(fontFamily ? { fontFamily } : {}),
          }
          cache.set(key, v)
        }
        return v
      }
      // note-list deps only reset the cache (keys carry the note text, but
      // formatting-only edits keep it — a fresh map re-measures them)
    })()
  })

  let marks: { doc: PmNode; anchors: ReturnType<typeof noteAnchors> } | null = null
  /** the note marks in the text now, in its order */
  const noteMarks = (doc: PmNode) => {
    if (marks?.doc !== doc) marks = { doc, anchors: noteAnchors(doc) }
    return marks.anchors
  }

  const noteNo = $derived.by(() => {
    void [st.doc]
    return (kind: 'footnote' | 'endnote', id: string, index: number): number => {
      const { doc } = editor.state
      const at = noteMarks(doc).get(`${kind}:${id}`)
      const mark = at && doc.nodeAt(at.pos)
      return mark && mark.attrs.mark === null
        ? Number(mark.attrs.num)
        : (st.doc?.parsed.noteNumbers?.[`${kind}:${id}`] ?? index + 1)
    }
  })

  /** the notes of a kind in the order of their marks; as listed while one has no mark in the text */
  const notesInOrder = (kind: NoteKind): NoteInfo[] => {
    const list = panels[`${kind}s`]
    const anchors = noteMarks(editor.state.doc)
    const at = (note: NoteInfo) => anchors.get(`${kind}:${note.id}`)?.pos ?? -1
    return list.some((note) => at(note) < 0) ? list : [...list].sort((a, b) => at(a) - at(b))
  }

  /** the footnotes a block refers to: by the marks it draws now, a kept block's as read */
  const footnoteIdsOf = (docxIndex: number | undefined, el: HTMLElement | undefined): string[] => {
    const drawn = el ? footnoteMarks(el) : []
    if (drawn.length || (el && !el.hasAttribute('data-doc-protected')))
      return drawn.map((mark) => mark.dataset.noteRef!)
    const b = docxIndex === undefined ? undefined : blockByDocxIndex.get(docxIndex)
    return (b ? blockNoteScanRuns(b) : []).flatMap(({ noteRef }) =>
      noteRef?.kind === 'footnote' ? [noteRef.id] : [],
    )
  }

  /** a block's section; a block new since the file was read is in that of the one before it */
  const sectionSettingsOf = (docxIndex: number | undefined, el: HTMLElement | undefined) => {
    let index = docxIndex
    let before: Element | null | undefined = el
    while (index === undefined && (before = before?.previousElementSibling)) {
      const read = before.getAttribute('data-idx')
      if (read) index = Number(read)
    }
    return st.sections.find((s) => (index ?? 0) <= s.lastBlockIndex)?.settings ?? st.section
  }

  const footnoteBandsOf = $derived.by(() => {
    void [panels.footnotes, st.sections, st.section, noteRenderInfoOf, noteNo, blockByDocxIndex]
    return (
      docxIndex: number | undefined,
      el: HTMLElement | undefined,
    ): Array<{ heightPx: number }> => {
      if (panels.footnotes.length === 0) return []
      const ids = footnoteIdsOf(docxIndex, el)
      const sec = ids.length > 0 && sectionSettingsOf(docxIndex, el)
      if (!sec) return []
      // the once-per-page separator is charged by the pagination engine, not per block
      return ids.map((id) => {
        const index = panels.footnotes.findIndex((f) => f.id === id)
        const no = index < 0 ? 0 : noteNo('footnote', id, index)
        return { heightPx: noteRenderInfoOf(panels.footnotes[index], no, sec, 'footnote').height }
      })
    }
  })

  const gridPitchPt = $derived.by(() => {
    void [st.sections]
    return (() => docGridPitchPt(st.sections))()
  })

  const mixedGridPitchPt = $derived.by(() => {
    void [st.sections, gridPitchPt]
    return (() => {
      if (gridPitchPt != null) return null
      for (const s of st.sections) {
        const p = sectionGridPitchPt(s)
        if (p != null) return p
      }
      return null
    })()
  })

  const charSpacePt = $derived.by(() => {
    void [st.sections]
    return (() => docCharSpacePt(st.sections))()
  })

  const hfPhantom = $derived.by(() => {
    void [st.doc, st.pageColor]
    return (() => (st.doc && st.pageColor ? hfPhantomSpec(st.doc.parsed) : null))()
  })

  const singleHfPx = $derived.by(() => {
    void [st.section, hf.hfResolveAt, hfPhantom, st.titlePg, panels.hfMeasureEpoch]
    return ((): SectionHfHeights => {
      if (!st.section) return { headerPx: 0, footerPx: 0 }
      const contentW = twipsToPx(
        st.section.pageWidth - st.section.marginLeft - st.section.marginRight,
      )
      const h = hfLayoutResolved('header', hf.hfResolveAt(0, 'header', 'default'), hfPhantom)
      const f = hf.hfResolveAt(0, 'footer', 'default')
      const hFirst = hfLayoutResolved('header', hf.hfResolveAt(0, 'header', 'first'), hfPhantom)
      const fFirst = hf.hfResolveAt(0, 'footer', 'first')
      return {
        headerPx: hfReservedHeightPx(
          'header',
          h.value,
          contentW,
          h.images,
          hfHeaderGeom(st.section),
        ),
        footerPx: hfReservedHeightPx('footer', f.value, contentW, f.images),
        // live titlePg: the first page draws the live first-page variant (pageHfOf),
        // so its reserved heights track the live state, not the parsed parts
        ...(st.titlePg
          ? {
              firstHeaderPx: hfReservedHeightPx(
                'header',
                hFirst.value,
                contentW,
                hFirst.images,
                hfHeaderGeom(st.section),
              ),
              firstFooterPx: hfReservedHeightPx('footer', fFirst.value, contentW, fFirst.images),
            }
          : {}),
      }
      // hfMeasureEpoch: re-measure once the doc-scoped styles have committed
    })()
  })

  const effTopSingle = $derived(st.section ? effectiveTopPx(st.section, singleHfPx.headerPx) : 0)

  const effBottomSingle = $derived(
    st.section ? effectiveBottomPx(st.section, singleHfPx.footerPx) : 0,
  )

  const canvasSection = $derived(st.sections[0]?.settings ?? st.section)

  const canvasBox = $derived(canvasSection ? sectionPageBox(canvasSection) : null)

  // The canvas starts on page one, whose header can differ from later pages.
  const canvasTop = $derived(
    st.section
      ? canvasContentTopPx(st.sections, st.section, singleHfPx.firstHeaderPx ?? singleHfPx.headerPx)
      : 0,
  )

  const canvasBottom = $derived(
    canvasSection ? effectiveBottomPx(canvasSection, singleHfPx.footerPx) : 0,
  )

  const singleFirstContentH = $derived.by(() => {
    void [st.section, singleHfPx]
    return (() => {
      if (!st.section || singleHfPx.firstHeaderPx === undefined) return undefined
      return (
        twipsToPx(st.section.pageHeight) -
        effectiveTopPx(st.section, singleHfPx.firstHeaderPx) -
        effectiveBottomPx(st.section, singleHfPx.firstFooterPx ?? 0)
      )
    })()
  })

  const hfHeightsOf = $derived.by(() => {
    void [hf.hfState, hfPhantom, st.titlePg, panels.hfMeasureEpoch]
    return (secs: SectionInfo[]): SectionHfHeights[] => {
      // pending section breaks make `secs` differ from the saved list: resolve against them
      const liveState: HfSectionState = { ...hf.hfState, sections: secs }
      return secs.map((s, i) => {
        const set = s.settings
        const contentW = twipsToPx(set.pageWidth - set.marginLeft - set.marginRight)
        const strip = (kind: 'header' | 'footer', variant: HfView) =>
          hfLayoutResolved(kind, resolveHf(liveState, i, kind, variant), hfPhantom)
        const pick = (kind: 'header' | 'footer') => strip(kind, 'default').value
        const imagesOf = (kind: 'header' | 'footer') => strip(kind, 'default').images
        // titlePg first-page variant: the section's first page renders these
        // strips (pageHfOf), so its slice capacity must match. A lone section
        // draws the live first-page state, so its capacity tracks the toggle too.
        const firstOn = secs.length === 1 ? st.titlePg : s.titlePg
        const firstPart = (kind: 'header' | 'footer') => strip(kind, 'first').value
        const firstImagesOf = (kind: 'header' | 'footer') => strip(kind, 'first').images
        return {
          headerPx: hfReservedHeightPx(
            'header',
            pick('header'),
            contentW,
            imagesOf('header'),
            hfHeaderGeom(set),
          ),
          footerPx: hfReservedHeightPx('footer', pick('footer'), contentW, imagesOf('footer')),
          ...(firstOn
            ? {
                firstHeaderPx: hfReservedHeightPx(
                  'header',
                  firstPart('header'),
                  contentW,
                  firstImagesOf('header'),
                  hfHeaderGeom(set),
                ),
                firstFooterPx: hfReservedHeightPx(
                  'footer',
                  firstPart('footer'),
                  contentW,
                  firstImagesOf('footer'),
                ),
              }
            : {}),
        }
      })
    }
  })

  const defaultParaStyle = $derived.by(() => {
    void [st.doc]
    return (() =>
      st.doc
        ? [...st.doc.parsed.styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
        : undefined)()
  })

  const blockByDocxIndex = $derived.by(() => {
    void [st.doc]
    return (() => {
      const m = new Map<number, Block>()
      for (const b of st.doc?.parsed.blocks ?? [])
        if (b.docxIndex !== null && !m.has(b.docxIndex)) m.set(b.docxIndex, b)
      return m
    })()
  })

  const blockMetaOf = $derived.by(() => {
    void [st.doc, blockByDocxIndex, defaultParaStyle, footnoteBandsOf]
    return (docxIndex: number | undefined, el?: HTMLElement): BlockMeta | undefined => {
      const b = docxIndex === undefined ? undefined : blockByDocxIndex.get(docxIndex)
      // notes referenced inside cells reserve their page-bottom area like a
      // paragraph's: the slicer charges them to the rows holding the marks
      const fnBands = footnoteBandsOf(docxIndex, el)
      const fnExtra = fnBands.reduce((s, band) => s + band.heightPx, 0)
      const notes = fnExtra > 0 ? { footnoteExtraPx: fnExtra, footnoteBands: fnBands } : undefined
      if (!b) return notes
      if (b.type === 'table') {
        const styleKeepNext = (id: string) =>
          st.doc?.parsed.styles.get(id)?.display?.keepNext === true
        const xml = b.originalXml ?? ''
        const flagged =
          /tblHeader|cantSplit|keepNext|<w:trHeight\b/.test(xml) ||
          [...xml.matchAll(/<w:pStyle w:val="([^"]+)"/g)].some((m) => styleKeepNext(m[1]))
        const modern = (st.doc?.parsed.compatibilityMode ?? 0) >= 15
        const breakBefore = tableBreakBefore(b.table, (id) =>
          id ? st.doc?.parsed.styles.get(id)?.display : defaultParaStyle?.display,
        )
        if (!flagged && !notes && !modern && !breakBefore) return undefined
        return {
          ...(breakBefore ? { breakBefore: true } : {}),
          ...(flagged ? { tableRowFlags: tableRowFlags(xml, styleKeepNext) } : {}),
          ...(modern ? { modernTableHeaders: true } : {}),
          ...notes,
        }
      }
      const styleDisplay = (b.styleId ? st.doc?.parsed.styles.get(b.styleId) : defaultParaStyle)
        ?.display
      const flags = paraPaginationMeta(b.format, styleDisplay, b.type !== 'paragraph')
      return flags || notes ? { ...flags, ...notes } : undefined
    }
  })

  const pageFootnotesOf = $derived.by(() => {
    void [
      st.doc,
      blockByDocxIndex,
      panels.footnotes,
      st.sections,
      st.section,
      noteRenderInfoOf,
      noteNo,
    ]
    return (blocks: BlockBox[], slices: PageSlice[]): PageNoteItem[][] => {
      const out: PageNoteItem[][] = slices.map(() => [])
      if (!st.doc || panels.footnotes.length === 0 || !st.section) return out
      const noOf = new Map(panels.footnotes.map((f, i) => [f.id, noteNo('footnote', f.id, i)]))
      for (const b of blocks) {
        const ids = footnoteIdsOf(b.docxIndex, b.el)
        const sec = ids.length > 0 && sectionSettingsOf(b.docxIndex, b.el)
        if (!sec) continue
        const blockPage = pageAt(slices, b.top + 0.5) - 1
        for (let ri = 0; ri < ids.length; ri++) {
          const id = ids[ri]
          const fn = panels.footnotes.find((f) => f.id === id)
          if (!fn) continue
          // notes go to the page holding their reference line (a split
          // paragraph spreads its notes like Word); marker offsets were
          // resolved into noteBands (run order) by applyBlockMeta
          const band = b.noteBands?.length === ids.length ? b.noteBands[ri] : undefined
          const page = band
            ? pageAt(slices, b.top + (b.spaceBeforePx ?? 0) + band.offset + 0.5) - 1
            : blockPage
          const info = noteRenderInfoOf(fn, noOf.get(id) ?? 0, sec, 'footnote')
          out[page]?.push({
            no: noOf.get(id) ?? 0,
            id,
            text: fn.text,
            ...(fn.richParas ? { richParas: fn.richParas } : {}),
            ...(fn.noRefMark ? { noRefMark: true as const } : {}),
            height: info.height,
            spaceBeforePx: info.spaceBeforePx,
            spaceAfterPx: info.spaceAfterPx,
            lineHeightPx: info.lineHeightPx,
            fontSizePt: info.fontSizePt,
            ...(info.fontFamily ? { fontFamily: info.fontFamily } : {}),
            ...(info.indentLeftPx ? { indentLeftPx: info.indentLeftPx } : {}),
            ...(info.indentFirstLinePx ? { indentFirstLinePx: info.indentFirstLinePx } : {}),
          })
        }
      }
      return out
    }
  })

  const endnoteItems = $derived.by<PageNoteItem[]>(() => {
    void [panels.endnotes, st.sections, st.section, noteRenderInfoOf, noteNo]
    return (() => {
      if (!st.section || panels.endnotes.length === 0) return []
      const sec = st.sections[st.sections.length - 1]?.settings ?? st.section
      return notesInOrder('endnote').map((n, i) => {
        const no = noteNo('endnote', n.id, i)
        const info = noteRenderInfoOf(n, no, sec, 'endnote')
        return {
          no,
          id: n.id,
          text: n.text,
          ...(n.richParas ? { richParas: n.richParas } : {}),
          ...(n.noRefMark ? { noRefMark: true as const } : {}),
          height: info.height,
          spaceBeforePx: info.spaceBeforePx,
          spaceAfterPx: info.spaceAfterPx,
          lineHeightPx: info.lineHeightPx,
          fontSizePt: info.fontSizePt,
          ...(info.fontFamily ? { fontFamily: info.fontFamily } : {}),
          ...(info.indentLeftPx ? { indentLeftPx: info.indentLeftPx } : {}),
          ...(info.indentFirstLinePx ? { indentFirstLinePx: info.indentFirstLinePx } : {}),
        }
      })
    })()
  })

  // Every multi-column document lays out through the engine's column regions
  // (per-block width + translate decorations): one CSS multicol over the
  // whole flow balanced the columns across every page at once, so a
  // two-page document's column 1 ran past page 1's bottom (docs/spec/docs-columns.md)
  const colMode = $derived.by<'none' | 'mixed'>(() => {
    void [st.sections]
    return (() => (st.sections.some((s) => sectionColumns(s) > 1) ? 'mixed' : 'none'))()
  })

  const hasVAlign = $derived.by(() => {
    void [st.sections]
    return (() =>
      st.sections.some((s) => s.settings.vAlign === 'center' || s.settings.vAlign === 'bottom'))()
  })

  const hasVertical = $derived.by(() => {
    void [st.sections]
    return (() => st.sections.some((s) => sectionVertical(s.settings)))()
  })

  const measureSingleFlow = $derived.by(() => {
    void [colMode, hasVAlign, hasVertical, st.mirrorMargins, st.viewMode]
    return function run<T>(pm: HTMLElement, fn: () => T): T {
      if (
        (colMode === 'none' && !hasVAlign && !hasVertical && !st.mirrorMargins) ||
        st.viewMode !== 'print'
      )
        return fn()
      pm.classList.add('measuring-columns')
      try {
        return fn()
      } finally {
        pm.classList.remove('measuring-columns')
      }
    }
  })

  // the slicing geometry of the view: columns only in print layout, the document's
  // footnote separator line and its moved paragraph marks (docs-word-fidelity.md, 4 and 5)
  const colGeomsFor = $derived.by(() => {
    void [colMode, st.viewMode, st.doc, st.section, blockByDocxIndex]
    return (geoms: SectionGeom[], sections: SectionInfo[]): SectionGeom[] => {
      const sepPx = st.doc ? noteSeparatorPx(st.doc.parsed, st.section?.docGrid) : undefined
      if (sepPx !== undefined) for (const g of geoms) g.noteSepPx = sepPx
      if (st.doc?.parsed.splitPgBreakAndParaMark)
        markPagesBefore(geoms, sections, (i) => blockByDocxIndex.get(i)?.originalXml ?? undefined)
      if (colMode !== 'none' && st.viewMode === 'print') return geoms
      for (const g of geoms) if (g.cols) g.cols = undefined
      return geoms
    }
  })

  const headingPages = $derived.by(() => {
    void [
      editor,
      st.section,
      st.sections,
      panels.delSectBreaks,
      st.zoom,
      blockMetaOf,
      canvasTop,
      effTopSingle,
      effBottomSingle,
      singleFirstContentH,
      hfHeightsOf,
      measureSingleFlow,
      colGeomsFor,
    ]
    return (): number[] | null => {
      if (!editor || !st.section) return null
      const pm = options.root()?.querySelector('.editor-scroll .ProseMirror') as HTMLElement | null
      if (!pm) return null
      const factor = st.zoom / 100
      const { mBlocks, slices, secs } = measureSingleFlow(pm, () => {
        const origin = pm.getBoundingClientRect().top + canvasTop * factor
        const { blocks, totalHeight, sectBreaks } = measureBlocks(pm, origin, factor)
        const live = liveSections(st.sections, blocks, sectBreaks, panels.delSectBreaks)
        let s: PageSlice[]
        // same row-split mode as the canvas pass, or TOC page numbers drift
        const splitOut: SliceOutputs = { rowSplits: [] }
        if (live.length > 0) {
          assignSections(blocks, live)
          s = sliceWithLineSplit(
            blocks,
            colGeomsFor(sectionGeoms(live, hfHeightsOf(live)), live),
            totalHeight,
            factor,
            blockMetaOf,
            splitOut,
          )
        } else {
          const contentH = twipsToPx(st.section!.pageHeight) - effTopSingle - effBottomSingle
          s = sliceWithLineSplit(
            blocks,
            [
              {
                contentHeight: contentH,
                forceBreak: false,
                ...(singleFirstContentH !== undefined
                  ? { firstContentHeight: singleFirstContentH }
                  : {}),
              },
            ],
            totalHeight,
            factor,
            blockMetaOf,
            splitOut,
          )
        }
        return { mBlocks: blocks, slices: s, secs: live }
      })
      // same page-number algorithm as the footer path (w:pgNumType start offsets apply to single-section docs too)
      const nums = secs.length > 0 ? pageNumbers(slices, secs) : slices.map((_, i) => i + 1)
      const byEl = new Map(mBlocks.filter((b) => b.el).map((b) => [b.el as HTMLElement, b.top]))
      const pages: number[] = []
      for (const h of collectHeadings(editor.state.doc, editor.storage.listNumbering?.styles)) {
        const dom = editor.view.nodeDOM(h.pos) as HTMLElement | null
        const top = dom ? byEl.get(dom) : undefined
        const idx = top === undefined ? 1 : pageAt(slices, top + 1)
        pages.push(nums[Math.min(Math.max(idx, 1), nums.length) - 1] ?? idx)
      }
      return pages
    }
  })

  const paginationContext = $derived.by<PaginationContext>(() => {
    void [
      // page widgets carry UI text (the footnote tooltip)
      st.lang,
      st.doc,
      st.section,
      st.sections,
      st.zoom,
      editor,
      st.viewMode,
      st.readMode,
      blockMetaOf,
      pageFootnotesOf,
      endnoteItems,
      actions.editNote,
      canvasTop,
      effTopSingle,
      effBottomSingle,
      singleFirstContentH,
      singleHfPx,
      hfHeightsOf,
      measureSingleFlow,
      colGeomsFor,
      st.header,
      st.footer,
      st.hfVariants,
      st.titlePg,
      st.evenOddHf,
      st.mirrorMargins,
      hf.hfState,
      hf.hfSections,
      hf.hfResolveAt,
      panels.comments,
      // display-mode toggles reflow the text (No Markup hides deletions) and gate
      // the change bars, but dispatch no doc change: remeasure must follow them
      panels.revisionDisplay,
      panels.delSectBreaks,
      panels.pendingWatermarkImage,
      colMode,
      hasVertical,
      panels.watermarkDirty,
    ]
    return untrack(() => {
      return {
        scroller: scrollContainerRef.current,
        doc: st.doc,
        section: st.section,
        setPageInfo,
        setLastPageNo,
        pageLayoutRef,
        zoom: st.zoom,
        canvasTop,
        sections: st.sections,
        effTopSingle,
        effBottomSingle,
        editor,
        viewMode: st.viewMode,
        hasVertical,
        measureSingleFlow,
        delSectBreaks: panels.delSectBreaks,
        endnoteItems,
        hfHeightsOf,
        colGeomsFor,
        blockMetaOf,
        singleFirstContentH,
        mirrorMargins: st.mirrorMargins,
        locateCaretPageRef,
        dirtyRef,
        readMode: st.readMode,
        pageFootnotesOf,
        hfSections: hf.hfSections,
        hfResolveAt: hf.hfResolveAt,
        pendingWatermarkImage: panels.pendingWatermarkImage,
        watermarkDirty: panels.watermarkDirty,
        titlePg: st.titlePg,
        evenOddHf: st.evenOddHf,
        singleHfPx,
        colMode,
        editNote: actions.editNote,
        comments: panels.comments,
        marginHandlersRef: late.marginHandlersRef,
        setEndnotesAreaTop,
        setFootnotesArea,
        setGapNoteIds,
        setHfMeasureEpoch,
        setLayoutFields,
      }
    })
  })

  /** the measured block of the caret, and its element now */
  const caretBlock = () => {
    const { $head: head } = editor.state.selection
    const el = editor.view.nodeDOM(head.depth > 0 ? head.before(1) : head.pos)
    if (!(el instanceof HTMLElement)) return null
    // a fresh layout decoration redraws the node, so the measured element may be
    // the block's previous DOM: fall back to its data-idx identity
    const { idx } = el.dataset
    const block = pageLayoutRef.current?.blocks.find(
      (b) => b.el === el || (idx !== undefined && String(b.docxIndex) === idx),
    )
    return block ? { block, el } : null
  }

  /** the section and the kind of the header and footer on the page of the caret */
  const caretHf = (): { section: number; variant: HfView; pageIdx?: number } => {
    const layout = pageLayoutRef.current
    const at = caretBlock()
    if (!layout || !at) {
      const active = st.sections[st.activeSection]?.lastBlockIndex
      const section = hf.hfSections.findIndex((s) => s.lastBlockIndex === active)
      return { section: Math.max(0, section), variant: 'default' }
    }
    const { slices } = layout
    const sections = layout.sections as SectionInfo[]
    let top = at.el.getBoundingClientRect().top
    try {
      top = editor.view.coordsAtPos(editor.state.selection.head).top
    } catch {
      // an object without a caret position: its top
    }
    const [offset] = offsetsInBlock(at.el, [top], st.zoom / 100)
    const pageIdx = pageAt(slices, at.block.top + (at.block.spaceBeforePx ?? 0) + offset! + 1) - 1
    const { section } = slices[pageIdx]!
    const titlePg = sections.length > 1 ? sections[section]?.titlePg : st.titlePg
    const first = sectionFirstPages(slices)[pageIdx]!
    const pageNo = pageNumbers(slices, sections)[pageIdx]!
    return { section, variant: hfVariantOf(titlePg, first, st.evenOddHf, pageNo), pageIdx }
  }

  $effect(() => {
    void [editor, st.sections, st.mirrorMargins]
    return untrack(() => {
      if (!editor || st.sections.length === 0) {
        setActiveSection(0)
        return
      }
      const locateSection = () => {
        const { $head: headPosition } = editor.state.selection
        const topIndex = headPosition.depth > 0 ? headPosition.index(0) : 0
        setActiveSection(sectionIndexAtBlock(editor.state.doc, st.sections, topIndex))
        if (!st.mirrorMargins) return
        const layout = pageLayoutRef.current
        const at = caretBlock()
        setCaretPageNo(
          at && layout
            ? (pageNumbers(layout.slices, layout.sections as SectionInfo[])[
                pageAt(layout.slices, at.block.top + 1) - 1
              ] ?? 1)
            : 1,
        )
      }
      locateCaretPageRef.current = locateSection
      locateSection()
      editor.on('selectionUpdate', locateSection)
      return () => {
        editor.off('selectionUpdate', locateSection)
      }
    })
  })

  return {
    get fitZoomFor() {
      return fitZoomFor
    },
    get zoomFit() {
      return zoomFit
    },
    get noteNo() {
      return noteNo
    },
    notesInOrder,
    caretHf,
    get gridPitchPt() {
      return gridPitchPt
    },
    get mixedGridPitchPt() {
      return mixedGridPitchPt
    },
    get charSpacePt() {
      return charSpacePt
    },
    get hfPhantom() {
      return hfPhantom
    },
    get canvasSection() {
      return canvasSection
    },
    get canvasBox() {
      return canvasBox
    },
    get canvasTop() {
      return canvasTop
    },
    get canvasBottom() {
      return canvasBottom
    },
    get blockMetaOf() {
      return blockMetaOf
    },
    get pageFootnotesOf() {
      return pageFootnotesOf
    },
    get endnoteItems() {
      return endnoteItems
    },
    get colMode() {
      return colMode
    },
    get headingPages() {
      return headingPages
    },
    get paginationContext() {
      return paginationContext
    },
  }
}

export type DocumentLayout = ReturnType<typeof createDocumentLayout>
