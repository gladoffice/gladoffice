// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Tego typu pliku nie można dołączyć. Dołącz pliki tekstowe, Word, Excel, PowerPoint lub PDF.',
  needsOcr: 'Włącz rozpoznawanie tekstu (OCR), aby dołączać obrazy.',
  fileTooLarge: 'Ten plik jest zbyt duży, aby go dołączyć.',
  totalTooLarge: 'Dołączone pliki są razem zbyt duże. Usuń jeden i spróbuj ponownie.',
  tooMany: 'Dołączono zbyt wiele plików. Usuń jeden i spróbuj ponownie.',
  unavailable: 'Załączniki są teraz niedostępne.',
  ocrToggle: 'Rozpoznawaj tekst na obrazach i zeskanowanych stronach (OCR, na tym urządzeniu)',
} satisfies AgentAttachmentStrings
