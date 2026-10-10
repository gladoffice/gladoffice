// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const ms = {
  aiOpenAssistant: 'Buka pembantu AI',
  aiAskBtn: 'Tanya AI',
  aiCheckBtn: 'Semakan AI',
  aiCheckPrompt:
    'Semak helaian ini untuk masalah: 1) ralat formula (#REF!, #DIV/0!, dll.), julat yang tidak meliputi semua data, lajur yang tertinggal dalam baris jumlah; 2) nombor dan teks bercampur dalam satu lajur, format tarikh tidak konsisten, nilai luar biasa yang ketara dan baris pendua; 3) jumlah yang tidak sepadan dengan perincian, lajur peratusan yang tidak berjumlah 100%. Senaraikan masalah yang ditemui dan cadangkan pembetulan',
  aiAnalyzeBtn: 'Analisis AI',
  aiAnalyzePrompt:
    'Analisis data dalam helaian ini dan rumuskan penemuan utama, arah aliran dan anomali',
  aiComposerPlaceholder: 'Minta AI menganalisis atau mengubah buku kerja ini…',
  aiSend: 'Hantar',
  aiCancel: 'Batal',
  aiToolWorkbookContext: 'Baca maklumat buku kerja',
  aiToolReadRange: 'Baca julat',
  aiToolReadRangeOf: 'Baca julat {range}',
  aiToolAggregate: 'Agregat julat',
  aiToolAggregateOf: 'Agregat julat {range}',
  aiToolLoadGuide: 'Muatkan panduan',
  aiToolLoadGuideOf: 'Muatkan panduan {names}',
  aiToolReadFormats: 'Baca format',
  aiToolReadFormatsOf: 'Baca format {range}',
  aiToolSheetFeatures: 'Baca status ciri helaian',
  aiToolReadCells: 'Baca sel',
  aiToolReadCellsCount: 'Baca {count} sel',
  aiToolPropose: 'Jana pratonton perubahan',
  aiToolCreateDocument: 'Cipta fail baharu',
  aiToolCreatedDocument: '{name} dicipta',
  aiToolFindCells: 'Cari sel',
  aiToolFindCellsOf: 'Mencari "{query}" ({count} padanan)',
  aiToolFindErrors: 'Mengimbas ralat formula ({count})',
  aiToolSelectRange: 'Pilih julat',
  aiToolSelectRangeOf: 'Memilih {range}',
  aiToolTracePrecedents: 'Jejak presedens',
  aiToolTracePrecedentsOf: 'Presedens {address}',
  aiToolTraceDependents: 'Jejak dependen',
  aiToolTraceDependentsOf: 'Dependen {address} ({count})',
} satisfies Record<keyof typeof zh, string>
