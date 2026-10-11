// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Pembantu AI',
  close: 'Tutup panel AI',
  conversation: 'Perbualan',
  you: 'Anda',
  assistant: 'Pembantu',
  empty: 'Tanya soalan atau terangkan perubahan pada dokumen ini.',
  prompt: 'Mesej anda',
  placeholder: 'Apa yang anda ingin lakukan?',
  send: 'Hantar',
  stop: 'Henti',
  preparing: 'Menyediakan permintaan anda…',
  running: 'Sedang bekerja…',
  stopping: 'Menghentikan dan menyemak perubahan yang telah selesai…',
  indeterminate: 'Status perubahan tidak pasti. Semak sebelum meneruskan.',
  disposed: 'Sesi dokumen ini telah ditutup.',
  reconcile: 'Semak status perubahan',
  attach: 'Lampirkan fail',
  attaching: 'Menyediakan lampiran…',
  attachments: 'Lampiran',
  removeAttachment: 'Alih keluar {name}',
  selection: 'Konteks yang dipilih',
  clearSelection: 'Kosongkan konteks yang dipilih',
  queue: 'Baris gilir pilihan',
  useSelection: 'Gunakan {name}',
  removeSelection: 'Alih keluar pilihan {name} daripada baris gilir',
  presets: 'Prom yang dicadangkan',
  restorePrompt: 'Gunakan prom terakhir',
  changes: 'Perubahan',
  changeCount: 'Perubahan: {count}',
  undoTool: 'Buat asal perubahan',
  undoRun: 'Buat asal pelaksanaan',
  undoPending: 'Sedang membuat asal…',
  undone: 'Telah dibuat asal',
  undoConflict: 'Perubahan ini bertindih dengan kerja kemudian. Tiada apa-apa yang dibuat asal.',
  undoExpired: 'Perubahan ini tidak lagi boleh dibuat asal.',
  undoIndeterminate: 'Tidak pasti sama ada perubahan telah dibuat asal. Semak sebelum meneruskan.',
  undoTailOnly: 'Buat asal hanya tersedia selagi perubahan ini masih merupakan suntingan terkini.',
  requestFailed: 'Permintaan tidak dapat diselesaikan. Draf anda yang belum dihantar dikekalkan.',
  attachmentFailed: 'Lampiran tidak dapat disediakan.',
  actionFailed: 'Tindakan tidak dapat diselesaikan.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Tetapkan pembekal dalam tetapan untuk menghantar permintaan baharu.',
  tools: 'Aktiviti alat',
  toolRunning: 'Menjalankan {name}…',
  toolFailed: 'Alat gagal',
  keyboardHint: 'Enter untuk menghantar · Shift+Enter untuk baris baharu · Esc untuk menghentikan',
  noSaveNote: 'Perubahan AI tidak disimpan secara automatik.',
  copyReply: 'Salin balasan',
  copied: 'Disalin',
  continue: 'Teruskan',
  incomplete: 'Jawapan terhenti sebelum selesai.',
  trackRevisions: 'Jejak suntingan AI sebagai perubahan',
} satisfies AgentPanelStrings
