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
  storageUnavailable:
    'Penyimpanan browser tidak tersedia. Kunci masih dapat digunakan di memori jika diizinkan.',
  savedRemembered: 'Disimpan di browser ini. Tidak ada permintaan jaringan yang dibuat.',
  savedSession: 'Siap untuk sesi ini. Tidak ada permintaan jaringan yang dibuat.',
  sessionNotStored:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser dan kembali setelah dimuat ulang. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  saveFailed: 'Tidak dapat menyimpan pengaturan.',
  forgotten: 'Kunci telah dihapus.',
  forgetPartial:
    'Kunci dinonaktifkan untuk halaman ini, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  forgetFailed:
    'Penyimpanan browser tidak dapat dibersihkan. Hapus data situs ini di pengaturan browser.',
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
  decisionsTitle: 'Keputusan',
  decisionsNote:
    'Beberapa langkah memilih, bukan menulis, misalnya menentukan tata letak yang sesuai. Model percakapan Anda menanganinya kecuali Anda memilih Jev, model pengambil keputusan, melalui OpenRouter.',
  decisionsChatModel: 'Gunakan model percakapan',
  decisionsJev: 'Jev melalui OpenRouter',
  openRouterKey: 'Kunci API OpenRouter',
  help_jev:
    'Permintaan keputusan lalu dikirim ke openrouter.ai dengan kunci ini, hanya saat suatu langkah memerlukannya. Kunci mengikuti pengaturan Ingat di atas.',
  error_decisionsKey: 'Masukkan kunci API OpenRouter Anda untuk Jev.',
  instructionsTitle: 'Instruksi',
  instructionsNote:
    'Instruksi tetap yang diikuti AI di satu editor, misalnya format angka atau aturan merek. Instruksi disimpan di browser ini dan dikirim bersama setiap permintaan dari editor tersebut.',
  instructionsEditor: 'Editor',
  instructionsText: 'Instruksi untuk editor ini',
  instructionsPlaceholder: 'Contoh: gunakan tanggal ISO dan dua angka desimal.',
  saveInstructions: 'Simpan instruksi',
  instructionsSaved: 'Disimpan di browser ini.',
  instructionsFailed: 'Instruksi tidak dapat disimpan.',
  editor_docs: 'Dokumen',
  editor_sheets: 'Spreadsheet',
  editor_slides: 'Presentasi',
  editor_pdf: 'PDF',
  editor_design: 'Desain, situs web, dan aplikasi',
  editor_code: 'Kode dan teks',
  editor_music: 'Musik',
  error_decisionsKeyRejected:
    'OpenRouter menolak kunci untuk keputusan Jev. Periksa kunci di pengaturan AI.',
  rememberDesktop: 'Ingat kunci saya di keychain sistem',
  rememberNoteDesktop:
    'Tidak dicentang: hanya di memori, dihapus saat GladOffice ditutup atau jendela ini dimuat ulang. Dicentang: disimpan di keychain sistem (Keychain di macOS, Credential Manager di Windows, Secret Service di Linux) sampai Anda melupakannya. Jangan pernah menggunakan kunci bersama.',
  storageUnavailableDesktop:
    'Keychain sistem tidak tersedia. Kunci masih dapat digunakan di memori.',
  savedRememberedDesktop: 'Disimpan di keychain sistem. Tidak ada permintaan jaringan yang dibuat.',
  sessionNotStoredDesktop:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di keychain sistem dan kembali setelah dimulai ulang. Hapus entri GladOffice di aplikasi keychain Anda untuk menghapusnya.',
  forgetPartialDesktop:
    'Kunci dinonaktifkan di jendela ini, tetapi kunci yang disimpan sebelumnya mungkin masih ada di keychain sistem. Hapus entri GladOffice di aplikasi keychain Anda untuk menghapusnya.',
  forgetFailedDesktop:
    'Keychain sistem tidak dapat dibersihkan. Hapus entri GladOffice di aplikasi keychain Anda.',
  help_customDesktop:
    'Gunakan endpoint yang Anda percayai. Endpoint harus mendukung POST /chat/completions. Aplikasi desktop mengirim permintaan sendiri, sehingga CORS tidak berlaku. HTTP hanya diizinkan untuk localhost atau 127.0.0.1.',
  decisionsNoteDesktop:
    'Beberapa langkah memilih, bukan menulis, misalnya menentukan tata letak yang sesuai. Model percakapan Anda menanganinya kecuali Anda memilih Jev, model pengambil keputusan, melalui OpenRouter atau TypeSafe.',
  decisionsJevTypeSafe: 'Jev melalui TypeSafe',
  typeSafeKey: 'Kunci API TypeSafe',
  help_jevTypeSafe:
    'Permintaan keputusan lalu dikirim ke api.typesafe.ai dengan kunci ini, hanya saat suatu langkah memerlukannya. Kunci mengikuti pengaturan Ingat di atas.',
  error_decisionsKeyTypeSafe: 'Masukkan kunci API TypeSafe Anda untuk Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe menolak kunci untuk keputusan Jev. Periksa kunci di pengaturan AI.',
  instructionsNoteApp:
    'Instruksi tetap yang diikuti AI di satu editor, misalnya format angka atau aturan merek. Instruksi disimpan di GladOffice pada perangkat ini dan dikirim bersama setiap permintaan dari editor tersebut.',
  instructionsSavedApp: 'Disimpan di perangkat ini.',
  rememberMobile: 'Ingat kunci saya di perangkat ini',
  rememberNoteMobile:
    'Tidak dicentang: hanya di memori, dihapus saat GladOffice ditutup. Dicentang: disimpan di penyimpanan aman perangkat ini (Android Keystore atau iOS Keychain) sampai Anda melupakannya. Jangan pernah menggunakan kunci bersama.',
  storageUnavailableMobile:
    'Penyimpanan aman di perangkat ini tidak tersedia. Kunci masih dapat digunakan di memori.',
  savedRememberedMobile:
    'Disimpan di penyimpanan aman perangkat ini. Tidak ada permintaan jaringan yang dibuat.',
  sessionNotStoredMobile:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di perangkat ini dan kembali setelah dimulai ulang. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda untuk menghapusnya.',
  forgetPartialMobile:
    'Kunci dinonaktifkan untuk sementara, tetapi kunci yang disimpan sebelumnya mungkin masih ada di perangkat ini. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda untuk menghapusnya.',
  forgetFailedMobile:
    'Penyimpanan aman di perangkat ini tidak dapat dibersihkan. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda.',
  help_customMobile:
    'Gunakan endpoint yang Anda percayai. Endpoint harus mendukung POST /chat/completions. Aplikasi mengirim permintaan sendiri, sehingga CORS tidak berlaku. HTTP hanya diizinkan untuk localhost atau 127.0.0.1.',
} satisfies AiPanelStrings
