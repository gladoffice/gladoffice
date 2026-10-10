// SPDX-License-Identifier: Apache-2.0
/** User-facing attachment messages, one per `AgentAttachmentError` code, plus the OCR toggle. */
import type { Lang } from '@gladoffice/i18n'
import type { AgentAttachmentError, AgentAttachmentErrorCode } from './agent-attachments'

export const agentAttachmentEnglish = {
  unsupported:
    'This file type cannot be attached. Attach text, Word, Excel, PowerPoint or PDF files.',
  needsOcr: 'Turn on text recognition (OCR) to attach images.',
  fileTooLarge: 'This file is too large to attach.',
  totalTooLarge: 'The attached files are too large in total. Remove one and try again.',
  tooMany: 'Too many files are attached. Remove one and try again.',
  unavailable: 'Attachments are not available right now.',
  ocrToggle: 'Recognize text in images and scanned pages (OCR, on this device)',
} as const satisfies Record<AgentAttachmentErrorCode | 'ocrToggle', string>

export type AgentAttachmentKey = keyof typeof agentAttachmentEnglish
export type AgentAttachmentStrings = { [K in AgentAttachmentKey]: string }

/** Only bundled dictionaries load here. */
export async function loadAgentAttachmentStrings(lang: Lang): Promise<AgentAttachmentStrings> {
  if (lang === 'en') return agentAttachmentEnglish
  const dictionary = (await import(`./agent-attachments-locales/${lang}.ts`)) as {
    default: AgentAttachmentStrings
  }
  return dictionary.default
}

/** The localized message for a registration failure, or null for any other error. */
export function attachmentErrorMessage(
  error: unknown,
  strings: AgentAttachmentStrings,
): string | null {
  // Structural, so importing the strings never loads the registry module.
  const code = (error as Partial<AgentAttachmentError> | null)?.code
  return error instanceof Error &&
    error.name === 'AgentAttachmentError' &&
    typeof code === 'string' &&
    (code as string) !== 'ocrToggle' &&
    Object.hasOwn(strings, code)
    ? strings[code]
    : null
}
