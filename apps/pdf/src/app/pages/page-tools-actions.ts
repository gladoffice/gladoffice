// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { useDocumentStore } from '@/app/stores/documentStore';
import { DocumentOpCancelled } from '@/app/document/runDocumentOp';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { useUiStore } from '@/app/stores/uiStore';
import { getPlatform } from '@/platform';
import { t } from 'i18next';

export interface PageToolGuard {
  document?: PdfDocument;
  signal?: AbortSignal;
  /** Read the latest host/UI permission, including changes while a dialog is open. */
  canApply?: () => boolean;
}

export function capturePageTool(guard: PageToolGuard = {}, output = false): () => void {
  const state = useDocumentStore.getState();
  const owner = guard.document ?? state.doc;
  const generation = state.sourceGeneration;
  return () => {
    if (
      !owner ||
      owner.isDisposed ||
      guard.signal?.aborted ||
      guard.canApply?.() === false ||
      useDocumentStore.getState().sourceGeneration !== generation ||
      useDocumentStore.getState().doc !== owner
    )
      throw new DocumentOpCancelled();
    const permissions = readPermissions(owner);
    if (!isOwnerUnlocked(owner) && !(output ? permissions.copy : permissions.modify))
      throw new DocumentOpCancelled();
  };
}

/** Generate a derived document from flushed edits, then ask the owning host for a new tab. */
export async function openPageToolResult(
  label: string,
  suffix: string,
  create: (bytes: Uint8Array, password?: string, signal?: AbortSignal) => Promise<Uint8Array>,
  guard: PageToolGuard = {},
): Promise<boolean> {
  const ui = useUiStore.getState();
  if (ui.busy) return false;
  const cancellation = new AbortController();
  const cancel = () => cancellation.abort();
  if (guard.signal?.aborted) cancel();
  guard.signal?.addEventListener('abort', cancel, { once: true });
  const assertCurrent = capturePageTool({ ...guard, signal: cancellation.signal }, true);
  let started = false;
  try {
    assertCurrent();
    const host = getPlatform();
    if (!host.openNew) return false;
    const source = useDocumentStore.getState();
    const name = (source.file?.name ?? 'document.pdf').replace(/\.pdf$/i, '');
    ui.setBusy(label);
    ui.setBusyCancel(cancel);
    started = true;
    const bytes = await currentDocumentBytes();
    assertCurrent();
    if (!bytes || getPlatform() !== host) return false;
    const result = await create(bytes, source.password, cancellation.signal);
    assertCurrent();
    if (getPlatform() !== host) return false;
    return host.openNew({ name: `${name}-${suffix}.pdf`, bytes: result });
  } catch (error) {
    if (!(error instanceof DocumentOpCancelled) && !cancellation.signal.aborted)
      ui.showError(
        t('dialogs.error.title'),
        error instanceof Error ? error.message : String(error),
      );
    return false;
  } finally {
    guard.signal?.removeEventListener('abort', cancel);
    if (started && useUiStore.getState().busy === label) ui.setBusy(null);
  }
}
