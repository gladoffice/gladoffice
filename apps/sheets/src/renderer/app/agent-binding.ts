// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Dispatch, SetStateAction, RefObject } from 'react'
import type { SheetsAgentOptions } from '../ai/shared-agent'
import type { SheetsAgentBinding } from '../ai/shared-agent-binding'
import type { UniverRuntime, LazyWorkbookState, ActiveWorkbook } from '../univer-state'
import type { OpExecutorContext } from '../op-executor'
import type { PlanContext } from '../plan-operations'
import type { FrozenSelection } from '../ai/tools'
import type { WorkbookReadContext } from '../ai/workbook-readers'
import type { DocInfoAccess } from '@gladoffice/ooxml-repair/doc-info-op'

interface SheetsAgentDeps {
  readonly agentBinding: SheetsAgentBinding | undefined
  readonly planContext: () => PlanContext
  readonly readContext: () => WorkbookReadContext
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly aiScopeDismissedRef: RefObject<boolean>
  readonly aiScopeRef: RefObject<FrozenSelection | null>
  readonly editingCellRef: RefObject<boolean>
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly opExecutorContext: (
    runtime: UniverRuntime,
    workbook: ActiveWorkbook,
    state: LazyWorkbookState,
  ) => OpExecutorContext
  readonly handleAiCitationRef: RefObject<(href: string) => void>
  /** File › Document properties' Info, as the dialog reads and stores it (the bridge's) */
  readonly docInfo?: () => DocInfoAccess | undefined
  /** The workbook's texts for a translation, as the Translate document dialog reads them */
  readonly captureTexts?: SheetsAgentOptions['captureTexts']
}

/// Registers the Sheets surface with the shell agent dock and routes citation links to
/// the grid; the cleanup unregisters both.
export function registerSheetsAgent(deps: SheetsAgentDeps): (() => void) | undefined {
  const {
    agentBinding,
    planContext,
    readContext,
    setMessage,
    aiScopeDismissedRef,
    aiScopeRef,
    editingCellRef,
    univerRef,
    lazyWorkbookRef,
    opExecutorContext,
    handleAiCitationRef,
    docInfo,
    captureTexts,
  } = deps
  if (!agentBinding) return
  const openWorkbookFiles = window.desktopApi?.openWorkbookFilesForMerge
  const readAttachment = agentBinding.host?.readAttachment
  agentBinding.register(async () => {
    const { createSheetsAgentSurface, createSheetsSkillDeps } = await import('../ai/app-agent')
    return createSheetsAgentSurface({
      edits: agentBinding.edits,
      // merge_attached_workbooks: dock attachments open as merge sources.
      ...(openWorkbookFiles
        ? { openForMerge: (files) => openWorkbookFiles.call(window.desktopApi, files) }
        : {}),
      ...(readAttachment
        ? { readAttachment: (request) => readAttachment.call(agentBinding.host, request) }
        : {}),
      ...(agentBinding.openNew ? { openNew: agentBinding.openNew } : {}),
      ...(docInfo ? { info: docInfo } : {}),
      ...(captureTexts ? { captureTexts } : {}),
      planContext,
      readers: () => createSheetsSkillDeps(readContext(), planContext(), setMessage),
      selection: () => (aiScopeDismissedRef.current ? null : aiScopeRef.current),
      canStart: () => !editingCellRef.current,
      executorContext: () => {
        const runtime = univerRef.current
        const state = lazyWorkbookRef.current
        const workbook = runtime?.univerAPI.getActiveWorkbook()
        return runtime && state && workbook ? opExecutorContext(runtime, workbook, state) : null
      },
    })
  })
  // Citation links in dock answers select the cited range like the Name Box.
  agentBinding.setNavigator((href) => handleAiCitationRef.current(href))
  return () => {
    agentBinding.setNavigator(null)
    agentBinding.register(null)
  }
}
