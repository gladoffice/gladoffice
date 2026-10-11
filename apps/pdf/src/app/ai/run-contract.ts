// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF agent's internal run ledger: document stamps, operation IDs and receipts
 * that its selective inverses rely on. The shell no longer speaks this contract;
 * `shared-surface.ts` adapts it to the plain `AgentSurface` of docs/spec/agent-rpc.md.
 */
import type {
  AgentToolCall,
  AgentToolDef,
  ExecutedToolCall,
  ToolExecution,
} from '@gladoffice/platform';

export type AgentErrorCode =
  | 'invalid'
  | 'unsupported'
  | 'forbidden'
  | 'stale'
  | 'aborted'
  | 'disposed'
  | 'expired'
  | 'conflict'
  | 'indeterminate';
export type Reply<T> =
  { ok: true; value: T } | { ok: false; code: AgentErrorCode; message: string };
export interface DocumentStamp {
  sessionId: string;
  sourceGeneration: number;
  revision: string;
}
export interface AgentAccess {
  generation: number;
  available: boolean;
}
export interface AgentToolCapability {
  tool: AgentToolDef;
  effect: 'read' | 'view' | 'source-edit' | 'new-document';
  undo: 'none' | 'tail-only' | 'selective';
}
export interface AgentManifest {
  version: 1;
  domain: 'pdf';
  catalogRevision: string;
  policyRevision: number;
  tools: AgentToolCapability[];
  systemPrompt: string;
}
export interface AgentContext {
  contextId: string;
  stamp: DocumentStamp;
  manifest: AgentManifest;
  document: string;
  selection: { id: string; summary: string } | null;
}
export interface Request {
  requestId: string;
  sessionId: string;
}
export interface RunRequest extends Request {
  runId: string;
}
export interface InspectRequest extends Request {
  selectionId?: string;
}
export interface BeginRequest extends RunRequest {
  contextId: string;
  expected: DocumentStamp;
  policyRevision: number;
  accessGeneration: number;
  attachmentIds: string[];
}
export interface CallRequest extends RunRequest {
  operationId: string;
  expected: DocumentStamp;
  call: AgentToolCall;
}
export interface AgentReceipt {
  id: string;
  runId: string;
  operationId: string;
  summary: string;
  undo: 'tail-only' | 'selective';
  kind: 'source-edit';
  before: DocumentStamp;
  after: DocumentStamp;
}
export interface CallResult {
  execution: ToolExecution;
  current: DocumentStamp;
  receipts: AgentReceipt[];
}
export interface RunState {
  runId: string;
  status: 'active' | 'finished' | 'canceled';
  current: DocumentStamp | null;
  receipts: AgentReceipt[];
}
export interface EndRunRequest extends RunRequest {
  outcome: 'finished' | 'canceled';
}
export interface UndoRequest extends Request {
  target: { runId: string } | { receiptId: string };
  expected: DocumentStamp;
}
export interface UndoResult {
  status: 'undone' | 'already-undone' | 'conflict' | 'expired' | 'indeterminate';
  undoneReceiptIds: string[];
  current: DocumentStamp | null;
}
export interface VerifyResponseRequest extends RunRequest {
  text: string;
  executed: ExecutedToolCall[];
}
export interface PdfRunSurface {
  inspect(request: InspectRequest): Promise<Reply<AgentContext>>;
  setAccess(access: AgentAccess): Promise<Reply<RunState[]>>;
  beginRun(request: BeginRequest): Promise<Reply<RunState>>;
  execute(request: CallRequest): Promise<Reply<CallResult>>;
  endRun(request: EndRunRequest): Promise<Reply<RunState>>;
  queryRun(request: RunRequest): Promise<Reply<RunState>>;
  undo(request: UndoRequest): Promise<Reply<UndoResult>>;
}
