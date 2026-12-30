// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'Laraskan mengikut lebar (hingga 100%)',
  regions: 'Beralih antara bar atas dengan editor',
  statusBar: 'Bar status',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'Rakam melodi',
  humCountIn: 'Mula menyanyi selepas kiraan awal: {beats}',
  humRecording: 'Sedang merakam. Nyanyikan atau senandungkan satu baris melodi.',
  humLevel: 'Aras input',
  humStop: 'Henti',
  humAnalysing: 'Sedang mendengar melodi…',
  humSummary: '{notes} not dalam {bars} bar, dinyanyikan dalam nada {key}',
  humPreview: 'Not yang didengar, bar demi bar',
  humGrid: 'Grid',
  humEighths: 'Kuaver',
  humSixteenths: 'Semikuaver',
  humOctave: 'Oktaf',
  humOctaveDown: 'Turun satu oktaf',
  humOctaveUp: 'Naik satu oktaf',
  humAsSung: 'Seperti dinyanyikan',
  humAsSungTooltip: 'Tulis not seperti yang dinyanyikan tanpa melaraskannya mengikut skala nada',
  humToKey: 'Transposisikan ke nada dasar skor ({key})',
  humInsert: 'Sisipkan',
  humAgain: 'Rakam semula',
  humDenied:
    'Akses mikrofon ditolak. Benarkan penggunaan mikrofon untuk laman ini dalam tetapan laman pelayar, kemudian cuba lagi.',
  humNoMicrophone: 'Mikrofon tidak ditemui. Sambungkan mikrofon dan cuba lagi.',
  humUnsupported: 'Pelayar ini tidak dapat merakam daripada mikrofon.',
  humNothing:
    'Tiada melodi kedengaran. Nyanyikan atau senandungkan melodi sedikit lebih kuat, satu not pada satu masa.',
  humFailed: 'Melodi tidak dapat dirakam: {reason}',
  humFileTitle: 'Melodi daripada fail audio',
  humFileNote:
    'Hasilnya paling baik untuk satu suara atau satu alat muzik sahaja, manakala rakaman campuran penuh dengan iringan memberikan hasil yang kurang baik.',
  humFileTooLarge: 'Saiz {name} melebihi 16 MiB.',
  humFileTooLong:
    'Tempoh {name} melebihi 3 minit. Pilih rakaman lebih pendek yang mengandungi satu baris melodi sahaja.',
  humFileUndecodable:
    'Pelayar ini tidak dapat membaca {name}. Tukarkan fail kepada WAV atau FLAC dan cuba lagi.',
  humFileNothing: 'Tiada melodi kedengaran dalam {name}.',
  humFileFailed: 'Melodi dalam {name} tidak dapat ditulis sebagai not: {reason}',
  noteValues: 'Nilai not',
  noteValuesDouble: 'Gandakan',
  noteValuesHalve: 'Kurangkan separuh',
  noteValuesTooShort:
    'Sesetengah not sudah mempunyai nilai terpendek yang dapat ditulis (not 1/64), jadi nilai not tidak boleh dikurangkan separuh.',
  noteValuesTuplet: 'Tuplet akan merentasi garis bar. Ubah tuplet itu dahulu.',
  noteValuesRefused: 'Nilai not tidak boleh diubah di sini.',
  refStrip: 'Audio rujukan {name}',
  refDrag: 'Seret ke kiri atau kanan untuk melaraskan kedudukan rakaman mengikut garis bar',
  refMissing: 'Audio rujukan {name} tiada pada peranti ini',
  refChoose: 'Pilih fail…',
  refNotSame: 'Fail ini tidak sama dengan fail sebelumnya. Lagu kini menggunakan fail ini.',
  refListen: 'Dengar',
  refBoth: 'Kedua-duanya',
  refScoreOnly: 'Skor sahaja',
  refReferenceOnly: 'Rujukan sahaja',
  refMute: 'Bisukan rujukan',
  refVolume: 'Kelantangan rujukan',
  refBar1: 'Bar 1 bermula di sini',
  refDetectTempo: 'Kesan tempo daripada rakaman',
  refRemove: 'Buang',
  refFailed: 'Audio rujukan tidak dapat digunakan: {reason}',
  stemsTitle: 'Eksport stem',
  stemsFormat: 'Format',
  stemsMuted: 'Sertakan trek yang diredam',
  stemsNote:
    'ZIP dengan satu fail bagi setiap trek, semuanya sama panjang. Pemampat dan pengehad induk tidak digunakan supaya stem boleh diadun semula.',
  stemsTooBig:
    'stem akan bersaiz kira-kira {gb} GB, dan ZIPnya hanya boleh memuatkan 2 GB. MP3 lebih kecil, dan baris arahan GladOffice menulis setiap stem sebagai fail tersendiri',
  stemsLowered:
    'Satu trek terlalu kuat untuk failnya, jadi semua stem diperlahankan sebanyak {db} dB.',
} satisfies Record<keyof typeof en, string>
