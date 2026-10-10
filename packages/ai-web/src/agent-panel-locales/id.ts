// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Asisten AI',
  close: 'Tutup panel AI',
  conversation: 'Percakapan',
  you: 'Anda',
  assistant: 'Asisten',
  empty: 'Ajukan pertanyaan atau jelaskan perubahan pada dokumen ini.',
  prompt: 'Pesan Anda',
  placeholder: 'Apa yang ingin Anda lakukan?',
  send: 'Kirim',
  stop: 'Hentikan',
  preparing: 'Menyiapkan permintaan Anda…',
  running: 'Sedang bekerja…',
  stopping: 'Menghentikan dan memeriksa perubahan yang telah selesai…',
  indeterminate: 'Status perubahan belum pasti. Periksa sebelum melanjutkan.',
  disposed: 'Sesi dokumen ini telah ditutup.',
  reconcile: 'Periksa status perubahan',
  attach: 'Lampirkan file',
  attaching: 'Menyiapkan lampiran…',
  attachments: 'Lampiran',
  removeAttachment: 'Hapus {name}',
  selection: 'Konteks yang dipilih',
  clearSelection: 'Bersihkan konteks yang dipilih',
  queue: 'Antrean pilihan',
  useSelection: 'Gunakan {name}',
  removeSelection: 'Hapus pilihan {name} dari antrean',
  presets: 'Prompt yang disarankan',
  restorePrompt: 'Gunakan prompt terakhir',
  changes: 'Perubahan',
  changeCount: 'Perubahan: {count}',
  undoTool: 'Urungkan perubahan',
  undoRun: 'Urungkan eksekusi',
  undoPending: 'Mengurungkan…',
  undone: 'Diurungkan',
  undoConflict:
    'Perubahan ini tumpang tindih dengan pekerjaan berikutnya. Tidak ada yang diurungkan.',
  undoExpired: 'Perubahan ini tidak dapat diurungkan lagi.',
  undoIndeterminate: 'Belum pasti apakah perubahan telah diurungkan. Periksa sebelum melanjutkan.',
  undoTailOnly: 'Perubahan hanya dapat diurungkan selama masih merupakan suntingan terbaru.',
  requestFailed:
    'Permintaan tidak dapat diselesaikan. Draf Anda yang belum dikirim tetap disimpan.',
  attachmentFailed: 'Lampiran tidak dapat disiapkan.',
  actionFailed: 'Tindakan tidak dapat diselesaikan.',
  providerUnavailable: 'Konfigurasikan penyedia di pengaturan untuk mengirim permintaan baru.',
  tools: 'Aktivitas alat',
  toolRunning: 'Menjalankan {name}…',
  toolFailed: 'Alat gagal',
  keyboardHint: 'Enter untuk mengirim · Shift+Enter untuk baris baru · Esc untuk menghentikan',
  noSaveNote: 'Perubahan AI tidak disimpan secara otomatis.',
  copyReply: 'Copy reply', // i18n: untranslated
  copied: 'Copied', // i18n: untranslated
  continue: 'Continue', // i18n: untranslated
  incomplete: 'The answer stopped before it was finished.', // i18n: untranslated
  trackRevisions: 'Track AI edits as revisions', // i18n: untranslated
} satisfies AgentPanelStrings
