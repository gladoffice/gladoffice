// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Jenis fail ini tidak boleh dilampirkan. Lampirkan fail teks, Word, Excel, PowerPoint atau PDF.',
  needsOcr: 'Hidupkan pengecaman teks (OCR) untuk melampirkan imej.',
  fileTooLarge: 'Fail ini terlalu besar untuk dilampirkan.',
  totalTooLarge:
    'Jumlah saiz fail yang dilampirkan terlalu besar. Alih keluar satu fail dan cuba lagi.',
  tooMany: 'Terlalu banyak fail dilampirkan. Alih keluar satu fail dan cuba lagi.',
  unavailable: 'Lampiran tidak tersedia buat masa ini.',
  ocrToggle: 'Kenali teks dalam imej dan halaman yang diimbas (OCR, pada peranti ini)',
} satisfies AgentAttachmentStrings
