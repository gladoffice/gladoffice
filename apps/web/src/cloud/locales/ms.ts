// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive dibuka dalam tetingkap tersendiri.',
  cloudGoOn: 'Teruskan',
  cloudWaiting:
    'Teruskan dalam tetingkap Google. Tetingkap itu akan ditutup secara automatik apabila anda selesai.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'Buka semula tetingkap',
  cloudWindowDone: 'Selesai. Anda boleh menutup tetingkap ini.',
  cloudSaveWhere: 'Di mana dalam Google Drive fail ini hendak disimpan?',
  cloudMyDrive: 'Drive Saya',
  cloudChooseFolder: 'Pilih folder…',
  cloudChanged:
    '{name} telah diubah dalam Google Drive sejak dibuka di sini. Gantikan fail itu dengan versi anda atau simpan versi anda sebagai salinan?',
  cloudSaveCopy: 'Simpan sebagai salinan',
  cloudKept: 'Perubahan anda disimpan pada peranti ini.',
  cloudError_offline: 'Google Drive tidak dapat dihubungi. Semak sambungan.',
  'cloudError_signed-out': 'Google Drive menolak percubaan log masuk.',
  cloudError_gone:
    'Fail itu tiada lagi dalam Google Drive atau akaun Google ini tidak dapat membukanya.',
  cloudError_denied: 'Google Drive tidak membenarkan tindakan ini pada fail atau folder tersebut.',
  cloudError_busy: 'Google Drive sedang sibuk. Cuba lagi dalam beberapa minit.',
  cloudError_full: 'Ruang storan Google Drive ini sudah penuh.',
  'cloudError_google-format':
    'Ini ialah dokumen Google. Muat turunnya sebagai fail Office daripada Google Drive, kemudian buka fail itu.',
  'cloudError_too-large':
    'Fail melebihi 5 MB tidak boleh disimpan ke Google Drive dalam pelayar ini.',
  cloudError_unconfirmed: 'Google Drive tidak mengesahkan penerimaan keseluruhan fail.',
  cloudError_failed: 'Google Drive mengembalikan ralat.',
} satisfies Record<keyof typeof en, string>
