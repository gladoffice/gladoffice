// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, Reply } from '@gladoffice/platform';
import type { PdfDocument } from '@/engine/pdfium/document';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import {
  capturePdfTextSelection,
  requestPdfAgentAction,
  resolvePdfAgentPreset,
} from '@/app/ai/presets';
import { pdfPermissions } from '@/app/ai/page-executor';
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore, type TextSelection } from '@/app/stores/annotationStore';
import { recordUncaughtError } from '@gladoffice/platform/error-report';

/**
 * The Ask AI controls, loaded once a provider makes them available; a failed load hides them
 * and is kept for Report on GitHub (docs/spec/quality.md, Bug reports), with no toast.
 */
export function loadPdfAgentControls(): Promise<typeof import('./PdfAgentControls.svelte')> {
  return import('./PdfAgentControls.svelte').catch((error: unknown) => {
    recordUncaughtError(error);
    throw error;
  });
}

export interface PdfPreparedAgentAction {
  readonly document: PdfDocument;
  readonly sourceGeneration: number;
  readonly revision: string;
  readonly accessGeneration: number;
  readonly selectionEpoch: number;
  readonly permissions: string;
  readonly selectionId?: string;
}
export interface PdfCapturedAgentSelection {
  readonly native: TextSelection;
  readonly prepared: PdfPreparedAgentAction;
}
export interface PdfAgentEntrySnapshot {
  readonly available: boolean;
  readonly canModify: boolean;
  readonly canFillForms: boolean;
  readonly selection: PdfCapturedAgentSelection | null;
  prepare(): Reply<PdfPreparedAgentAction>;
  request(
    prepared: PdfPreparedAgentAction,
    action: { intent: 'compose' | 'send-preset'; presetId?: string },
  ): Reply<void>;
}
const failure = (
  code: 'stale' | 'forbidden' | 'invalid' | 'disposed',
  message: string,
): Reply<never> => ({ ok: false, code, message });
const unavailable = () => failure('disposed', 'The PDF agent entry is unavailable');
const empty: PdfAgentEntrySnapshot = Object.freeze({
  available: false,
  canModify: false,
  canFillForms: false,
  selection: null,
  prepare: unavailable,
  request: unavailable,
});
let snapshot = empty;
let active:
  | {
      capture(document: PdfDocument, selection: TextSelection): Reply<void>;
      ask(text: string): void;
    }
  | undefined;
const listeners = new Set<() => void>();
export const getPdfAgentEntry = () => snapshot;
export function subscribePdfAgentEntry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function publish(next: PdfAgentEntrySnapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}
const revision = () => {
  const state = documentStore.getState();
  return JSON.stringify([state.revision, state.pageRevisions]);
};
/** Whether the open PDF has an interactive form (an AcroForm or XFA form). */
const hasForm = () => {
  const { doc } = documentStore.getState();
  return !!doc && !doc.isDisposed && doc.m.FPDF_GetFormType(doc.handle) !== 0;
};
const sameSelection = (a: TextSelection | null, b: TextSelection) =>
  !!a && a.pageIndex === b.pageIndex && a.start === b.start && a.count === b.count;

/** Called by the native selection producer on completion, before any composer focus. */
export function capturePdfAgentSelection(
  document: PdfDocument,
  selection: TextSelection,
): Reply<void> {
  return active?.capture(document, selection) ?? unavailable();
}

/** Sends the assistant a request about the whole document. */
export const askPdfAgent = (instruction: string): void => active?.ask(instruction);

/** The root exposes this bound surface wrapper so access has one authoritative path. */
export function installPdfAgentEntry(options: {
  surface: PdfAgentSurface;
  sessionId: string;
  host?: AgentHostPort;
}) {
  let disposed = false;
  /** AI availability as the shell reports it; the epoch moves on every change. */
  const access = { generation: 0, available: false };
  let selectionEpoch = 0;
  let selection: PdfCapturedAgentSelection | null = null;
  const issued = new WeakSet<PdfPreparedAgentAction>();
  const consumed = new WeakSet<PdfPreparedAgentAction>();
  const permissionKey = () => JSON.stringify(pdfPermissions());
  const live = () =>
    !disposed &&
    active === controller &&
    !!options.host &&
    access.available &&
    pdfPermissions().copy;
  function valid(prepared: PdfPreparedAgentAction) {
    const state = documentStore.getState();
    return (
      live() &&
      state.doc === prepared.document &&
      !prepared.document.isDisposed &&
      !state.loading &&
      state.sourceGeneration === prepared.sourceGeneration &&
      revision() === prepared.revision &&
      access.generation === prepared.accessGeneration &&
      selectionEpoch === prepared.selectionEpoch &&
      permissionKey() === prepared.permissions
    );
  }
  function makePrepared(selectionId?: string): Reply<PdfPreparedAgentAction> {
    if (!live()) return failure('forbidden', 'The PDF agent entry is unavailable');
    const state = documentStore.getState();
    if (!state.doc || state.loading || state.doc.isDisposed)
      return failure('stale', 'The PDF source changed');
    const prepared: PdfPreparedAgentAction = Object.freeze({
      document: state.doc,
      sourceGeneration: state.sourceGeneration,
      revision: revision(),
      accessGeneration: access.generation,
      selectionEpoch,
      permissions: permissionKey(),
      ...(selectionId ? { selectionId } : {}),
    });
    issued.add(prepared);
    return { ok: true, value: prepared };
  }
  function prepare(): Reply<PdfPreparedAgentAction> {
    if (annotationStore.getState().textSelection && !selection)
      return failure('stale', 'Capture the current PDF selection before launching');
    if (selection && !valid(selection.prepared))
      return failure('stale', 'The PDF selection changed');
    return makePrepared(selection?.prepared.selectionId);
  }
  function request(
    prepared: PdfPreparedAgentAction,
    action: { intent: 'compose' | 'send-preset'; presetId?: string },
  ): Reply<void> {
    if (!issued.has(prepared) || consumed.has(prepared))
      return failure('invalid', 'The PDF action was not prepared or was already used');
    if (!valid(prepared))
      return failure('stale', 'The PDF source, selection permissions or AI access changed');
    const preset = action.presetId ? resolvePdfAgentPreset(action.presetId) : undefined;
    const permissions = pdfPermissions();
    if ((preset?.id === 'pdf.rewrite' || preset?.id === 'pdf.redact') && !permissions.modify)
      return failure('forbidden', 'The PDF cannot be modified');
    if (preset?.id === 'pdf.fill-form' && !(permissions.fillForms && hasForm()))
      return failure('forbidden', 'The PDF has no form to fill');
    // Consume before the synchronous host call, including reentrant event handlers.
    consumed.add(prepared);
    return requestPdfAgentAction({
      ...(options.host ? { host: options.host } : {}),
      sessionId: options.sessionId,
      available: true,
      ...(prepared.selectionId ? { selectionId: prepared.selectionId } : {}),
      ...action,
    });
  }
  function sync() {
    if (disposed || active !== controller) return;
    if (
      selection &&
      (!valid(selection.prepared) ||
        !sameSelection(annotationStore.getState().textSelection, selection.native))
    )
      selection = null;
    const permissions = pdfPermissions();
    publish(
      Object.freeze({
        available: live(),
        canModify: permissions.modify,
        // Fill form needs a form as well as the permission.
        canFillForms: permissions.fillForms && hasForm(),
        selection,
        prepare,
        request,
      }),
    );
  }
  const controller = {
    ask(instruction: string) {
      if (!live()) return;
      const { sessionId } = options;
      options.host!.requestAgent({
        requestId: crypto.randomUUID(),
        sessionId,
        intent: 'send',
        instruction,
      });
    },
    capture(document: PdfDocument, native: TextSelection): Reply<void> {
      if (!live()) return failure('forbidden', 'The PDF agent entry is unavailable');
      const captured = capturePdfTextSelection(options.surface, document, native);
      if (!captured.ok) return captured;
      const prepared = makePrepared(captured.value.selectionId);
      if (!prepared.ok) return prepared;
      selection = Object.freeze({ native: Object.freeze({ ...native }), prepared: prepared.value });
      sync();
      return { ok: true, value: undefined };
    },
  };
  active = controller;
  const stopDocument = documentStore.subscribe(sync);
  const stopSelection = annotationStore.subscribe((state, previous) => {
    // Clearing on focus preserves a capture; a new native selection supersedes it.
    if (state.textSelection && state.textSelection !== previous.textSelection) selectionEpoch++;
    sync();
  });
  sync();
  return {
    /** EditorHandle.setAi: launches are clickable only while a provider is configured. */
    setAvailable(available: boolean) {
      if (disposed || access.available === available) return;
      access.available = available;
      access.generation++;
      sync();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopDocument();
      stopSelection();
      selection = null;
      if (active === controller) {
        active = undefined;
        publish(empty);
      }
    },
  };
}
