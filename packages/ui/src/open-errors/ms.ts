// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    'Fail ini dilindungi dengan kata laluan. Simpan dahulu tanpa kata laluan dalam Office, kemudian buka di sini.',
  converterOffline:
    'Format ini memerlukan penukar dokumen, yang belum ada pada peranti ini. Sambung ke Internet sekali untuk memuat turunnya, kemudian cuba lagi.',
  encryptionUnsupported:
    'Fail ini menggunakan penyulitan yang tidak dapat dibuka oleh GladOffice. Simpan dahulu tanpa kata laluan dalam Office.',
  encryptedDamaged: 'Fail yang dilindungi kata laluan ini rosak.',
  savedWithoutPassword:
    'Fail {format} disimpan tanpa kata laluan: hanya fail Word, Excel dan PowerPoint boleh mengekalkannya.',
  textInPdfPicture:
    'Carian dan salinan tidak menemui teks ini dalam PDF, kerana teks ini sebahagian daripada imej halaman: {texts}',
} satisfies Record<keyof typeof en, string>
