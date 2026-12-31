// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive akan terbuka di jendela tersendiri.',
  cloudGoOn: 'Lanjut',
  cloudWaiting: 'Lanjutkan di jendela Google. Setelah selesai, jendela itu akan tertutup otomatis.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Buka lagi jendelanya',
  cloudWindowDone: 'Selesai. Anda dapat menutup jendela ini.',
  cloudSaveWhere: 'Di mana file ini akan disimpan di Google Drive?',
  cloudMyDrive: 'Drive Saya',
  cloudChooseFolder: 'Pilih folder…',
  cloudChanged:
    '{name} telah diubah di Google Drive sejak dibuka di sini. Ganti dengan versi Anda atau simpan versi Anda sebagai salinan?',
  cloudSaveCopy: 'Simpan sebagai salinan',
  cloudKept: 'Perubahan Anda tetap tersimpan di perangkat ini.',
  cloudError_offline: 'Google Drive tidak dapat diakses. Periksa koneksi Anda.',
  'cloudError_signed-out': 'Google Drive menolak upaya masuk.',
  cloudError_gone:
    'File ini sudah tidak ada di Google Drive atau tidak dapat dibuka dengan akun Google ini.',
  cloudError_denied: 'Google Drive tidak mengizinkan tindakan ini pada file atau folder tersebut.',
  cloudError_busy: 'Google Drive sedang sibuk. Coba lagi dalam beberapa menit.',
  cloudError_full: 'Ruang penyimpanan Google Drive ini sudah penuh.',
  'cloudError_google-format':
    'Ini dokumen Google. Unduh dari Google Drive sebagai file Office, lalu buka file hasil unduhan.',
  'cloudError_too-large':
    'File berukuran lebih dari 5 MB tidak dapat disimpan ke Google Drive melalui browser ini.',
  cloudError_unconfirmed: 'Google Drive tidak mengonfirmasi bahwa file diterima secara utuh.',
  cloudError_failed: 'Google Drive mengembalikan pesan kesalahan.',
} satisfies Record<keyof typeof en, string>
