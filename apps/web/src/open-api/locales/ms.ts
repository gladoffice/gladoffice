// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'Halaman ini membuka fail yang dihantar oleh laman web lain kepada GladOffice. Tiada laman web yang sedang menghantar fail sekarang.',
  openHome: 'Pergi ke GladOffice',
  openWaiting: 'Menunggu fail daripada {site}…',
  openAsk: '{site} mahu membuka {name} dalam GladOffice',
  openAskMore:
    'Fail dibuka pada peranti ini. Apabila anda menyimpannya dalam GladOffice, fail yang disunting dihantar kembali ke {site}.',
  openOpen: 'Buka',
  openCancel: 'Batal',
  openDone: 'Selesai. Anda boleh menutup tab ini.',
  openKeep: 'Biarkan tab ini terbuka semasa anda menyunting',
  openKeepMore:
    '{name} dibuka dalam tab baharu. Apabila anda menyimpannya di sana, fail dihantar kembali ke {site} melalui tab ini.',
  openAgain: 'Buka lagi',
  openDownloadAsk: 'Muat turun {name} daripada {site} dan bukanya dalam GladOffice?',
  openDownloadMore:
    '{site} tahu bahawa anda memuat turun fail ini. Suntingan anda tidak dihantar kembali kepadanya.',
  openDownload: 'Muat turun',
  openLoading: 'Memuat turun {name} daripada {site}…',
  openReady: '{name} telah dimuat turun',
  openKeepHere: '{name} dibuka dalam tab baharu. Anda boleh menutup tab ini.',
  openFailed:
    '{name} tidak dapat dimuat turun. Fail mungkin sudah tiada, atau {site} tidak membenarkan laman web lain membacanya.',
  openTryAgain: 'Cuba lagi',
  sentGone: 'Fail itu sudah tiada di sana. Bukanya daripada laman web itu sekali lagi.',
  sentSavesBack: 'Menyimpan {name} akan menghantarnya kembali ke {site}.',
  send_closed:
    'Tab yang menghubungkan fail ini dengan {site} telah ditutup, jadi fail tidak dapat dihantar kembali. Perubahan anda disimpan pada peranti ini.',
  send_refused: '{site} tidak menerima fail itu. Perubahan anda disimpan pada peranti ini.',
  send_silent:
    '{site} tidak mengesahkan bahawa fail telah diterima. Perubahan anda disimpan pada peranti ini.',
} satisfies Record<keyof typeof en, string>
