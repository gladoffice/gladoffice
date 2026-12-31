// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Masuk dengan {service}',
  useToken: 'Gunakan token akses saja',
  signedInAs: 'Masuk sebagai {name}',
  signedIn: 'Sudah masuk',
  signOut: 'Keluar',
  enterCode: 'Masukkan kode ini di GitHub:',
  copy: 'Salin',
  copied: 'Disalin',
  openService: 'Buka {service}',
  waiting: 'Menunggu {service}…',
  cancel: 'Batal',
  goBack: 'Kembali ke GladOffice. Anda dapat menutup halaman ini.',
  session: 'Keychain sistem tidak tersedia: status masuk disimpan sampai Anda menutup GladOffice.',
  failedDenied: 'Permintaan masuk ditolak.',
  failedExpired: 'Waktu untuk masuk sudah habis. Coba lagi.',
  failedPort:
    'Program lain di komputer ini menghalangi proses masuk. Tutup program itu, atau gunakan token akses.',
  failedOffline: '{service} tidak dapat dijangkau. Periksa koneksi Anda.',
  failedBusy: '{service} sedang sibuk. Coba lagi nanti.',
  failed: 'Gagal masuk: {error}',
  signedOut: 'Sesi masuk Anda telah berakhir. Masuk lagi.',
  repository: 'Repositori',
  chooseRepository: 'Pilih repositori',
  loading: 'Memuat…',
  createRepository: 'Buat repositori',
  allowRepository: 'Izinkan GladOffice memakai repositori',
  noRepository:
    'GladOffice belum boleh memakai repositori apa pun. Pilih satu di GitHub, atau buat dulu.',
  repositoryRefused:
    'GladOffice tidak boleh menulis ke repositori ini. Pilih lewat “Izinkan GladOffice memakai repositori”.',
  account: 'Akun',
  chooseAccount: 'Pilih akun',
  accountRefused:
    'Cloudflare tidak mengizinkan tindakan ini. Keluar, lalu masuk ke akun yang benar.',
  tokenPage: 'Buka halaman token di GitHub',
  tokenRepository: 'Pilih repositori di sana dan buat token.',
  tokenPaste: 'Tempel token di sini.',
  importSteps: 'Di sana, pilih GitHub dan {repository}, lalu tekan Save and Deploy.',
} satisfies Record<keyof typeof en, string>
