// SPDX-License-Identifier: Apache-2.0
import type {
  AgentErrorCode,
  AgentLaunchAnnotation,
  AgentLaunchRequest,
  Reply,
} from '@gladoffice/platform'
import type { AgentSession, AgentSessionRunResult } from './agent-session'
import { agentPanelBusy, type AgentPanelModel, type AgentPanelPreset } from './agent-panel'

export interface AgentPanelLaunchPreset extends AgentPanelPreset {
  requiresSelection?: boolean
  /** The prompt's `{text}` takes the captured selection summary after inspection. */
  selectionText?: boolean
}
/** Longest typed editor instruction a launch may carry. */
export const AGENT_LAUNCH_INSTRUCTION_MAX = 4096
/** A typed instruction is trimmed text of 1 to 4,096 characters. */
export function validLaunchInstruction(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.trim().length <= AGENT_LAUNCH_INSTRUCTION_MAX
  )
}
export type AgentPanelLaunchOutcome =
  { kind: 'composed' } | { kind: 'sent'; run: AgentSessionRunResult }
export interface AgentPanelLauncherOptions {
  sessionId: string
  session: AgentSession
  model: AgentPanelModel
  /** Trusted bundled registry only. Document content cannot provide presets or prompts. */
  resolvePreset(id: string): AgentPanelLaunchPreset | undefined
  /** Synchronous view/focus request. It must not submit a provider request. */
  onOpen(): void
}
/** Bounds of an annotated page (docs/spec/ai.md, Annotate for AI); the shell checks the same. */
const ANNOTATION_TEXT_MAX = 96_000
const ANNOTATION_DISPLAY_MAX = 4096
const IMAGE_BASE64_MAX = 4 * 1024 * 1024
function validAnnotation(value: unknown): value is AgentLaunchAnnotation {
  const annotation = value as AgentLaunchAnnotation
  return (
    !!annotation &&
    typeof annotation === 'object' &&
    typeof annotation.text === 'string' &&
    !!annotation.text.trim() &&
    annotation.text.length <= ANNOTATION_TEXT_MAX &&
    typeof annotation.display === 'string' &&
    !!annotation.display.trim() &&
    annotation.display.length <= ANNOTATION_DISPLAY_MAX &&
    Array.isArray(annotation.images) &&
    annotation.images.length > 0 &&
    annotation.images.length <= 2 &&
    annotation.images.every(
      (image) =>
        !!image &&
        (image.mime === 'image/png' || image.mime === 'image/jpeg') &&
        typeof image.base64 === 'string' &&
        image.base64.length <= IMAGE_BASE64_MAX,
    )
  )
}
const fail = (code: AgentErrorCode, message: string): Reply<AgentPanelLaunchOutcome> => ({
  ok: false,
  code,
  message,
})
const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 4096

/** Trusted explicit-action dispatcher. It owns no provider, editor, model or conversation. */
export function createAgentPanelLauncher(options: AgentPanelLauncherOptions) {
  options = { ...options }
  let active = true
  let disposed = false
  let epoch = 0
  const blocked = () => {
    const state = options.model.snapshot
    return (
      state.disposed ||
      state.submitting ||
      state.preparingAttachments ||
      state.queuePending ||
      state.undoPending ||
      agentPanelBusy(options.session.snapshot.status) ||
      options.session.snapshot.status === 'disposed'
    )
  }
  function launch(input: AgentLaunchRequest): Promise<Reply<AgentPanelLaunchOutcome>> {
    if (disposed) return Promise.resolve(fail('disposed', 'This editor session is closed.'))
    if (
      !input ||
      !validId(input.requestId) ||
      input.sessionId !== options.sessionId ||
      !['compose', 'send-preset', 'send'].includes(input.intent) ||
      (input.selectionId !== undefined && !validId(input.selectionId)) ||
      (input.presetId !== undefined && !validId(input.presetId)) ||
      (input.instruction !== undefined && !validLaunchInstruction(input.instruction)) ||
      // A launch carries a trusted preset or a typed instruction, never both.
      (input.instruction !== undefined && input.presetId !== undefined) ||
      (input.intent === 'send' && input.instruction === undefined) ||
      (input.annotation !== undefined &&
        (input.intent !== 'send' || !validAnnotation(input.annotation))) ||
      (input.intent === 'send-preset' && input.presetId === undefined)
    )
      return Promise.resolve(fail('invalid', 'The editor action is invalid.'))
    // Copy only authority identifiers; ignored caller fields cannot become model input.
    const request: AgentLaunchRequest = {
      requestId: input.requestId,
      sessionId: input.sessionId,
      intent: input.intent,
      ...(input.selectionId !== undefined ? { selectionId: input.selectionId } : {}),
      ...(input.presetId !== undefined ? { presetId: input.presetId } : {}),
      ...(input.instruction !== undefined ? { instruction: input.instruction.trim() } : {}),
      ...(input.annotation !== undefined
        ? {
            annotation: {
              text: input.annotation.text,
              display: input.annotation.display,
              images: input.annotation.images.map(({ base64, mime }) => ({ base64, mime })),
            },
          }
        : {}),
    }
    const composer = options.model.snapshot
    const sameComposer = () => {
      const current = options.model.snapshot
      return (
        current.draft === composer.draft &&
        current.activeId === composer.activeId &&
        current.queue === composer.queue &&
        current.attachments === composer.attachments
      )
    }
    const ownEpoch = epoch
    const generation = options.session.snapshot.access.generation
    const valid = () =>
      !disposed &&
      active &&
      epoch === ownEpoch &&
      options.session.snapshot.access.available &&
      options.session.snapshot.access.generation === generation
    return Promise.resolve()
      .then(async (): Promise<Reply<AgentPanelLaunchOutcome>> => {
        if (!valid()) return fail('stale', 'This editor action is no longer active.')
        if (blocked()) return fail('busy', 'Wait for the current editor action to finish.')
        let preset: AgentPanelLaunchPreset | undefined
        try {
          const resolved = request.presetId ? options.resolvePreset(request.presetId) : undefined
          preset = resolved ? { ...resolved } : undefined
        } catch {
          return fail('invalid', 'The editor preset is unavailable.')
        }
        if (
          (request.presetId &&
            (!preset || preset.id !== request.presetId || !preset.prompt.trim())) ||
          (request.intent === 'send-preset' && !preset) ||
          (preset?.requiresSelection && !request.selectionId)
        )
          return fail('invalid', 'Choose a valid preset and capture its required selection.')
        const reply = await options.session.inspect({
          ...(request.selectionId ? { selectionId: request.selectionId } : {}),
        })
        if (!valid()) return fail('stale', 'This editor action is no longer active.')
        if (!reply.ok) return fail(reply.code, 'The captured editor context is unavailable.')
        const context = reply.value
        // Trusted prompt first, then the editor-inspected selection as a value.
        // a copied prompt quotes no document text: the AI tool reads the selection itself
        if (preset?.selectionText)
          preset.prompt = preset.prompt.replaceAll(
            '{text}',
            options.session.copiesPrompt
              ? '[the selected text]'
              : (context.selection?.summary ?? ''),
          )
        // a send the editor made without a capture (an annotated page names its own
        // elements; a copy-prompt request names its slide) leaves the live selection out
        const ignoresSelection = request.intent === 'send' && request.selectionId === undefined
        if (!ignoresSelection && context.selection?.id !== request.selectionId)
          return fail('stale', 'The captured editor selection changed.')
        if (blocked()) return fail('busy', 'Wait for the current editor action to finish.')
        if (request.intent === 'compose' && !sameComposer())
          return fail('busy', 'The composer changed while preparing this action.')
        try {
          options.onOpen()
        } catch {
          return fail('invalid', 'The AI panel could not be opened.')
        }
        if (!valid() || blocked()) return fail('stale', 'This editor action is no longer active.')
        if (request.intent === 'compose') {
          const draft = preset?.prompt ?? request.instruction
          if (!sameComposer())
            return fail('busy', 'The composer changed while preparing this action.')
          const composed = options.model.composeLaunch({
            ...(context.selection
              ? {
                  selection: {
                    id: request.requestId,
                    selectionId: context.selection.id,
                    summary: context.selection.summary,
                    ...(draft !== undefined ? { prompt: draft } : {}),
                  },
                }
              : {}),
            ...(draft !== undefined ? { draft } : {}),
          })
          return composed
            ? { ok: true, value: { kind: 'composed' } }
            : fail('busy', 'The composer is busy.')
        }
        const annotation = request.annotation
        const run = await options.model.sendPreset({
          // an annotated page: the comment and the marks as data, its pictures inline
          text: annotation
            ? annotation.text
            : request.intent === 'send'
              ? request.instruction!
              : preset!.prompt,
          ...(request.selectionId ? { selectionId: request.selectionId } : {}),
          ...(annotation
            ? {
                displayText: annotation.display,
                attachments: annotation.images.map((image, index) => ({
                  id: `${request.requestId}:annotation:${index}`,
                  name: `${index ? 'page' : 'annotated-page'}.${image.mime === 'image/jpeg' ? 'jpg' : 'png'}`,
                  image,
                })),
              }
            : {}),
        })
        return run?.accepted
          ? { ok: true, value: { kind: 'sent', run } }
          : fail('stale', 'The prepared editor request was not accepted.')
      })
      .catch(() => fail('invalid', 'The editor action could not be completed.'))
  }
  return {
    launch,
    activate(): boolean {
      if (disposed) return false
      if (!active) {
        active = true
        epoch++
      }
      return true
    },
    async deactivate(): Promise<void> {
      if (disposed) return
      active = false
      epoch++
      await options.model.deactivate()
    },
    async dispose(): Promise<void> {
      if (disposed) return
      disposed = true
      active = false
      epoch++
      await options.model.deactivate()
    },
  }
}
export type AgentPanelLauncher = ReturnType<typeof createAgentPanelLauncher>
