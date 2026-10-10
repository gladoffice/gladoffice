// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/ms.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Semakan AI',
    prompt:
      'Semak helaian ini untuk masalah: 1) ralat formula (#REF!, #DIV/0!, dll.), julat yang tidak meliputi semua data, lajur yang tertinggal dalam baris jumlah; 2) nombor dan teks bercampur dalam satu lajur, format tarikh tidak konsisten, nilai luar biasa yang ketara dan baris pendua; 3) jumlah yang tidak sepadan dengan perincian, lajur peratusan yang tidak berjumlah 100%. Senaraikan masalah yang ditemui dan cadangkan pembetulan',
  },
  'sheets.analyze': {
    label: 'Analisis AI',
    prompt: 'Analisis data dalam helaian ini dan rumuskan penemuan utama, arah aliran dan anomali',
  },
  'sheets.translate': {
    label: 'Terjemah',
    prompt:
      'Terjemahkan teks dalam julat terpilih ke {language} dan tulis semula ke sel yang sama.',
  },
} satisfies AgentPanelSheetsPresetStrings
