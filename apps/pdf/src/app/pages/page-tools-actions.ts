// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { userPermissions } from '@/engine/pdfium/security';
import { documentStore } from '@/app/stores/documentStore';
import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
import type { OperationArgs } from '@/app/document/operations';
import { runOperation } from '@/app/document/workerOperation';
import { typedCommit, typedIn } from '@/app/document/turns';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { uiStore } from '@/app/stores/uiStore';
import { getPlatform } from '@/platform';
import { errorMessage } from '@/app/error-message';
import { t } from '@/app/i18n.svelte';

export interface PageToolGuard {
  document?: PdfDocument;
  signal?: AbortSignal;
  /** Read the latest host/UI permission, including changes while a dialog is open. */
  canApply?: () => boolean;
}

export function capturePageTool(
  guard: PageToolGuard = {},
  need: 'modify' | 'copy' | 'assemble' = 'modify',
): () => void {
  const generation = documentStore.getState().sourceGeneration;
  let owner = guard.document;
  return () => {
    // as the tool starts: a text being typed is put in first, which replaces the document
    owner ??= documentStore.getState().doc ?? undefined;
    if (
      !owner ||
      owner.isDisposed ||
      guard.signal?.aborted ||
      guard.canApply?.() === false ||
      documentStore.getState().sourceGeneration !== generation ||
      documentStore.getState().doc !== owner
    )
      throw new DocumentOpCancelled();
    if (!userPermissions(owner)[need]) throw new DocumentOpCancelled();
  };
}

/** Generate a derived document from flushed edits, then ask the owning host for a new tab. */
export async function openPageToolResult<Name extends 'nup' | 'splitGrid'>(
  label: Name,
  suffix: string,
  args: OperationArgs<Name>,
  guard: PageToolGuard = {},
): Promise<boolean> {
  const ui = uiStore.getState();
  if ((typedCommit() && !(await typedIn())) || uiStore.getState().busy) return false;
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  if (guard.signal?.aborted) cancel();
  guard.signal?.addEventListener('abort', cancel, { once: true });
  const assertCurrent = capturePageTool({ ...guard, signal: cancellation.signal }, 'copy');
  let started = false;
  try {
    assertCurrent();
    const host = getPlatform();
    if (!host.openNew) return false;
    const source = documentStore.getState();
    const name = (source.file?.name ?? 'document.pdf').replace(/\.pdf$/i, '');
    ui.setBusy(label);
    ui.setBusyCancel(cancel);
    started = true;
    const bytes = await currentDocumentBytes();
    assertCurrent();
    if (!bytes || getPlatform() !== host) return false;
    const { signal } = cancellation;
    const result = await runOperation(label, bytes, source.password, args, assertCurrent, signal);
    assertCurrent();
    if (getPlatform() !== host) return false;
    return host.openNew({ name: `${name}-${suffix}.pdf`, bytes: result });
  } catch (error) {
    if (!(error instanceof DocumentOpCancelled) && !cancellation.signal.aborted)
      ui.showError(t('dialogs.error.title'), errorMessage(error));
    return false;
  } finally {
    guard.signal?.removeEventListener('abort', cancel);
    if (started && uiStore.getState().busy === label) ui.setBusy(null);
  }
}
