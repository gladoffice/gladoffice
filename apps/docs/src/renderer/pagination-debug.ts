// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// window.__pageDebug: a read-only snapshot of a pagination pass for real-device
// troubleshooting (moved out of mountPagination's remeasure pass, pagination-controller.ts).
import type { SectionInfo } from '@gladoffice/docx-engine'
import {
  sectionColumns,
  sectionGeoms,
  type BlockBox,
  type ColumnBlockPlacement,
  type PageSlice,
  type SectionHfHeights,
} from '@gladoffice/docs-core/pagination'

/** The pass's values the snapshot shows. */
export interface PageDebugInput {
  slices: PageSlice[]
  fastPasses: number
  fastReject: string
  resumePasses: number
  resumeReject: string
  resumePage: number
  resumeDiag: Record<string, unknown>
  colMode: 'none' | 'mixed'
  retrigger: string[]
  followUps: number
  colSpecs: ColumnBlockPlacement[]
  secList: SectionInfo[] | null
  hfHs: SectionHfHeights[] | null
  blocks: BlockBox[]
  tStart: number
  tMeasure: number
  tSlice: number
  sliceIters: number
  sliceSplit: string
  tCommit: number | undefined
  syncMs: Array<[string, number]>
  tGapsBuild: number | undefined
  tSetGaps: number | undefined
}

/** Publish the pass snapshot as window.__pageDebug. */
export function publishPageDebug(input: PageDebugInput): void {
  const {
    slices,
    fastPasses,
    fastReject,
    resumePasses,
    resumeReject,
    resumePage,
    resumeDiag,
    colMode,
    retrigger,
    followUps,
    colSpecs,
    secList,
    hfHs,
    blocks,
    tStart,
    tMeasure,
    tSlice,
    sliceIters,
    sliceSplit,
    tCommit,
    syncMs,
    tGapsBuild,
    tSetGaps,
  } = input
  // for real-device verification/troubleshooting: current slices and block geometry (read-only snapshot, no functional dependency)
  ;(window as unknown as Record<string, unknown>).__pageDebug = {
    slices,
    fastPasses,
    fastReject,
    resumePasses,
    resumeReject,
    resumePage,
    resumeDiag,
    colMode,
    retrigger,
    followUps,
    colSpecs: colSpecs.map((s) => ({
      w: s.widthPx === undefined ? null : Math.round(s.widthPx),
      dx: Math.round(s.dx),
      dy: Math.round(s.dy),
      cls: s.el.className.slice(0, 30),
    })),
    secs: secList?.map((s, i) => ({
      startType: s.startType,
      cols: sectionColumns(s),
      first: s.firstBlockIndex,
      last: s.lastBlockIndex,
      contentH: hfHs ? Math.round(sectionGeoms(secList, hfHs)[i]?.contentHeight ?? -1) : undefined,
    })),
    blocks: blocks.map((b) => ({
      top: b.top,
      height: b.height,
      docxIndex: b.docxIndex,
      section: b.section,
      empty: b.emptyPara,
      nLines: b.lineBoxes?.length,
      oversize: b.oversizeLineH,
    })),
    tableRows: blocks
      .filter((b) => b.tableRows)
      .map((b) => ({
        top: b.top,
        rows: b.tableRows!.map((r) => ({
          h: Math.round(r.height),
          cb: r.contentBottom === undefined ? null : Math.round(r.contentBottom),
          cuts: r.cutYs?.map((c) => Math.round(c)) ?? null,
        })),
      })),
    remeasureMs: performance.now() - tStart,
    measureMs: tMeasure,
    sliceMs: tSlice,
    sliceIters,
    sliceSplit,
    commitMs: tCommit,
    syncMs,
    gapsBuildMs: tGapsBuild,
    setGapsMs: tSetGaps,
  }
}
