// SPDX-License-Identifier: Apache-2.0
import type {
  AgentRpcRequest,
  AgentRpcResponse,
  DesignBlank,
  EditorKind,
  ImportSummary,
  OfficeFile,
  SaveFormat,
  SaveResult,
  SlidesMode,
} from '@gladoffice/platform'
import type { AgentHostRequest, AgentHostResponse, AgentHostLaunch } from './agent-host-rpc'
import type { AgentWriterEvent, AgentWriterRequest } from './agent-writer-rpc'
import type { AgentQueueEvent, AgentQueueRequest, AgentSelectionRelease } from './agent-queue-rpc'
import type { AgentOutputDiscardRequest, AgentOutputDiscardResponse } from './agent-output-discard'
import type { AgentNavigate, AgentTrackEvent, AgentTrackSet } from './agent-view-rpc'
import type {
  AgentOutputReservationRequest,
  AgentOutputReservationResponse,
} from './agent-output-reservation'
import type { Lang } from '@gladoffice/i18n'
import { isPlatformCancellation } from '@gladoffice/platform'

export type ShellToEditor =
  | AgentRpcRequest
  | AgentHostResponse
  | AgentWriterEvent
  | AgentQueueRequest
  | AgentSelectionRelease
  | AgentNavigate
  | AgentTrackSet
  | AgentOutputDiscardRequest
  | AgentOutputReservationRequest
  | {
      type: 'initialize'
      kind: EditorKind
      file?: OfficeFile
      theme: string
      lang: Lang
      template?: string
      blank?: DesignBlank
      /** Slides: how a .pptx opens (the new Slides or compatibility mode) */
      slidesMode?: SlidesMode
      ai: boolean
      /** Shell-minted per mount; never supplied by a tool or document. */
      agentSessionId?: string
    }
  /** `format`: the type a user Save As chose (docs/spec/shell.md, Save as type) */
  | { type: 'serialize'; requestId: string; background?: boolean; format?: string }
  | { type: 'saved'; file: OfficeFile; result?: SaveResult; clean: boolean }
  /** the shell's answer to an editor's `export` */
  | {
      type: 'exported'
      requestId: string
      outcome: 'saved' | 'canceled' | 'failed'
      message?: string
    }
  | { type: 'focus' }
  /** Ctrl/⌘+P pressed in the shell: the editor prints (docs/spec/editors.md, Print) */
  | { type: 'print' }
  | { type: 'theme'; theme: string }
  | { type: 'lang'; lang: Lang }
  | { type: 'ai'; available: boolean }
  | { type: 'dispose' }

export type EditorToShell =
  | AgentRpcResponse
  | AgentHostRequest
  | AgentHostLaunch
  | AgentWriterRequest
  | AgentQueueEvent
  | AgentTrackEvent
  | AgentOutputDiscardResponse
  | AgentOutputReservationResponse
  /** `queue`: the editor exposes a batch edit queue (docs/spec/workspace-agent-host.md). */
  | { type: 'agent-ready'; sessionId: string; available: boolean; queue?: boolean }
  | { type: 'ready' }
  | { type: 'mounted' }
  /** the editor shows its own opening progress (`EditorContext.onOpeningProgress`) */
  | { type: 'opening-progress'; shown: boolean }
  | { type: 'capture-deferred'; requestId: string }
  | { type: 'capture-progress'; requestId: string }
  | { type: 'capture-ready' }
  | { type: 'dirty'; dirty: boolean }
  | { type: 'title'; title: string }
  | { type: 'serialized'; requestId: string; file: OfficeFile }
  | { type: 'failed'; message: string; requestId?: string; cancelled?: boolean }
  | { type: 'dropped-files'; files: File[] }
  /** save an export (a PNG, a zip…) through the shell's platform */
  | { type: 'export'; requestId: string; file: OfficeFile }
  /** a blank document of a kind, or an unsaved one the editor derived (`file`) */
  | { type: 'new-document'; kind: EditorKind; file?: OfficeFile }
  | { type: 'command'; command: 'save' | 'save-as' | 'open' | 'home' | 'palette' }
  /** what opening a .pptx found, and which Slides editor shows it */
  | { type: 'import-report'; summary: ImportSummary }
  /** the formats Save As offers (`EditorHandle.saveFormats`), sent once mounted */
  | { type: 'save-formats'; formats: SaveFormat[] }

/** Editor frames hide every AI surface until a provider is configured. */
export function setAiAvailable(available: boolean): void {
  document.documentElement.dataset.gladofficeAi = available ? 'on' : 'off'
}

export function setTheme(theme: string): void {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
}

/** Retain cancellation across the iframe boundary without serializing Error objects. */
export function captureFailure(
  error: unknown,
  requestId: string,
  message: string,
): Extract<EditorToShell, { type: 'failed' }> {
  return {
    type: 'failed',
    requestId,
    message,
    ...(isPlatformCancellation(error) ? { cancelled: true } : {}),
  }
}
/** Call only after the response's tab and request ID have been verified. */
export function captureFailureError(failure: Extract<EditorToShell, { type: 'failed' }>): Error {
  return failure.cancelled === true
    ? new DOMException(failure.message, 'AbortError')
    : new Error(failure.message)
}
