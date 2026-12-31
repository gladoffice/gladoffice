// SPDX-License-Identifier: Apache-2.0
/**
 * The Sheets agent surface (docs/spec/sheets-agent.md): the shared helper around the
 * existing workbook tools, DSL plans and Univer executor. Each editing tool call is
 * one native undo batch; "Undo run" replays the editor's own undo for the run's
 * batches while they are still the newest entries of the workbook's history.
 */
import { IUndoRedoService, type IUndoRedoItem } from '@univerjs/core'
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
  createAgentSurface,
  SAVE_THROUGH_WORKSPACE,
  type AgentSurfaceRun,
  type HostedAgentSurface,
} from '@gladoffice/platform/agent-surface'
import type { DocumentEdits } from '@gladoffice/platform/document-edits'
import type { ApplyOutcome, ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { proposeOperations, type PlanContext } from '../plan-operations'
import { applyChangePlan, type OpExecutorContext } from '../op-executor'
import { planStillMatches } from '../lazy-plan'
import { lazyWorkbookCellReader, measureImage } from '../univer-sync'
import { csvSheetById, serializeActiveSheetCsv } from '../csv-export'
import { mergeAttachedWorkbooks } from '../merge-workbooks'
import { undoLastStep } from '../undo-batch'
import { aiBulkUndoGate, type LazyWorkbookState } from '../univer-state'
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
import { t } from '../i18n/locale'
import { sheetOperationsForEngine } from './op-aliases'
import {
  docInfoContextLines,
  hasDocInfoOp,
  runDocInfoOps,
  type DocInfoAccess,
} from '@gladoffice/ooxml-repair/doc-info-op'
import { hasTextsOp, textsPage, textsToWrite } from '@gladoffice/i18n/texts-op'
import type { CapturedTexts } from '../../web/workbook-texts'
import basePrompt from './prompts/base.md?raw'

/** The workbook guidance (prompts/base.md) and the dock's own limits. */
const PROMPT = `${basePrompt.trim()}

# This editor
- ${SAVE_THROUGH_WORKSPACE} Never rename files or fetch remote images. Only create_document, when listed, creates a new unsaved CSV document of one sheet or a chart video of a range.`
/** Unsaved CSV through EditorContext.openNew, never the file system. */
const OUTPUT_TOOL: AgentToolDef = {
  name: 'create_document',
  description:
    "Create a NEW unsaved document in a background tab; the workbook is unchanged and the user decides about saving it. Type 'csv' (default): ONE worksheet's displayed values, no formulas or formatting. Type 'video': an animated chart film of a range that holds a table with headings (names, points in time, numbers).",
  inputSchema: {
    type: 'object',
    properties: {
      type: { type: 'string', enum: ['csv', 'video'] },
      sheetId: { type: 'string', description: 'defaults to the active sheet' },
      title: { type: 'string', description: 'without extension' },
      range: { type: 'string', description: 'video: A1:F9' },
      kind: { type: 'string', enum: ['race', 'columns', 'line', 'ring'] },
      periods: {
        type: 'string',
        enum: ['columns', 'rows'],
        description: 'time runs along',
      },
      seconds: { type: 'number' },
      portrait: { type: 'boolean' },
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
  /** The workbook's changes as the shell is told them (docs/spec/agent-rpc.md, Places). */
  edits: DocumentEdits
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
  /** The workbook's texts for a translation (docs/spec/translate-document.md, Outside agents) */
  captureTexts?(): (() => Promise<CapturedTexts>) | undefined
}
/** One run's native undo batches on one workbook. */
interface RunEdits {
  state: LazyWorkbookState
  sheetId: string
  items: IUndoRedoItem[]
  /** an edit was too large for the history: the run cannot be taken back whole */
  stays?: boolean
}

/** A step an edit of the user's joined while the plan waited is not the run's to undo. */
const landedIn =
  (edits: RunEdits, run: AgentSurfaceRun<unknown>) => (step: IUndoRedoItem | null) => {
    if (step) run.ifAlone(() => edits.items.push(step))
  }

/** Univer's undo stack of a workbook; the shared AI path read it before too. */
function undoStack(ctx: OpExecutorContext): IUndoRedoItem[] {
  const service = ctx.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as {
    _undoStacks?: Map<string, IUndoRedoItem[]>
  }
  return service._undoStacks?.get(ctx.workbook.getId()) ?? []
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
  function refusedBeforeApply(input: Record<string, unknown>): boolean {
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
    return !checked.ok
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
                return refusedBeforeApply(input)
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
    if (call.name === 'propose_operations' && hasTextsOp(call.input.operations))
      return writeTexts(call.input.operations, run, edits, assertCurrent)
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
              return applyChangePlan(plan, ctx, {
                images,
                agentGuard: {
                  assertCurrent: () => (assertCurrent(), run.check()),
                  commit: (write) => (assertCurrent(), run.commit(write)),
                  ifAlone: run.ifAlone,
                  landed: (step) => {
                    edits.stays ||= aiBulkUndoGate.dropped
                    landedIn(edits, run)(step)
                  },
                },
                verifyBeforeApply: () =>
                  planStillMatches(plan, lazyWorkbookCellReader(ctx.workbook))
                    ? null
                    : { ok: false, reason: 'The workbook cells changed after planning.' },
              })
            },
          },
          operations,
          summary,
        )
      },
    }
    const capture = options.captureTexts?.()
    if (call.name === 'get_workbook_context' && call.input.texts !== undefined && capture) {
      const { texts } = await capture()
      assertCurrent()
      return {
        output: textsPage(texts, call.input.texts),
        mutated: false,
        summary: t('aiToolWorkbookContext'),
      }
    }
    const before = edits.items.length
    const execution = await executeWorkbookTool(call, deps)
    const info = call.name === 'get_workbook_context' ? options.info?.() : undefined
    const output = info
      ? [execution.output, ...docInfoContextLines(await info.read())].join('\n')
      : execution.output
    return { ...execution, output, mutated: edits.items.length > before }
  }

  /** A translation of the whole workbook as one undo step (docs/spec/translate-document.md). */
  async function writeTexts(
    operations: unknown,
    run: AgentSurfaceRun<FrozenSelection>,
    edits: RunEdits,
    assertCurrent: () => void,
  ): Promise<ToolExecution> {
    const summary = t('appTranslate')
    const refuse = (output: string) => ({ output, isError: true, mutated: false, summary })
    const given = textsToWrite(operations, 'propose_operations')
    if (typeof given === 'string') return refuse(given)
    const capture = options.captureTexts?.()
    if (!capture) return refuse('writeTexts is not available here.')
    const { textsLocked, writeTextEdits } = await import('../translate-document')
    const ctx = context()
    if (textsLocked(ctx.state)) return refuse('A sheet or the workbook is protected.')
    if (!ctx.state.flags.preloadComplete)
      return refuse('The workbook is still loading: write the texts again shortly.')
    let captured, translation
    try {
      captured = await capture()
      translation = await captured.edits(given.texts, given.lang)
    } catch (error) {
      return refuse((error as Error).message)
    }
    assertCurrent()
    if (!captured.unchanged())
      return refuse('The workbook changed meanwhile: read the texts again. Nothing was written.')
    const before = undoStack(ctx).at(-1)
    let missed: readonly { id: string }[] = []
    run.commit(() => {
      missed = writeTextEdits(ctx, translation.edits)
    })
    const step = undoStack(ctx).at(-1)
    if (step !== before) landedIn(edits, run)(step ?? null)
    const left = [...translation.tooLong, ...missed].map(({ id }) => id)
    return {
      output: `The texts were written.${left.length ? ` Not written: ${left.join(', ')}.` : ''}`,
      mutated: step !== before,
      summary,
    }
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
    const result = await mergeAttachedWorkbooks(
      {
        runtime: ctx.runtime,
        lazyWorkbookRef: ctx.lazyWorkbookRef,
        setMessage: ctx.setMessage,
        commit: run.commit,
        landed: landedIn(edits, run),
      },
      // The structure lock is checked first, so nothing is read when locked.
      async () => options.openForMerge!(await load()),
    ).catch((error: unknown) => {
      failure = error
      return undefined
    })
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
  async function createDocument(
    input: Record<string, unknown>,
    edits: RunEdits,
  ): Promise<ToolExecution> {
    const summary = t('aiToolCreateDocument')
    const refuse = (output: string): ToolExecution => ({ output, isError: true, summary })
    if (input.type !== undefined && input.type !== 'csv' && input.type !== 'video')
      return refuse("type is 'csv' or 'video'.")
    if (input.sheetId !== undefined && typeof input.sheetId !== 'string')
      return refuse('sheetId must be a string.')
    if (input.title !== undefined && typeof input.title !== 'string')
      return refuse('title must be a string.')
    const ctx = context()
    if (input.type === 'video') {
      const { agentFilm } = await import('../chart-video')
      const sheetId = (input.sheetId as string | undefined) ?? edits.sheetId
      const made = await agentFilm(ctx.state, ctx.runtime, sheetId, input)
      if (typeof made === 'string') return refuse(made)
      options.openNew!(made.file, { background: true })
      return { output: made.output, summary }
    }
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
    edits: () => options.edits,
    selection: options.selection,
    summarize: (selection) => `${selection.sheetId}!${selection.a1}`,
    document(selection) {
      const all = buildWorkbookContext(readers(selection))
      return all.length <= 64_000
        ? all
        : `${all.slice(0, 64_000)}\n(cut here: read the rest with read_range)`
    },
    execute,
    // Runs that changed nothing, and runs on a workbook that was since replaced,
    // can never be undone: the table keeps only runs Undo run can still revert.
    endRun(runId) {
      const state = options.executorContext()?.state
      for (const [id, edits] of runs)
        if (edits.state !== state || (id === runId && edits.items.length === 0)) runs.delete(id)
    },
    async undoRun(runId, commit): Promise<UndoStatus> {
      const edits = runs.get(runId)
      const ctx = options.executorContext()
      if (!edits?.items.length || edits.stays || !ctx || ctx.state !== edits.state) {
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
      for (let step = 0; step < edits.items.length; step++)
        await undoLastStep(ctx.runtime, ctx.workbook.getId(), commit)
      runs.delete(runId)
      return 'undone'
    },
    verify: (text, executed) => verifySheetsResponse(text, executed),
  })
}
