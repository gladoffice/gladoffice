// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Daftar masuk dengan {service}',
  useToken: 'Guna token akses sebagai ganti',
  signedInAs: 'Didaftar masuk sebagai {name}',
  signedIn: 'Telah daftar masuk',
  signOut: 'Daftar keluar',
  enterCode: 'Masukkan kod ini di GitHub:',
  copy: 'Salin',
  copied: 'Disalin',
  openService: 'Buka {service}',
  waiting: 'Menunggu {service}…',
  cancel: 'Batal',
  goBack: 'Kembali ke GladOffice. Anda boleh menutup halaman ini.',
  session:
    'Rantai kunci sistem tidak tersedia: daftar masuk disimpan sehingga anda menutup GladOffice.',
  failedDenied: 'Daftar masuk ditolak.',
  failedExpired: 'Masa untuk daftar masuk sudah tamat. Cuba lagi.',
  failedPort:
    'Program lain pada komputer ini menghalang daftar masuk. Tutup program itu, atau guna token akses.',
  failedOffline: '{service} tidak dapat dihubungi. Semak sambungan anda.',
  failedBusy: '{service} sedang sibuk. Cuba lagi kemudian.',
  failed: 'Daftar masuk gagal: {error}',
  signedOut: 'Sesi daftar masuk anda telah tamat. Daftar masuk semula.',
  repository: 'Repositori',
  chooseRepository: 'Pilih repositori',
  loading: 'Memuatkan…',
  createRepository: 'Cipta repositori',
  allowRepository: 'Benarkan GladOffice menggunakan repositori',
  noRepository:
    'GladOffice belum dibenarkan menggunakan mana-mana repositori. Pilih satu di GitHub, atau cipta satu dahulu.',
  repositoryRefused:
    'GladOffice tidak dibenarkan menulis ke repositori ini. Pilih melalui “Benarkan GladOffice menggunakan repositori”.',
  account: 'Akaun',
  chooseAccount: 'Pilih akaun',
  accountRefused:
    'Cloudflare tidak membenarkan tindakan ini. Daftar keluar, kemudian daftar masuk ke akaun yang betul.',
  tokenPage: 'Buka halaman token di GitHub',
  tokenRepository: 'Pilih repositori di sana dan cipta token.',
  tokenPaste: 'Tampal token di sini.',
  importSteps: 'Di sana, pilih GitHub dan {repository}, kemudian tekan Save and Deploy.',
} satisfies Record<keyof typeof en, string>
