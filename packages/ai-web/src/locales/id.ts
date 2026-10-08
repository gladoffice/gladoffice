// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Penyedia AI dan pengaturan kunci lokal',
  byokTitle: 'Gunakan kunci Anda sendiri',
  byokNote:
    'GladOffice tidak memiliki server AI, akun, atau kredit. Hanya mengeklik Kirim yang menghubungi penyedia pilihan Anda dan dapat dikenai biaya API-nya.',
  provider: 'Penyedia',
  customProvider: 'Kustom kompatibel OpenAI',
  customBaseUrl: 'URL dasar API kustom',
  modelId: 'ID model',
  modelPlaceholder: 'Gunakan ID model dari penyedia Anda',
  apiKey: 'Kunci API',
  remember: 'Ingat kunci saya di browser ini',
  rememberNote:
    'Tidak dicentang: hanya di memori, dihapus saat halaman ini ditutup atau dimuat ulang. Dicentang: disimpan tanpa enkripsi di profil browser ini sampai Anda melupakannya atau menghapus data situs. Skrip dari origin ini dan ekstensi browser dapat mengaksesnya. Jangan pernah menggunakan kunci bersama.',
  useSettings: 'Gunakan pengaturan ini',
  forgetKey: 'Lupakan kunci',
  askTitle: 'Tanya AI',
  askNote:
    'Jawaban hanyalah saran. Periksa sebelum menggunakannya. Panel ini tidak mengedit dokumen secara otomatis.',
  conversation: 'Percakapan AI',
  yourMessage: 'Pesan Anda',
  promptPlaceholder: 'Tulis permintaan atau tempel teks yang ingin Anda mintai bantuan',
  includeContext: 'Sertakan teks dokumen saat ini dalam permintaan ini',
  send: 'Kirim ke penyedia',
  stop: 'Hentikan',
  storageUnavailable:
    'Penyimpanan browser tidak tersedia. Kunci masih dapat digunakan di memori jika diizinkan.',
  savedRemembered: 'Disimpan di browser ini. Tidak ada permintaan jaringan yang dibuat.',
  savedSession: 'Siap untuk sesi ini. Tidak ada permintaan jaringan yang dibuat.',
  sessionNotStored:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser dan kembali setelah dimuat ulang. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  saveFailed: 'Tidak dapat menyimpan pengaturan.',
  forgotten: 'Kunci dan percakapan ini telah dihapus.',
  forgetPartial:
    'Kunci dinonaktifkan untuk halaman ini, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  forgetFailed:
    'Penyimpanan browser tidak dapat dibersihkan. Hapus data situs ini di pengaturan browser.',
  chooseProviderFirst: 'Pilih penyedia dan terapkan pengaturan kunci di atas terlebih dahulu.',
  waitingFor: 'Menunggu {provider}…',
  you: 'Anda',
  ai: 'AI',
  noText: 'Tidak ada teks yang dikembalikan.',
  maxTokens: 'Penyedia berhenti di batas token keluaran.',
  requestFailed: 'Permintaan AI gagal.',
  help_anthropic:
    'Permintaan langsung menyertakan header direct-browser-access yang diwajibkan Anthropic. Kunci dan teks pilihan Anda hanya dikirim ke api.anthropic.com.',
  help_openai:
    'Permintaan langsung dikirim ke api.openai.com. OpenAI menyarankan agar kunci disimpan di sisi server; memakai kunci pribadi di browser membuatnya terlihat oleh skrip dan ekstensi. Dukungan CORS dapat berbeda menurut endpoint atau akun.',
  help_gemini:
    'Permintaan langsung dikirim ke generativelanguage.googleapis.com, dengan kunci di header, tidak pernah di URL. Google menyarankan agar kunci produksi disimpan di sisi server.',
  help_custom:
    'Gunakan endpoint yang Anda percayai. Endpoint harus mendukung POST /chat/completions dan permintaan preflight OPTIONS yang mengizinkan origin Anda, Content-Type, dan Authorization. GladOffice tidak dapat melewati CORS. HTTP hanya diizinkan untuk localhost atau 127.0.0.1, sesuai izin jaringan lokal browser.',
  error_provider: 'Pilih penyedia AI yang didukung.',
  error_key: 'Masukkan kunci API Anda sendiri.',
  error_model: 'Masukkan ID model dari penyedia Anda.',
  error_modelSpaces: 'ID model tidak boleh berisi spasi.',
  error_baseUrl: 'Masukkan URL dasar API kustom secara lengkap.',
  error_ipv6:
    'Untuk endpoint HTTP lokal, gunakan http://localhost atau http://127.0.0.1. HTTP melalui IPv6 diblokir oleh kebijakan keamanan browser.',
  error_https: 'Endpoint kustom harus menggunakan HTTPS (atau HTTP di localhost).',
  error_endpointParts: 'Endpoint tidak boleh berisi kredensial, parameter kueri, atau fragmen.',
} satisfies AiPanelStrings
