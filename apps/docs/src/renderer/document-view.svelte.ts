// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { untrack } from 'svelte'
import { type SectionSettings } from '@gladoffice/docx-engine'
import { paperWidthPx, pageLeftPx, sectionPageBox } from '@gladoffice/docs-core/pagination'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { twipsToPx } from './units'
import { pagePictureVars } from './page-picture-vars'
import type { DocumentState } from './document-state.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentHf } from './document-hf.svelte'
import type { DocumentLayout } from './document-layout.svelte'
import type { DocumentStylesAgent } from './document-styles-agent.svelte'
import type { createDocumentRibbonActions } from './document-ribbon-actions.svelte'
type CSSProperties = Record<string, string | number | undefined>

/**
 * The controller's last part (createDocumentController): undo/redo state, the paper,
 * edge header/footer and ruler geometry, the zoom classes, and the agent and ribbon
 * members the controller forwards. Its members come last in the controller object.
 */
export function createDocumentView(
  st: DocumentState,
  panels: DocumentPanels,
  ed: DocumentEditor,
  hf: DocumentHf,
  layout: DocumentLayout,
  agent: DocumentStylesAgent,
  ribbon: ReturnType<typeof createDocumentRibbonActions>,
) {
  const { setDocVersion } = st
  const { editor } = ed
  const {
    queueAdd,
    queueUpdate,
    queueRemove,
    queueClear,
    queueConsume,
    setAgentLauncher,
    launchAgent,
    askSendNow,
    agentStores,
  } = agent

  const hasDoc = $derived(!!st.doc)

  let histState = $state.raw({ canUndo: false, canRedo: false })
  const setHistState = (
    value: typeof histState | ((previous: typeof histState) => typeof histState),
  ): void => {
    histState =
      typeof value === 'function'
        ? (value as (previous: typeof histState) => typeof histState)(histState)
        : value
  }

  $effect(() => {
    void [editor, st.doc?.parsed]
    return untrack(() => {
      if (!editor) return
      const refresh = ({ transaction }: { transaction?: { docChanged: boolean } } = {}) => {
        setHistState({ canUndo: editor.can().undo(), canRedo: editor.can().redo() })
        if (transaction?.docChanged) setDocVersion((v) => v + 1)
      }
      refresh()
      editor.on('transaction', refresh)
      return () => {
        editor.off('transaction', refresh)
      }
    })
  })

  const paperW = $derived(layout.canvasBox ? paperWidthPx(hf.hfSections, layout.canvasSection) : 0)

  const pageLeftOf = (set: SectionSettings) => pageLeftPx(set, paperW)

  const mixedPaper = $derived(
    st.viewMode === 'print' &&
      !st.readMode &&
      hf.hfSections.some((s) => pageLeftOf(s.settings) > 0.5),
  )

  const lastSection = $derived(hf.hfSections[hf.hfSections.length - 1]?.settings ?? st.section)

  const lastBox = $derived(lastSection ? sectionPageBox(lastSection) : null)

  const firstPageMargins = $derived(
    layout.canvasSection
      ? pageMargins(layout.canvasSection, hf.hfSections[0]?.pageNumberStart ?? 1, st.mirrorMargins)
      : null,
  )

  const lastPageMargins = $derived(
    lastSection ? pageMargins(lastSection, st.lastPageNo?.num ?? 1, st.mirrorMargins) : null,
  )

  const edgeFooterStyle = $derived(
    lastBox &&
      layout.canvasBox &&
      lastPageMargins &&
      (paperW - lastBox.width > 0.5 ||
        Math.abs(lastBox.contentWidth - layout.canvasBox.contentWidth) > 0.5 ||
        st.mirrorMargins)
      ? {
          width: `${lastBox.contentWidth}px`,
          left: `${pageLeftOf(lastSection!) + twipsToPx(lastPageMargins.left)}px`,
          transform: 'none',
          bottom: `${lastBox.footerDist}px`,
        }
      : undefined,
  )

  const edgeHeaderStyle = $derived(
    layout.canvasBox &&
      layout.canvasSection &&
      firstPageMargins &&
      (paperW - layout.canvasBox.width > 0.5 || st.mirrorMargins)
      ? {
          width: `${layout.canvasBox.contentWidth}px`,
          left: `${pageLeftOf(layout.canvasSection) + twipsToPx(firstPageMargins.left)}px`,
          transform: 'none',
        }
      : undefined,
  )

  const rulerBase = $derived(panels.caretSection)

  const rulerSwap = $derived(st.mirrorMargins && st.caretPageNo % 2 === 0)

  const rulerSection = $derived(
    rulerBase && rulerSwap
      ? { ...rulerBase, marginLeft: rulerBase.marginRight, marginRight: rulerBase.marginLeft }
      : rulerBase,
  )

  // saving a page colour writes it in place of the picture
  const pagePicture = $derived(st.pageColorDirty ? undefined : st.doc?.parsed.pagePicture)

  const docZoomStyle = $derived({
    zoom: st.zoom / 100,
    '--page-w': layout.canvasBox ? `${paperW}px` : undefined,
    '--page-h': layout.canvasBox ? `${layout.canvasBox.height}px` : undefined,
    '--section-content-w': layout.canvasBox ? `${layout.canvasBox.contentWidth}px` : undefined,
    '--page-pad': layout.canvasSection
      ? `${layout.canvasTop}px ${twipsToPx(layout.canvasSection.marginRight)}px ${layout.canvasBottom}px ${twipsToPx(layout.canvasSection.marginLeft)}px`
      : undefined,
    '--header-dist': layout.canvasBox ? `${layout.canvasBox.headerDist}px` : undefined,
    '--footer-dist': layout.canvasBox ? `${layout.canvasBox.footerDist}px` : undefined,
    '--page-bg': st.pageColor ? `#${st.pageColor}` : undefined,
    ...pagePictureVars(pagePicture),
    // end-of-document footnote area sits on the last page's sheet
    '--last-page-w': mixedPaper && lastBox ? `${lastBox.width}px` : undefined,
    '--last-page-x': mixedPaper && lastSection ? `${pageLeftOf(lastSection)}px` : undefined,
  } as CSSProperties)

  const workspaceClass = $derived(
    [
      'workspace',
      st.darkPage && !st.pageColor ? 'page-dark' : '',
      st.darkPage && !st.themeDark ? 'workspace-dark' : '',
    ]
      .filter(Boolean)
      .join(' '),
  )

  const docZoomClass = $derived(
    [
      'doc-zoom',
      st.showMarks ? 'show-marks' : '',
      `view-${st.viewMode}`,
      st.showGrid ? 'show-grid' : '',
      panels.tableGridlines ? 'show-table-gridlines' : '',
    ].join(' '),
  )

  return {
    get pagePicture() {
      return pagePicture
    },
    get formatState() {
      return agent.formatState
    },
    get ribbonStyles() {
      return agent.ribbonStyles
    },
    get getQueueItem() {
      return agent.getQueueItem
    },
    get queueAdd() {
      return queueAdd
    },
    get queueUpdate() {
      return queueUpdate
    },
    get queueRemove() {
      return queueRemove
    },
    get queueClear() {
      return queueClear
    },
    get queueConsume() {
      return queueConsume
    },
    get askSendNow() {
      return askSendNow
    },
    get launchAgent() {
      return launchAgent
    },
    get setAgentLauncher() {
      return setAgentLauncher
    },
    edits: st.host.edits,
    get agentStores() {
      return agentStores
    },
    get upsertStyleDef() {
      return agent.upsertStyleDef
    },
    get ribbonActions() {
      return ribbon.ribbonActions
    },
    get closeCommentsPanel() {
      return ribbon.closeCommentsPanel
    },
    get hasDoc() {
      return hasDoc
    },
    get histState() {
      return histState
    },
    get paperW() {
      return paperW
    },
    get mixedPaper() {
      return mixedPaper
    },
    get lastSection() {
      return lastSection
    },
    get lastBox() {
      return lastBox
    },
    get firstPageMargins() {
      return firstPageMargins
    },
    get lastPageMargins() {
      return lastPageMargins
    },
    get edgeFooterStyle() {
      return edgeFooterStyle
    },
    get edgeHeaderStyle() {
      return edgeHeaderStyle
    },
    get rulerSwap() {
      return rulerSwap
    },
    get rulerSection() {
      return rulerSection
    },
    get docZoomStyle() {
      return docZoomStyle
    },
    get workspaceClass() {
      return workspaceClass
    },
    get docZoomClass() {
      return docZoomClass
    },
  }
}

export type DocumentView = ReturnType<typeof createDocumentView>
