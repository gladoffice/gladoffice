// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'File ini dilindungi kata sandi. Simpan dulu tanpa kata sandi di Office, lalu buka di sini.',
  converterOffline:
    'Format ini memerlukan konverter dokumen, yang belum ada di perangkat ini. Sambungkan ke internet sekali untuk mengunduhnya, lalu coba lagi.',
  encryptionUnsupported:
    'File ini memakai enkripsi yang tidak dapat dibuka GladOffice. Simpan dulu tanpa kata sandi di Office.',
  encryptedDamaged: 'File yang dilindungi kata sandi ini rusak.',
  savedWithoutPassword:
    'File {format} disimpan tanpa kata sandi: hanya file Word, Excel, dan PowerPoint yang dapat mempertahankannya.',
  textInPdfPicture:
    'Pencarian dan penyalinan tidak menemukan teks ini di PDF, karena teks tersebut merupakan bagian dari gambar halaman: {texts}',
} satisfies Record<keyof typeof en, string>
