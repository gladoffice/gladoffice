// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Tento typ souboru nelze připojit. Připojte textové soubory, soubory Wordu, Excelu, PowerPointu nebo PDF.',
  needsOcr: 'Pro připojení obrázků zapněte rozpoznávání textu (OCR).',
  fileTooLarge: 'Tento soubor je k připojení příliš velký.',
  totalTooLarge: 'Připojené soubory jsou dohromady příliš velké. Jeden odeberte a zkuste to znovu.',
  tooMany: 'Je připojeno příliš mnoho souborů. Jeden odeberte a zkuste to znovu.',
  unavailable: 'Přílohy teď nejsou k dispozici.',
  ocrToggle: 'Rozpoznávat text v obrázcích a naskenovaných stránkách (OCR, v tomto zařízení)',
} satisfies AgentAttachmentStrings
