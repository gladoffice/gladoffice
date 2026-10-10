// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Ringkaskan',
    prompt:
      'Ringkaskan pilihan yang telah direkodkan, atau PDF jika tiada pilihan direkodkan. Baca halaman tambahan hanya apabila skop membenarkannya. Kekalkan PDF tanpa perubahan.',
  },
  'pdf.key-points': {
    label: 'Isi utama',
    prompt:
      'Senaraikan isi utama dalam pilihan yang telah direkodkan, atau PDF jika tiada pilihan direkodkan. Kekalkan PDF tanpa perubahan.',
  },
  'pdf.review-summary': {
    label: 'Ringkasan semakan',
    prompt:
      'Ringkaskan masalah, soalan dan tindakan susulan dalam pilihan yang telah direkodkan. Jika tiada pilihan, baca PDF dan ulasan semakannya. Kekalkan PDF tanpa perubahan.',
  },
  'pdf.process-notes': {
    label: 'Proses ulasan',
    prompt:
      'Baca ulasan semakan PDF dalam skop semasa dan cadangkan tindakan seterusnya. Minta persetujuan sebelum menerapkan perubahan dokumen yang tidak diminta oleh pengguna.',
  },
  'pdf.fill-form': {
    label: 'Isi borang',
    prompt:
      'Periksa medan borang yang boleh disunting. Tanya tentang jawapan yang belum diberikan; jangan sesekali mereka-reka butiran peribadi. Isi hanya nilai yang diberikan oleh pengguna secara jelas. Jangan sesekali menandatangani, menyimpan atau mengeksport.',
  },
  'pdf.explain': {
    label: 'Jelaskan pilihan',
    prompt: 'Jelaskan hanya teks terpilih yang telah direkodkan. Kekalkan PDF tanpa perubahan.',
  },
  'pdf.translate': {
    label: 'Terjemahkan pilihan',
    prompt:
      'Terjemahkan hanya teks terpilih yang telah direkodkan ke bahasa yang diminta oleh pengguna. Tanya bahasa sasaran jika tidak dinyatakan. Paparkan terjemahan dalam perbualan dan kekalkan PDF tanpa perubahan melainkan pengguna meminta penggantian teks secara jelas.',
  },
  'pdf.rewrite': {
    label: 'Tulis semula pilihan',
    prompt:
      'Tingkatkan kejelasan teks terpilih yang telah direkodkan tanpa mereka-reka fakta atau mengubah maknanya. Terapkan penulisan semula hanya dalam pilihan yang telah direkodkan itu dengan alat penggantian pilihan. Jangan sesekali menyimpan atau mengeksport.',
  },
  'pdf.redact': {
    label: 'Redaksi pilihan',
    prompt:
      'Terapkan redaksi yang benar-benar membuang kandungan hanya pada teks terpilih yang telah direkodkan dengan alat redaksi pilihan. Jangan lakukan redaksi pada kandungan lain. Jangan sesekali menyimpan atau mengeksport. Nyatakan bahawa operasi ini hanya boleh dibuat asal selagi masih merupakan suntingan terkini.',
  },
} satisfies AgentPanelPdfPresetStrings
