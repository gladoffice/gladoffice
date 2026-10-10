// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Jenis file ini tidak dapat dilampirkan. Lampirkan file teks, Word, Excel, PowerPoint, atau PDF.',
  needsOcr: 'Aktifkan pengenalan teks (OCR) untuk melampirkan gambar.',
  fileTooLarge: 'File ini terlalu besar untuk dilampirkan.',
  totalTooLarge:
    'Total ukuran file yang dilampirkan terlalu besar. Hapus satu file lalu coba lagi.',
  tooMany: 'Terlalu banyak file yang dilampirkan. Hapus satu file lalu coba lagi.',
  unavailable: 'Lampiran tidak tersedia saat ini.',
  ocrToggle: 'Kenali teks pada gambar dan halaman hasil pindai (OCR, di perangkat ini)',
} satisfies AgentAttachmentStrings
