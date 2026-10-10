// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Dieser Dateityp kann nicht angehängt werden. Hängen Sie Text-, Word-, Excel-, PowerPoint- oder PDF-Dateien an.',
  needsOcr: 'Aktivieren Sie die Texterkennung (OCR), um Bilder anzuhängen.',
  fileTooLarge: 'Diese Datei ist zu groß, um angehängt zu werden.',
  totalTooLarge:
    'Die angehängten Dateien sind zusammen zu groß. Entfernen Sie eine und versuchen Sie es erneut.',
  tooMany: 'Es sind zu viele Dateien angehängt. Entfernen Sie eine und versuchen Sie es erneut.',
  unavailable: 'Anhänge sind derzeit nicht verfügbar.',
  ocrToggle: 'Text in Bildern und gescannten Seiten erkennen (OCR, auf diesem Gerät)',
} satisfies AgentAttachmentStrings
