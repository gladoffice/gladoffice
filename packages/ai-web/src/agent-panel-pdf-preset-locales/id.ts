// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Ringkas',
    prompt:
      'Ringkas pilihan yang telah ditangkap, atau PDF jika tidak ada pilihan yang ditangkap. Baca halaman tambahan hanya jika cakupan mengizinkannya. Biarkan PDF tetap tidak berubah.',
  },
  'pdf.key-points': {
    label: 'Poin utama',
    prompt:
      'Daftarkan poin utama dalam pilihan yang telah ditangkap, atau PDF jika tidak ada pilihan yang ditangkap. Biarkan PDF tetap tidak berubah.',
  },
  'pdf.review-summary': {
    label: 'Ringkasan tinjauan',
    prompt:
      'Ringkas masalah, pertanyaan, dan tindak lanjut dalam pilihan yang telah ditangkap. Jika tidak ada pilihan, baca PDF dan komentar tinjauannya. Biarkan PDF tetap tidak berubah.',
  },
  'pdf.process-notes': {
    label: 'Proses komentar',
    prompt:
      'Baca komentar tinjauan PDF dalam cakupan saat ini dan usulkan tindakan berikutnya. Minta persetujuan sebelum menerapkan perubahan dokumen yang tidak diminta pengguna.',
  },
  'pdf.fill-form': {
    label: 'Isi formulir',
    prompt:
      'Periksa bidang formulir yang dapat diedit. Tanyakan jawaban yang belum tersedia; jangan pernah mengarang informasi pribadi. Isi hanya nilai yang diberikan pengguna secara eksplisit. Jangan pernah menandatangani, menyimpan, atau mengekspor.',
  },
  'pdf.explain': {
    label: 'Jelaskan pilihan',
    prompt: 'Jelaskan hanya teks terpilih yang telah ditangkap. Biarkan PDF tetap tidak berubah.',
  },
  'pdf.translate': {
    label: 'Terjemahkan pilihan',
    prompt:
      'Terjemahkan hanya teks terpilih yang telah ditangkap ke bahasa yang diminta pengguna. Tanyakan bahasa tujuan jika belum disebutkan. Sajikan terjemahan dalam percakapan dan biarkan PDF tetap tidak berubah kecuali pengguna secara eksplisit meminta penggantian teks.',
  },
  'pdf.rewrite': {
    label: 'Tulis ulang pilihan',
    prompt:
      'Perjelas teks terpilih yang telah ditangkap tanpa mengarang fakta atau mengubah maknanya. Terapkan penulisan ulang hanya dalam pilihan yang telah ditangkap tersebut menggunakan alat penggantian pilihan. Jangan pernah menyimpan atau mengekspor.',
  },
  'pdf.redact': {
    label: 'Sensor pilihan',
    prompt:
      'Terapkan penyensoran yang benar-benar menghapus konten hanya pada teks terpilih yang telah ditangkap menggunakan alat penyensoran pilihan. Jangan menyensor konten lain. Jangan pernah menyimpan atau mengekspor. Jelaskan bahwa operasi ini hanya dapat diurungkan selama masih merupakan suntingan terbaru.',
  },
} satisfies AgentPanelPdfPresetStrings
