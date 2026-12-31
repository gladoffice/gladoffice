// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Halaman ini membuka file yang dikirim situs web lain ke GladOffice. Saat ini tidak ada situs web yang mengirim file.',
  openHome: 'Buka GladOffice',
  openWaiting: 'Menunggu file dari {site}…',
  openAsk: '{site} ingin membuka {name} di GladOffice',
  openAskMore:
    'File dibuka di perangkat ini. Saat Anda menyimpannya di GladOffice, file yang sudah diedit dikirim kembali ke {site}.',
  openOpen: 'Buka',
  openCancel: 'Batal',
  openDone: 'Selesai. Anda dapat menutup tab ini.',
  openKeep: 'Biarkan tab ini terbuka selama Anda mengedit',
  openKeepMore:
    '{name} dibuka di tab baru. Saat Anda menyimpannya di sana, file dikirim kembali ke {site} melalui tab ini.',
  openAgain: 'Buka lagi',
  openDownloadAsk: 'Unduh {name} dari {site} dan buka di GladOffice?',
  openDownloadMore:
    '{site} mengetahui bahwa Anda mengunduh file ini. Editan Anda tidak dikirim kembali ke sana.',
  openDownload: 'Unduh',
  openLoading: 'Mengunduh {name} dari {site}…',
  openReady: '{name} sudah diunduh',
  openKeepHere: '{name} dibuka di tab baru. Anda dapat menutup tab ini.',
  openFailed:
    '{name} tidak dapat diunduh. File mungkin sudah tidak ada, atau {site} tidak mengizinkan situs web lain membacanya.',
  openTryAgain: 'Coba lagi',
  sentGone: 'File sudah tidak ada di sana. Buka lagi dari situs web tersebut.',
  sentSavesBack: 'Menyimpan {name} akan mengirimnya kembali ke {site}.',
  send_closed:
    'Tab yang menghubungkan file ini dengan {site} sudah ditutup, sehingga file tidak dapat dikirim kembali. Perubahan Anda tetap tersimpan di perangkat ini.',
  send_refused: '{site} tidak menerima file. Perubahan Anda tetap tersimpan di perangkat ini.',
  send_silent:
    '{site} tidak mengonfirmasi bahwa file sudah diterima. Perubahan Anda tetap tersimpan di perangkat ini.',
} satisfies Record<keyof typeof en, string>
