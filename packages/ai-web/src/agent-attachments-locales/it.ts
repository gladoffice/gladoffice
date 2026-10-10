// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Questo tipo di file non può essere allegato. Allega file di testo, Word, Excel, PowerPoint o PDF.',
  needsOcr: 'Attiva il riconoscimento del testo (OCR) per allegare immagini.',
  fileTooLarge: 'Questo file è troppo grande per essere allegato.',
  totalTooLarge: 'I file allegati sono troppo grandi nel complesso. Rimuovine uno e riprova.',
  tooMany: 'Ci sono troppi file allegati. Rimuovine uno e riprova.',
  unavailable: 'Gli allegati non sono disponibili al momento.',
  ocrToggle:
    'Riconosci il testo nelle immagini e nelle pagine scansionate (OCR, su questo dispositivo)',
} satisfies AgentAttachmentStrings
