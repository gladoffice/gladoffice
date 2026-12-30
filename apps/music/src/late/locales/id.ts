// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Sesuaikan dengan lebar (maks. 100%)',
  regions: 'Beralih antara bilah atas dan editor',
  statusBar: 'Bilah status',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Rekam melodi',
  humCountIn: 'Mulai bernyanyi setelah hitungan awal: {beats}',
  humRecording: 'Sedang merekam. Nyanyikan atau senandungkan satu alur melodi.',
  humLevel: 'Level masukan',
  humStop: 'Berhenti',
  humAnalysing: 'Sedang mendengarkan melodi…',
  humSummary: '{notes} not dalam {bars} birama, dinyanyikan dalam nada dasar {key}',
  humPreview: 'Not yang terdengar, birama demi birama',
  humGrid: 'Kisi',
  humEighths: 'Not seperdelapan',
  humSixteenths: 'Not seperenam belas',
  humOctave: 'Oktaf',
  humOctaveDown: 'Turun satu oktaf',
  humOctaveUp: 'Naik satu oktaf',
  humAsSung: 'Sesuai nyanyian',
  humAsSungTooltip: 'Tulis not sesuai nyanyian tanpa menyesuaikannya ke tangga nada yang digunakan',
  humToKey: 'Transposisikan ke nada dasar partitur ({key})',
  humInsert: 'Sisipkan',
  humAgain: 'Rekam lagi',
  humDenied:
    'Akses mikrofon ditolak. Izinkan penggunaan mikrofon untuk situs ini di setelan situs pada peramban, lalu coba lagi.',
  humNoMicrophone: 'Mikrofon tidak ditemukan. Sambungkan mikrofon, lalu coba lagi.',
  humUnsupported: 'Peramban ini tidak dapat merekam dari mikrofon.',
  humNothing:
    'Tidak terdengar melodi. Nyanyikan atau senandungkan sedikit lebih keras, satu nada setiap kali.',
  humFailed: 'Melodi tidak dapat direkam: {reason}',
  humFileTitle: 'Melodi dari file audio',
  humFileNote:
    'Hasilnya paling baik untuk satu suara atau satu alat musik saja, sedangkan rekaman campuran lengkap dengan iringan memberi hasil yang buruk.',
  humFileTooLarge: 'Ukuran {name} lebih dari 16 MiB.',
  humFileTooLong:
    'Durasi {name} lebih dari 3 menit. Pilih rekaman yang lebih pendek dengan satu jalur melodi.',
  humFileUndecodable:
    'Browser ini tidak dapat membaca {name}. Konversi file ke WAV atau FLAC, lalu coba lagi.',
  humFileNothing: 'Tidak terdengar melodi dalam {name}.',
  humFileFailed: 'Melodi dalam {name} tidak dapat ditulis menjadi not: {reason}',
  noteValues: 'Nilai not',
  noteValuesDouble: 'Gandakan',
  noteValuesHalve: 'Bagi dua',
  noteValuesTooShort:
    'Sebagian not sudah bernilai paling pendek yang dapat ditulis (not 1/64), jadi nilai not tidak dapat dibagi dua.',
  noteValuesTuplet: 'Tuplet akan melintasi garis birama. Ubah tuplet terlebih dahulu.',
  noteValuesRefused: 'Nilai not tidak dapat diubah di sini.',
  refStrip: 'Audio referensi {name}',
  refDrag: 'Seret ke kiri atau kanan untuk menggeser rekaman terhadap garis birama',
  refMissing: 'Audio referensi {name} tidak ada di perangkat ini',
  refChoose: 'Pilih file…',
  refNotSame: 'File ini berbeda dari file sebelumnya. Lagu kini menggunakan file ini.',
  refListen: 'Dengarkan',
  refBoth: 'Keduanya',
  refScoreOnly: 'Partitur saja',
  refReferenceOnly: 'Referensi saja',
  refMute: 'Bisukan referensi',
  refVolume: 'Volume referensi',
  refBar1: 'Birama 1 mulai di sini',
  refDetectTempo: 'Deteksi tempo dari rekaman',
  refRemove: 'Hapus',
  refFailed: 'Audio referensi tidak dapat digunakan: {reason}',
  stemsTitle: 'Ekspor stem',
  stemsFormat: 'Format',
  stemsMuted: 'Sertakan trek yang dibisukan',
  stemsNote:
    'ZIP berisi satu file per trek, semuanya sama panjang. Kompresor dan pembatas master tidak diterapkan, sehingga stem dapat di-mix ulang.',
  stemsTooBig:
    'stem akan berukuran sekitar {gb} GB, sedangkan ZIP-nya hanya dapat menampung 2 GB. MP3 lebih kecil, dan baris perintah GladOffice menulis setiap stem sebagai file tersendiri',
  stemsLowered:
    'Ada trek yang terlalu keras untuk filenya, sehingga semua stem dipelankan {db} dB.',
} satisfies Record<keyof typeof en, string>
