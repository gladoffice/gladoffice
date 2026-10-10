// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/id.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Pemeriksaan AI',
    prompt:
      'Periksa masalah di sheet ini: 1) kesalahan rumus (#REF!, #DIV/0!, dll.), rentang yang tidak mencakup seluruh data, kolom yang terlewat di baris total; 2) angka dan teks tercampur dalam satu kolom, format tanggal tidak konsisten, pencilan yang jelas dan baris duplikat; 3) total yang tidak cocok dengan rincian, kolom persentase yang jumlahnya tidak 100%. Daftarkan masalah yang ditemukan dan sarankan perbaikannya',
  },
  'sheets.analyze': {
    label: 'Analisis AI',
    prompt: 'Analisis data di sheet ini dan rangkum temuan utama, tren, dan anomali',
  },
  'sheets.translate': {
    label: 'Terjemahkan',
    prompt:
      'Terjemahkan teks dalam rentang terpilih ke {language} dan tulis kembali ke sel yang sama.',
  },
} satisfies AgentPanelSheetsPresetStrings
