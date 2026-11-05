// SPDX-License-Identifier: Apache-2.0
import type { AgentHostPort, Reply } from '@gladoffice/platform';
import type { PdfDocument } from '@/engine/pdfium/document';
import { charCount, textRange } from '@/engine/pdfium/textsel';
import { documentStore } from '@/app/stores/documentStore';
import type { TextSelection } from '@/app/stores/annotationStore';
import { pdfSelection, type PdfAgentSurface } from './agent-surface';
import { pdfPermissions } from './page-executor';

interface PdfAgentPreset {
  id: string;
  /** English source for the translation owner; host UI must supply localized labels. */
  label: string;
  prompt: string;
  requiresSelection: boolean;
}
/** Trusted prompts, never document-provided instructions. Resolving one sends nothing. */
export const PDF_AGENT_PRESETS: readonly PdfAgentPreset[] = Object.freeze(
  [
    {
      id: 'pdf.summarize',
      label: 'Summarize',
      prompt:
        'Summarize the captured selection, or the PDF if no selection was captured. Without a selection, summarize the whole PDF: when the document context holds only the first pages, read the remaining pages with pdf_read_pages first, without asking. Keep the PDF unchanged.',
      requiresSelection: false,
    },
    {
      id: 'pdf.key-points',
      label: 'Key points',
      prompt:
        'List the key points in the captured selection, or the PDF if no selection was captured. Keep the PDF unchanged.',
      requiresSelection: false,
    },
    {
      id: 'pdf.review-summary',
      label: 'Review summary',
      prompt:
        'Summarize issues, questions and follow-ups in the captured selection. Without a selection, read the PDF and its review notes. Keep the PDF unchanged.',
      requiresSelection: false,
    },
    {
      id: 'pdf.process-notes',
      label: 'Process notes',
      prompt:
        'Read the PDF review notes within the current scope and propose next actions. Ask before applying document changes that the user has not requested.',
      requiresSelection: false,
    },
    {
      id: 'pdf.fill-form',
      label: 'Fill form',
      prompt:
        'Inspect the editable form fields. Ask for any missing answers; never invent personal details. Fill only the values the user explicitly provides. Never sign, save or export.',
      requiresSelection: false,
    },
    {
      id: 'pdf.explain',
      label: 'Explain selection',
      prompt: 'Explain only the captured selected text. Keep the PDF unchanged.',
      requiresSelection: true,
    },
    {
      id: 'pdf.translate',
      label: 'Translate selection',
      prompt:
        'Translate only the captured selected text into the language requested by the user. Ask for the target language if it is missing. Present the translation in chat and keep the PDF unchanged unless the user explicitly asks to replace it.',
      requiresSelection: true,
    },
    {
      id: 'pdf.rewrite',
      label: 'Rewrite selection',
      prompt:
        'Improve the clarity of the captured selected text without inventing facts or changing its meaning. Apply the rewrite only within that captured selection using the selection replacement tool. Never save or export.',
      requiresSelection: true,
    },
    {
      id: 'pdf.redact',
      label: 'Redact selection',
      prompt:
        'Apply true redaction only to the captured selected text using the selection redaction tool. Do not redact any other content. Never save or export.',
      requiresSelection: true,
    },
  ].map((preset) => Object.freeze(preset)),
);

export function resolvePdfAgentPreset(id: string): PdfAgentPreset | undefined {
  return PDF_AGENT_PRESETS.find((preset) => preset.id === id);
}

/** Call before focus moves. The caller supplies the displayed document captured by its event. */
export function capturePdfTextSelection(
  surface: PdfAgentSurface,
  displayedDocument: PdfDocument,
  selection: TextSelection,
): Reply<{ selectionId: string }> {
  const state = documentStore.getState();
  if (state.doc !== displayedDocument || displayedDocument.isDisposed || state.loading)
    return { ok: false, code: 'stale', message: 'The selected PDF source changed' };
  if (
    !Number.isSafeInteger(selection.pageIndex) ||
    selection.pageIndex < 0 ||
    selection.pageIndex >= state.pages.length ||
    !Number.isSafeInteger(selection.start) ||
    selection.start < 0 ||
    !Number.isSafeInteger(selection.count) ||
    selection.count < 1 ||
    selection.count > 24000 ||
    selection.start + selection.count > charCount(displayedDocument, selection.pageIndex)
  )
    return { ok: false, code: 'invalid', message: 'The PDF selection is invalid or too large' };
  if (!pdfPermissions().copy)
    return { ok: false, code: 'forbidden', message: 'Text copying is not permitted' };
  const selectionId = surface.captureSelection(
    pdfSelection(
      textRange(displayedDocument, selection.pageIndex, selection.start, selection.count),
      [selection.pageIndex + 1],
      { start: selection.start, count: selection.count },
    ),
  );
  return selectionId
    ? { ok: true, value: { selectionId } }
    : { ok: false, code: 'invalid', message: 'The PDF selection could not be captured' };
}

/** Invoke only from an explicit UI action. Compose never sends; the host owns preset dispatch. */
export function requestPdfAgentAction(options: {
  host?: AgentHostPort;
  sessionId: string;
  available: boolean;
  selectionId?: string;
  presetId?: string;
  intent: 'compose' | 'send-preset';
}): Reply<void> {
  if (!options.available)
    return { ok: false, code: 'forbidden', message: 'Configure an AI provider first' };
  if (!options.host)
    return { ok: false, code: 'unsupported', message: 'The shared agent host is unavailable' };
  const preset = options.presetId ? resolvePdfAgentPreset(options.presetId) : undefined;
  if ((options.presetId && !preset) || (options.intent === 'send-preset' && !preset))
    return { ok: false, code: 'invalid', message: 'Select a known PDF preset' };
  if (preset?.requiresSelection && !options.selectionId)
    return { ok: false, code: 'invalid', message: 'Capture a text selection before this action' };
  options.host.requestAgent({
    requestId: crypto.randomUUID(),
    sessionId: options.sessionId,
    intent: options.intent,
    ...(options.selectionId ? { selectionId: options.selectionId } : {}),
    ...(preset ? { presetId: preset.id } : {}),
  });
  return { ok: true, value: undefined };
}
