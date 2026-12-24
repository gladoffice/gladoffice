// SPDX-License-Identifier: Apache-2.0
/**
 * The Sheets agent surface (docs/spec/sheets-agent.md): the shared helper around the
 * existing workbook tools, DSL plans and Univer executor. Each editing tool call is
 * one native undo batch; "Undo run" replays the editor's own undo for the run's
 * batches while they are still the newest entries of the workbook's history.
 */
import { IUndoRedoService, IUniverInstanceService, type IUndoRedoItem } from '@univerjs/core'
import { z } from 'zod'
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type {
  AgentHostPort,
  AgentToolCapability,
  AgentToolDef,
  EditorContext,
  Reply,
  ToolExecution,
  UndoStatus,
} from '@gladoffice/platform'
import {
  AgentSurfaceError,
  changedSteps,
  changedValues,
  createAgentSurface,
  SAVE_THROUGH_WORKSPACE,
  type AgentSurfaceRun,
  type HostedAgentSurface,
} from '@gladoffice/platform/agent-surface'
import type { ApplyOutcome, ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { proposeOperations, type PlanContext } from '../plan-operations'
import { applyChangePlan, precheckStructuralDeletes, type OpExecutorContext } from '../op-executor'
import { planStillMatches } from '../lazy-plan'
import { cellValueBounds, lazyWorkbookCellReader, measureImage } from '../univer-sync'
import { journalSize } from '../edit-journal'
import { csvSheetById, serializeActiveSheetCsv } from '../csv-export'
import { mergeAttachedWorkbooks } from '../merge-workbooks'
import type { LazyWorkbookState } from '../univer-state'
import type { WorkbookFile } from '../../shared/desktop-api'
import {
  buildWorkbookContext,
  executeWorkbookTool,
  WORKBOOK_TOOLS,
  type FrozenSelection,
  type SheetsSkillDeps,
} from './tools'
import { destructiveOperations } from './destructive'
import { verifySheetsResponse } from './response-verify'
import { SHEETS_RENDER, renderSheet } from './render'
import { attachmentImagePaths, readAttachmentImages } from './attachment-images'
import { boundsToA1 } from './selection-scope'
import { t } from '../i18n/locale'
import { sheetOperationsForEngine } from './op-aliases'
import {
  docInfoContextLines,
  hasDocInfoOp,
  runDocInfoOps,
  type DocInfoAccess,
} from '@gladoffice/ooxml-repair/doc-info-op'
import basePrompt from './prompts/base.md?raw'

/** The workbook guidance (prompts/base.md) and the dock's own limits. */
const PROMPT = `${basePrompt.trim()}

# This editor
- ${SAVE_THROUGH_WORKSPACE} Never rename files or fetch remote images. Only create_document, when listed, creates a new unsaved CSV document of one sheet.`
/** Unsaved CSV through EditorContext.openNew, never the file system. */
const OUTPUT_TOOL: AgentToolDef = {
  name: 'create_document',
  description:
    "Create a NEW unsaved CSV document from ONE worksheet of this workbook and open it in a background tab. The current workbook is not modified and nothing is saved; the user decides whether to save it. Pass sheetId (id from get_workbook_context; defaults to the active sheet). The document holds the sheet's current displayed values (formula results; no formulas or formatting). title names the document (defaults to the sheet name). Only type 'csv' is available.",
  inputSchema: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['csv'], description: "document type (only 'csv')" },
      sheetId: {
        type: 'string',
        description: 'the worksheet to copy; defaults to the active sheet',
      },
      title: { type: 'string', description: 'document name without extension' },
    },
    required: [],
  },
}
/** Spreadsheet attachments the merge accepts (the old panel's merge-skill set). */
const SPREADSHEET_EXTENSIONS = ['xlsx', 'xlsm', 'xls', 'csv', 'tsv']
const MERGE_PROMPT = `## Merging attached spreadsheets
When the user attaches spreadsheet files (xlsx/xlsm/xls/csv/tsv) and asks to merge, combine, consolidate, or process them together:
- Call merge_attached_workbooks FIRST. It imports every sheet of the chosen attachments into the current workbook engine-side (fast, exact) and reports the new sheet names. Never reconstruct spreadsheet contents from read_attachment text for merging; that path is lossy and slow.
- Afterwards the data IS in the current workbook: use get_workbook_context / read_range / aggregate_range on the reported sheets, and create_document to emit new files if the user wants separate outputs.
- Formulas in the sources arrive as their computed values.`
/** The old panel's merge_attached_workbooks, now on the dock path (docs/spec/sheets-agent.md). */
const MERGE_TOOL: AgentToolDef = {
  name: 'merge_attached_workbooks',
  description:
    'Import every sheet of the attached spreadsheet files (xlsx/xlsm/xls/csv/tsv) into the current workbook, engine-side. ' +
    'Returns the created sheet names. Use this before analyzing or restructuring attached spreadsheet data; ' +
    'never rebuild attachment contents cell-by-cell from text.',
  inputSchema: {
    type: 'object',
    properties: {
      indexes: {
        type: 'array',
        items: { type: 'integer' },
        description:
          'Attachment indexes to merge (0-based, from the attachment list). Omit to merge every spreadsheet attachment.',
      },
    },
    required: [],
  },
}

export interface SheetsAgentOptions {
  planContext(): PlanContext
  executorContext(): OpExecutorContext | null
  readers(): SheetsSkillDeps
  /** The App's frozen AI scope (the selection), or null. */
  selection(): FrozenSelection | null
  /** False while the in-cell editor or a save is running. */
  canStart?(): boolean
  /** Opens attached spreadsheet bytes as secondary merge sources (web bridge). */
  openForMerge?(files: { name: string; bytes: Uint8Array }[]): Promise<WorkbookFile[] | null>
  /** Run attachment bytes from the shell (merge_attached_workbooks). */
  readAttachment?: AgentHostPort['readAttachment']
  /** Opens an unsaved document in a new tab (create_document). */
  openNew?: EditorContext['openNew']
  /** File › Document properties' Info, the bridge's (docs/spec/document-info.md, Agents) */
  info?(): DocInfoAccess | undefined
}
/** One run's native undo batches on one workbook. */
interface RunEdits {
  state: LazyWorkbookState
  sheetId: string
  items: IUndoRedoItem[]
}

const landedIn = (edits: RunEdits) => (step: IUndoRedoItem | null) =>
  void (step && edits.items.push(step))

/** Univer's undo stack of a workbook; the shared AI path read it before too. */
function undoStack(ctx: OpExecutorContext): IUndoRedoItem[] {
  const service = ctx.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
    _undoStacks?: Map<string, IUndoRedoItem[]>
  }
  return service._undoStacks?.get(ctx.workbook.getId()) ?? []
}

/** Where a step of the history wrote: its sheets, ranges and a range's first text, in order. */
function placeOf({ workbook }: OpExecutorContext, { redoMutations }: IUndoRedoItem): string {
  const places = redoMutations.map(({ id, params }) => {
    const words = [id.split('.').at(-1)]
    JSON.stringify(params, (key, value) => {
      if (key === 'subUnitId' || key === 'sheetId')
        words.push(workbook.getSheetBySheetId(value)?.getSheetName())
      const area = value?.startRow === undefined ? cellValueBounds(value) : value
      if (!area) return value
      const text = String(value[area.startRow]?.[area.startColumn]?.v ?? '')
      words.push(boundsToA1(area), text.slice(0, 80))
    })
    return words.filter(Boolean).join(' ')
  })
  return [...new Set(places)].join('; ')
}

export function createSheetsAgentSurface(
  options: SheetsAgentOptions,
): HostedAgentSurface<FrozenSelection> {
  const runs = new Map<string, RunEdits>()
  const context = (): OpExecutorContext => {
    const ctx = options.executorContext()
    if (!ctx) throw new AgentSurfaceError('stale', 'The workbook is unavailable.')
    return ctx
  }
  const editable = () => !!options.executorContext() && (options.canStart?.() ?? true)
  const merging = () => !!options.readAttachment && !!options.openForMerge
  const readers = (selection: FrozenSelection | null, sheetId?: string): SheetsSkillDeps => {
    const deps = options.readers()
    const active = sheetId ?? selection?.sheetId ?? deps.getActiveSheetInfo().sheetId
    return {
      ...deps,
      getActiveSheetInfo() {
        const info = deps.getActiveSheetInfo(),
          sheet = info.sheets.find((entry) => entry.id === active)
        return {
          ...info,
          sheetId: active,
          sheetName: sheet?.name ?? info.sheetName,
          selection: selection ? `${selection.sheetId}!${selection.a1}` : undefined,
          selectionFrozen: true,
          ...(selection?.columns ? { selectionColumns: selection.columns } : {}),
        }
      },
      readCells: (addresses, id) => deps.readCells(addresses, id ?? active),
      readFormats: (addresses, id) => deps.readFormats(addresses, id ?? active),
      readSheetFeatures: (id) => deps.readSheetFeatures(id ?? active),
      ensureRangeLoaded: (range, id) => deps.ensureRangeLoaded?.(range, id ?? active) ?? true,
      aggregateRange: async (id, range, where) =>
        deps.aggregateRange?.(id ?? active, range, where) ?? {
          ok: false,
          error: 'Range aggregation is unavailable',
        },
      tracePrecedents: (id, address) => deps.tracePrecedents(id ?? active, address),
      traceDependents: (id, address) => deps.traceDependents(id ?? active, address),
      selectRange: (id, bounds) => deps.selectRange(id ?? active, bounds),
      proposeOperations: () => ({ ok: false, error: 'Inspection is read-only' }),
    }
  }
  /** The run's edits; the first call fixes the workbook and the sheet it works on. */
  const editsOf = (run: AgentSurfaceRun<FrozenSelection>): RunEdits => {
    const ctx = context()
    let edits = runs.get(run.id)
    if (!edits) {
      edits = {
        state: ctx.state,
        sheetId: run.selection?.sheetId ?? options.readers().getActiveSheetInfo().sheetId,
        items: [],
      }
      runs.set(run.id, edits)
    }
    if (edits.state !== ctx.state)
      throw new AgentSurfaceError('stale', 'The workbook was replaced.')
    return edits
  }
  /** Whether propose_operations would refuse the batch before changing anything:
   * the dock asks only about a batch that would apply (docs/spec/sheets-agent.md). */
  async function refusedBeforeApply(input: Record<string, unknown>): Promise<boolean> {
    const parsed = z.array(workbookOperationSchema).safeParse(input.operations)
    if (!parsed.success || parsed.data.length === 0) return true
    const checked = proposeOperations(
      {
        ...options.planContext(),
        lazyPreviewRef: { current: null },
        // validation only: the plan is built and checked, never applied
        autoApplySafePlan: async () => ({ ok: true }),
      },
      parsed.data,
      'Check',
    )
    if (!checked.ok) return true
    const ctx = options.executorContext()
    if (!ctx) return false
    const ops = checked.plan.structuralChanges.map((change) => change.op)
    return (await precheckStructuralDeletes(ctx.state, ctx.workbook, ops)) !== null
  }

  function tools(): AgentToolCapability[] {
    return [
      ...WORKBOOK_TOOLS.map((tool) =>
        tool.name === 'propose_operations'
          ? {
              tool,
              effect: 'edit' as const,
              // deleting sheets, many rows or cells, overwriting cells with content
              // an op under another casing is asked about as the op it stands for
              destructive: async (given: Record<string, unknown>) => {
                let operations: unknown
                try {
                  operations = sheetOperationsForEngine(
                    given.operations,
                    options.readers().getActiveSheetInfo().sheets,
                  )
                } catch {
                  // refused when it runs, with the reason
                  return null
                }
                const input = { ...given, operations }
                return (await refusedBeforeApply(input))
                  ? null
                  : destructiveOperations(input, options.readers())
              },
            }
          : { tool, effect: 'read' as const },
      ),
      SHEETS_RENDER,
      ...(merging() ? [{ tool: MERGE_TOOL, effect: 'edit' as const }] : []),
      ...(options.openNew ? [{ tool: OUTPUT_TOOL, effect: 'read' as const }] : []),
    ]
  }

  async function execute(
    call: Parameters<Parameters<typeof createAgentSurface<FrozenSelection>>[0]['execute']>[0],
    run: AgentSurfaceRun<FrozenSelection>,
  ): Promise<ToolExecution> {
    if (call.name === SHEETS_RENDER.tool.name) return renderSheet(context(), call.input)
    const edits = editsOf(run)
    const assertCurrent = () => {
      if (run.signal.aborted) throw new AgentSurfaceError('stale', 'The run was stopped.')
      if (context().state !== edits.state)
        throw new AgentSurfaceError('stale', 'The workbook was replaced.')
      if (!editable()) throw new AgentSurfaceError('forbidden', 'The workbook is busy.')
    }
    if (call.name === OUTPUT_TOOL.name) return createDocument(call.input, edits)
    // the workbook's Info: the Document properties dialog's path (docs/spec/document-info.md, Agents)
    if (call.name === 'propose_operations' && hasDocInfoOp(call.input.operations)) {
      assertCurrent()
      const access = options.info?.()
      // checked again right before storing: the run may stop while the Info loads
      const guarded = access && {
        read: () => access.read(),
        choose(next: Parameters<typeof access.choose>[0]) {
          assertCurrent()
          run.commit(() => access.choose(next))
        },
      }
      const done = await runDocInfoOps(call.input.operations as unknown[], guarded, {
        call: 'propose_operations',
      })
      const summary = t('dlgDocPropsTitle')
      return 'error' in done
        ? { output: done.error, isError: true, mutated: false, summary }
        : { output: done.output, mutated: false, summary }
    }
    if (call.name === MERGE_TOOL.name) return merge(call.input, run, edits, assertCurrent)
    const deps: SheetsSkillDeps = {
      ...readers(run.selection, edits.sheetId),
      proposeOperations: (operations, summary) => {
        assertCurrent()
        // Pictures come only from the run's attachments, never paths or URLs.
        const pictures = attachmentImagePaths(operations)
        if (!pictures.ok) return pictures
        return proposeOperations(
          {
            ...options.planContext(),
            lazyPreviewRef: { current: null },
            async autoApplySafePlan(plan: ChangePlan): Promise<ApplyOutcome> {
              assertCurrent()
              let images
              try {
                images = await readAttachmentImages(
                  pictures.paths,
                  run,
                  options.readAttachment,
                  measureImage,
                )
              } catch (error) {
                return { ok: false, reason: (error as Error).message }
              }
              assertCurrent()
              const ctx = context()
              const outcome = await run.commit(() =>
                applyChangePlan(plan, ctx, {
                  images,
                  agentGuard: { assertCurrent, landed: landedIn(edits) },
                  verifyBeforeApply() {
                    run.check()
                    return planStillMatches(plan, lazyWorkbookCellReader(ctx.workbook))
                      ? null
                      : { ok: false, reason: 'The workbook cells changed after planning.' }
                  },
                }),
              )
              ctx.setPendingEdits(journalSize(ctx.state.editJournal))
              return outcome
            },
          },
          operations,
          summary,
        )
      },
    }
    const before = edits.items.length
    const execution = await executeWorkbookTool(call, deps)
    const info = call.name === 'get_workbook_context' ? options.info?.() : undefined
    const output = info
      ? [execution.output, ...docInfoContextLines(await info.read())].join('\n')
      : execution.output
    return { ...execution, output, mutated: edits.items.length > before }
  }

  /** Import the run's spreadsheet attachments through the Data > Merge Workbooks core. */
  async function merge(
    input: Record<string, unknown>,
    run: AgentSurfaceRun<FrozenSelection>,
    edits: RunEdits,
    assertCurrent: () => void,
  ): Promise<ToolExecution> {
    const summary = 'Merge attached workbooks'
    const refuse = (output: string): ToolExecution => ({
      output,
      isError: true,
      mutated: false,
      summary,
    })
    const indexes = input.indexes
    if (
      indexes !== undefined &&
      (!Array.isArray(indexes) ||
        indexes.length > 64 ||
        !indexes.every((index) => Number.isSafeInteger(index) && (index as number) >= 0))
    )
      return refuse('indexes must be a list of attachment indexes (0-based integers).')
    const chosen = (indexes as number[] | undefined) ?? run.attachmentIds.map((_, i) => i)
    const skipped: string[] = []
    let read = 0
    const load = async () => {
      const files: { name: string; bytes: Uint8Array }[] = []
      for (const index of [...new Set(chosen)]) {
        const attachmentId = run.attachmentIds[index]
        if (!attachmentId) {
          skipped.push(`attachment ${index} (no such attachment)`)
          continue
        }
        assertCurrent()
        let reply: Reply<{ name: string; bytes: Uint8Array }>
        try {
          reply = await options.readAttachment!({
            runId: run.id,
            attachmentId,
            accept: [...SPREADSHEET_EXTENSIONS],
          })
        } catch {
          reply = { ok: false, code: 'invalid', message: 'The attachment could not be read' }
        }
        if (reply.ok) files.push({ name: reply.value.name, bytes: reply.value.bytes })
        else
          skipped.push(
            reply.code === 'unsupported'
              ? `attachment ${index} (not a spreadsheet)`
              : `attachment ${index} (${reply.message})`,
          )
      }
      read = files.length
      if (!files.length)
        throw new Error(
          'No spreadsheet attachments to merge. Ask the user to attach xlsx/xlsm/xls/csv/tsv files.',
        )
      assertCurrent()
      return files
    }
    assertCurrent()
    const ctx = context()
    const before = edits.items.length
    let failure: unknown
    const result = await run
      .commit(() =>
        mergeAttachedWorkbooks(
          {
            runtime: ctx.runtime,
            lazyWorkbookRef: ctx.lazyWorkbookRef,
            setMessage: ctx.setMessage,
            ready: run.check,
            landed: landedIn(edits),
          },
          // The structure lock is checked first, so nothing is read when locked.
          async () => options.openForMerge!(await load()),
        ),
      )
      .catch((error: unknown) => {
        failure = error
        return undefined
      })
    ctx.setPendingEdits(journalSize(ctx.state.editJournal))
    const mutated = edits.items.length > before
    const error = failure instanceof Error ? failure.message : 'The merge failed'
    if (!result && !read && !mutated)
      return refuse(
        [error, ...(skipped.length ? [`Skipped: ${skipped.join('; ')}`] : [])].join('\n'),
      )
    const lines = result
      ? [
          `Merged ${result.importedSheets} sheets from ${result.files} files into the current workbook.`,
          `New sheets: ${result.sheetNames.join(', ')}`,
          'Source formulas were imported as computed values.',
        ]
      : [`Merge failed: ${error}`]
    if (skipped.length) lines.push(`Skipped: ${skipped.join('; ')}`)
    return { output: lines.join('\n'), summary, mutated, ...(result ? {} : { isError: true }) }
  }

  /** Copy one worksheet into a new unsaved CSV tab; the workbook is unchanged. */
  function createDocument(input: Record<string, unknown>, edits: RunEdits): ToolExecution {
    const summary = t('aiToolCreateDocument')
    const refuse = (output: string): ToolExecution => ({ output, isError: true, summary })
    if (input.type !== undefined && input.type !== 'csv')
      return refuse("Only type 'csv' is available: this creates an unsaved CSV document.")
    if (input.sheetId !== undefined && typeof input.sheetId !== 'string')
      return refuse('sheetId must be a string.')
    if (input.title !== undefined && typeof input.title !== 'string')
      return refuse('title must be a string.')
    const ctx = context()
    const sheet = csvSheetById(ctx.runtime, (input.sheetId as string | undefined) ?? edits.sheetId)
    if (!sheet) return refuse('The worksheet is not available (unknown sheetId).')
    // A streamed sheet holds only its loaded region; never write partial data.
    if (
      !ctx.state.flags.preloadComplete &&
      ctx.state.file.sheets.some((entry) => entry.id === sheet.getSheetId())
    )
      return refuse(
        "The workbook has not finished loading, so this sheet's data is not fully in the grid yet. Retry shortly, or copy the needed rows into a new sheet and create the document from that sheet.",
      )
    const content = serializeActiveSheetCsv(sheet, ctx.state)
    if (content === 'too-large')
      return refuse('The worksheet is too large to copy into a new document.')
    const base = ((input.title as string | undefined)?.trim() || sheet.getSheetName()).replace(
      /[\\/:*?"<>|]/g,
      '_',
    )
    const name = `${base.slice(0, 200)}.csv`
    options.openNew!(
      {
        id: crypto.randomUUID(),
        name,
        mimeType: 'text/csv',
        // UTF-8 BOM, as in the existing CSV export, so spreadsheet apps detect UTF-8.
        bytes: new TextEncoder().encode(`\uFEFF${content}`),
        lastModified: Date.now(),
      },
      // behind the workbook, whose dock holds the conversation
      { background: true },
    )
    return {
      output: `Created the unsaved document ${name} in a new tab. It is not saved; the workbook is unchanged.`,
      summary,
    }
  }

  return createAgentSurface<FrozenSelection>({
    domain: 'sheets',
    systemPrompt: () => (merging() && editable() ? `${PROMPT}\n\n${MERGE_PROMPT}` : PROMPT),
    tools,
    editable,
    now() {
      const ctx = options.executorContext()
      const steps = ctx ? undoStack(ctx) : []
      return {
        doc: ctx?.state,
        step: steps.at(-1),
        info: options.info?.()?.chosen?.(),
        // Univer keeps 20 steps: a full history forgot where it began
        also: steps.length < 20 ? [0, ...steps] : [...steps],
      }
    },
    changes(before, now) {
      const steps = changedSteps(before, now, (step: IUndoRedoItem) => placeOf(context(), step))
      return steps === null ? null : steps + changedValues(before.info, now.info, 'Info')
    },
    selection: options.selection,
    summarize: (selection) => `${selection.sheetId}!${selection.a1}`,
    document: (selection) => buildWorkbookContext(readers(selection)).slice(0, 64_000),
    execute,
    // Runs that changed nothing, and runs on a workbook that was since replaced,
    // can never be undone: the table keeps only runs Undo run can still revert.
    endRun(runId) {
      const state = options.executorContext()?.state
      for (const [id, edits] of runs)
        if (edits.state !== state || (id === runId && edits.items.length === 0)) runs.delete(id)
    },
    async undoRun(runId): Promise<UndoStatus> {
      const edits = runs.get(runId)
      const ctx = options.executorContext()
      if (!edits?.items.length || !ctx || ctx.state !== edits.state) {
        runs.delete(runId)
        return 'gone'
      }
      const stack = undoStack(ctx)
      const tail = stack.slice(stack.length - edits.items.length)
      if (
        stack.length < edits.items.length ||
        tail.some((item, index) => item !== edits.items[index])
      )
        return 'not-latest'
      if (!editable()) throw new AgentSurfaceError('forbidden', 'The workbook is busy.')
      for (let step = 0; step < edits.items.length; step++) {
        ctx.runtime.univer
          .__getInjector()
          .get(IUniverInstanceService)
          .focusUnit(ctx.workbook.getId())
        await ctx.runtime.univerAPI.undo()
      }
      ctx.setPendingEdits(journalSize(ctx.state.editJournal))
      runs.delete(runId)
      return 'undone'
    },
    verify: (text, executed) => verifySheetsResponse(text, executed),
  })
}
