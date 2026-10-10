// SPDX-License-Identifier: Apache-2.0
import type { PdfPageOperation } from './page-operation-catalog';

/** PDF-local proposal; phase 9b owns the final shared RPC/run contract. */
export interface PdfPageAgentScope {
  tabId: string;
  sourceGeneration: number;
  revision: number;
  pageRevisions: readonly number[];
  providerGeneration: number;
  runId: string;
}

export interface PdfPageAgentLiveState extends PdfPageAgentScope {
  providerConfigured: boolean;
  documentOpen: boolean;
  loading: boolean;
  disposed: boolean;
  /** Effective permissions, including any owner unlock; excludes transient busy. */
  permissions: { modify: boolean; copy: boolean };
  /** The host can return an acknowledged new unsaved-document receipt. */
  canOpenNew: boolean;
}

export type PdfPageAgentSafety =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'canceled'
        | 'provider-unavailable'
        | 'provider-changed'
        | 'document-unavailable'
        | 'stale-scope'
        | 'permission-denied'
        | 'output-unavailable';
    };

export function capturePdfPageAgentScope(scope: PdfPageAgentScope): Readonly<PdfPageAgentScope> {
  return Object.freeze({
    tabId: scope.tabId,
    sourceGeneration: scope.sourceGeneration,
    revision: scope.revision,
    pageRevisions: Object.freeze([...scope.pageRevisions]),
    providerGeneration: scope.providerGeneration,
    runId: scope.runId,
  });
}

/** Preflight only: the eventual executor must recheck at every await and commit. */
export function checkPdfPageAgentSafety(
  operation: PdfPageOperation,
  captured: PdfPageAgentScope,
  live: PdfPageAgentLiveState,
  signal?: AbortSignal,
): PdfPageAgentSafety {
  if (signal?.aborted) return { ok: false, reason: 'canceled' };
  if (!live.providerConfigured) return { ok: false, reason: 'provider-unavailable' };
  if (live.providerGeneration !== captured.providerGeneration)
    return { ok: false, reason: 'provider-changed' };
  if (!live.documentOpen || live.loading || live.disposed)
    return { ok: false, reason: 'document-unavailable' };
  if (
    live.tabId !== captured.tabId ||
    live.runId !== captured.runId ||
    live.sourceGeneration !== captured.sourceGeneration ||
    live.revision !== captured.revision ||
    live.pageRevisions.length !== captured.pageRevisions.length ||
    live.pageRevisions.some((revision, index) => revision !== captured.pageRevisions[index])
  )
    return { ok: false, reason: 'stale-scope' };
  const output = operation.kind === 'nup' || operation.kind === 'splitGrid';
  const permission = output || operation.kind === 'list' ? 'copy' : 'modify';
  if (!live.permissions[permission]) return { ok: false, reason: 'permission-denied' };
  if (output && !live.canOpenNew) return { ok: false, reason: 'output-unavailable' };
  return { ok: true };
}
