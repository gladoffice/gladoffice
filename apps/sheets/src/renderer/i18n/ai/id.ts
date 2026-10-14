// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const id = {
  aiOpenAssistant: 'Buka asisten AI',
  aiAskBtn: 'Tanya AI',
  aiCheckBtn: 'Pemeriksaan AI',
  aiCheckPrompt:
    'Periksa masalah di lembar ini: 1) kesalahan rumus (#REF!, #DIV/0!, dll.), rentang yang tidak mencakup seluruh data, kolom yang terlewat di baris total; 2) angka dan teks tercampur dalam satu kolom, format tanggal tidak konsisten, pencilan yang jelas dan baris duplikat; 3) total yang tidak cocok dengan rincian, kolom persentase yang jumlahnya tidak 100%. Daftarkan masalah yang ditemukan dan sarankan perbaikannya',
  aiAnalyzeBtn: 'Analisis AI',
  aiAnalyzePrompt: 'Analisis data di lembar ini dan rangkum temuan utama, tren, dan anomali',
  aiComposerPlaceholder: 'Minta AI menganalisis atau mengubah buku kerja ini…',
  aiSend: 'Kirim',
  aiCancel: 'Batal',
  aiToolWorkbookContext: 'Baca info buku kerja',
  aiToolReadRange: 'Baca rentang',
  aiToolReadRangeOf: 'Baca rentang {range}',
  aiToolAggregate: 'Agregasi rentang',
  aiToolAggregateOf: 'Agregasi rentang {range}',
  aiToolLoadGuide: 'Muat panduan',
  aiToolLoadGuideOf: 'Muat panduan {names}',
  aiToolReadFormats: 'Baca format',
  aiToolReadFormatsOf: 'Baca format {range}',
  aiToolSheetFeatures: 'Baca status fitur lembar',
  aiToolReadCells: 'Baca sel',
  aiToolReadCellsCount: 'Baca {count} sel',
  aiToolPropose: 'Buat rencana perubahan',
  aiToolCreateDocument: 'Buat file baru',
  aiToolFindCells: 'Cari sel',
  aiToolFindCellsOf: 'Ditemukan "{query}" ({count} kecocokan)',
  aiToolFindErrors: 'Pemindaian kesalahan rumus selesai ({count} ditemukan)',
  aiToolSelectRange: 'Pilih rentang',
  aiToolSelectRangeOf: '{range} dipilih',
  aiToolTracePrecedents: 'Lacak preseden',
  aiToolTracePrecedentsOf: 'Preseden {address} dilacak',
  aiToolTraceDependents: 'Lacak dependen',
  aiToolTraceDependentsOf: 'Dependen {address} dilacak ({count})',
} satisfies Record<keyof typeof zh, string>
