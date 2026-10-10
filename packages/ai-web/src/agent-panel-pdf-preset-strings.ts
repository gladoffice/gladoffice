// SPDX-License-Identifier: Apache-2.0
/** Exact English label/prompt source from the trusted PDF registry. IDs are not translated. */
export const agentPanelPdfPresetEnglish = {
  'pdf.summarize': {
    label: 'Summarize',
    prompt:
      'Summarize the captured selection, or the PDF if no selection was captured. Read more pages only when the scope permits. Keep the PDF unchanged.',
  },
  'pdf.key-points': {
    label: 'Key points',
    prompt:
      'List the key points in the captured selection, or the PDF if no selection was captured. Keep the PDF unchanged.',
  },
  'pdf.review-summary': {
    label: 'Review summary',
    prompt:
      'Summarize issues, questions and follow-ups in the captured selection. Without a selection, read the PDF and its review notes. Keep the PDF unchanged.',
  },
  'pdf.process-notes': {
    label: 'Process notes',
    prompt:
      'Read the PDF review notes within the current scope and propose next actions. Ask before applying document changes that the user has not requested.',
  },
  'pdf.fill-form': {
    label: 'Fill form',
    prompt:
      'Inspect the editable form fields. Ask for any missing answers; never invent personal details. Fill only the values the user explicitly provides. Never sign, save or export.',
  },
  'pdf.explain': {
    label: 'Explain selection',
    prompt: 'Explain only the captured selected text. Keep the PDF unchanged.',
  },
  'pdf.translate': {
    label: 'Translate selection',
    prompt:
      'Translate only the captured selected text into the language requested by the user. Ask for the target language if it is missing. Present the translation in chat and keep the PDF unchanged unless the user explicitly asks to replace it.',
  },
  'pdf.rewrite': {
    label: 'Rewrite selection',
    prompt:
      'Improve the clarity of the captured selected text without inventing facts or changing its meaning. Apply the rewrite only within that captured selection using the selection replacement tool. Never save or export.',
  },
  'pdf.redact': {
    label: 'Redact selection',
    prompt:
      'Apply true redaction only to the captured selected text using the selection redaction tool. Do not redact any other content. Never save or export. Report that this operation has tail-only undo.',
  },
} as const

export type AgentPanelPdfPresetStrings = {
  [Id in keyof typeof agentPanelPdfPresetEnglish]: { label: string; prompt: string }
}
