// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Jana gambar',
  fillTitle: 'Isian generatif',
  prompt: 'Perihalkan gambar',
  fillPrompt: 'Perihalkan apa yang hendak diletakkan dalam pilihan',
  shape: 'Bentuk',
  fromFrame: 'Bentuk bingkai',
  landscape: 'Landskap',
  square: 'Segi empat sama',
  portrait: 'Potret',
  model: 'ID model',
  cost: '“Jana” menghantar perihalan kepada {provider}, pembekal AI anda sendiri, yang mengenakan bayaran untuk gambar itu.',
  fillCost:
    '“Jana” menghantar perihalan dan bahagian gambar di sekitar pilihan kepada {provider}, pembekal AI anda sendiri, yang mengenakan bayaran untuk gambar itu.',
  generate: 'Jana',
  cancel: 'Batal',
  close: 'Tutup',
  started: 'Generating the picture…',
  working:
    'Menjana gambar… {seconds} s. {provider} mungkin masih mengenakan bayaran jika anda membatalkannya.',
  refused:
    '{provider} menolak perihalan ini mengikut peraturan kandungannya. Ubahnya dan cuba lagi.',
  noPicture:
    '{provider} tidak menghantar gambar. Perihalan itu mungkin ditolak: ubahnya dan cuba lagi.',
  changed:
    'Tetapan AI telah berubah, jadi tiada apa-apa dihantar. Tutup tetingkap ini dan cuba lagi.',
  change: 'Ubah gambar yang ada',
  changePrompt: 'Perihalkan apa yang hendak diubah',
  changeCost:
    '“Jana” menghantar perihalan dan gambar yang ada, seperti yang dikerat tetapi tanpa penapis dan bentuknya, kepada {provider}, pembekal AI anda sendiri, yang mengenakan bayaran untuk gambar itu.',
  count: 'Gambar untuk dipilih',
  each: '{provider} mengenakan bayaran untuk setiap gambar.',
  choose: 'Pilih gambar untuk digunakan. Yang lain tidak disimpan, dan Batal membuang semuanya.',
  option: 'Gambar {number}',
  unreadable: 'Gambar ini tidak dapat dibaca, jadi tiada apa-apa dihantar.',
} satisfies PictureStrings
