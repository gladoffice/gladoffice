// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Buat gambar',
  fillTitle: 'Isian generatif',
  prompt: 'Deskripsikan gambar',
  fillPrompt: 'Deskripsikan apa yang akan diisikan ke area terpilih',
  shape: 'Bentuk',
  fromFrame: 'Bentuk bingkai',
  landscape: 'Lanskap',
  square: 'Persegi',
  portrait: 'Potret',
  model: 'ID model',
  cost: '“Buat” mengirim deskripsi ke {provider}, penyedia AI Anda sendiri, yang mengenakan biaya untuk gambarnya.',
  fillCost:
    '“Buat” mengirim deskripsi dan bagian gambar di sekitar area terpilih ke {provider}, penyedia AI Anda sendiri, yang mengenakan biaya untuk gambarnya.',
  generate: 'Buat',
  cancel: 'Batal',
  close: 'Tutup',
  started: 'Generating the picture…',
  working:
    'Membuat gambar… {seconds} dtk. {provider} mungkin tetap mengenakan biaya jika Anda membatalkan.',
  refused: '{provider} menolak deskripsi ini berdasarkan aturan kontennya. Ubah lalu coba lagi.',
  noPicture: '{provider} tidak mengirim gambar. Mungkin deskripsinya ditolak: ubah lalu coba lagi.',
  changed: 'Pengaturan AI berubah, jadi tidak ada yang dikirim. Tutup jendela ini lalu coba lagi.',
  change: 'Ubah gambar yang ada',
  changePrompt: 'Deskripsikan apa yang akan diubah',
  changeCost:
    '“Buat” mengirim deskripsi dan gambar yang ada, sesuai pangkasannya tetapi tanpa filter dan bentuknya, ke {provider}, penyedia AI Anda sendiri, yang mengenakan biaya untuk gambarnya.',
  count: 'Gambar untuk dipilih',
  each: '{provider} mengenakan biaya untuk setiap gambar.',
  choose:
    'Pilih gambar yang akan digunakan. Yang lain tidak disimpan, dan Batal membuang semuanya.',
  option: 'Gambar {number}',
  unreadable: 'Gambar ini tidak dapat dibaca, jadi tidak ada yang dikirim.',
} satisfies PictureStrings
