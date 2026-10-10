// SPDX-License-Identifier: Apache-2.0
import type { AgentAccess, AgentHostPort, Reply } from '@gladoffice/platform';
import type { PdfDocument } from '@/engine/pdfium/document';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import {
  capturePdfTextSelection,
  requestPdfAgentAction,
  resolvePdfAgentPreset,
} from '@/app/ai/presets';
import { pdfPermissions } from '@/app/ai/page-executor';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore, type TextSelection } from '@/app/stores/annotationStore';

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
let active: { capture(document: PdfDocument, selection: TextSelection): Reply<void> } | undefined;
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
  const state = useDocumentStore.getState();
  return JSON.stringify([state.revision, state.pageRevisions]);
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

/** The root exposes this bound surface wrapper so access has one authoritative path. */
export function installPdfAgentEntry(options: {
  surface: PdfAgentSurface;
  sessionId: string;
  host?: AgentHostPort;
}) {
  let disposed = false;
  let access: AgentAccess = { generation: 0, available: false };
  let accessRequest = 0;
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
    const state = useDocumentStore.getState();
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
    const state = useDocumentStore.getState();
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
    if (useAnnotationStore.getState().textSelection && !selection)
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
    if (preset?.id === 'pdf.fill-form' && !permissions.fillForms)
      return failure('forbidden', 'PDF form filling is not permitted');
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
        !sameSelection(useAnnotationStore.getState().textSelection, selection.native))
    )
      selection = null;
    const permissions = pdfPermissions();
    publish(
      Object.freeze({
        available: live(),
        canModify: permissions.modify,
        canFillForms: permissions.fillForms,
        selection,
        prepare,
        request,
      }),
    );
  }
  const controller = {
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
  const stopDocument = useDocumentStore.subscribe(sync);
  const stopSelection = useAnnotationStore.subscribe((state, previous) => {
    // Clearing on focus preserves a capture; a new native selection supersedes it.
    if (state.textSelection && state.textSelection !== previous.textSelection) selectionEpoch++;
    sync();
  });
  const setAccess: PdfAgentSurface['setAccess'] = async (next) => {
    const ownRequest = ++accessRequest;
    // Never leave a launch clickable while revocation is settling in-flight edits.
    if (!next.available || next.generation !== access.generation) {
      access = { ...access, available: false };
      sync();
    }
    const result = await options.surface.setAccess(next);
    if (!disposed && ownRequest === accessRequest && result.ok) {
      access = { ...next };
      sync();
    }
    return result;
  };
  const methods = new Map<PropertyKey, unknown>();
  const surface = new Proxy(options.surface, {
    get(target, property) {
      if (property === 'setAccess') return setAccess;
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      if (!methods.has(property)) methods.set(property, value.bind(target));
      return methods.get(property);
    },
  });
  sync();
  return {
    surface,
    dispose() {
      if (disposed) return;
      disposed = true;
      accessRequest++;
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
