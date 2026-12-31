// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Tentang {topic}',
  notReady:
    'Pengaturan telah disimpan, tetapi asisten AI tetap nonaktif sampai uji koneksi berhasil.',
  byokNote:
    'GladOffice tidak memiliki server AI, akun, atau kredit sendiri. Hanya “Gunakan pengaturan ini”, “Uji koneksi”, “Kirim”, dan perintah AI yang Anda mulai yang menghubungi penyedia pilihan Anda, yang dapat mengenakan biaya penggunaan.',
  provider: 'Penyedia',
  customProvider: 'Kustom kompatibel OpenAI',
  customBaseUrl: 'URL dasar API kustom',
  hostsLabel: 'Host lain yang boleh dihubungi aplikasi (satu per baris)',
  hostsNote: 'Host yang ditambahkan berlaku setelah Anda memuat ulang halaman.',
  hostNotAllowed:
    'Halaman ini tidak diizinkan terhubung ke {host}. Tambahkan di “Host lain yang boleh dihubungi aplikasi”, lalu muat ulang halaman.',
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
  savedRemembered:
    'Disimpan di browser ini. Tidak ada yang dikirim sampai Anda menekan Kirim atau Uji koneksi, atau memulai perintah AI.',
  savedSession:
    'Siap. Kunci disimpan sampai halaman ini ditutup atau dimuat ulang. Tidak ada yang dikirim sampai Anda menekan Kirim atau Uji koneksi, atau memulai perintah AI.',
  sessionNotStored:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser dan kembali setelah dimuat ulang. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  saveFailed: 'Tidak dapat menyimpan pengaturan.',
  forgotten: 'Kunci telah dihapus.',
  forgetPartial:
    'Kunci dinonaktifkan untuk halaman ini, tetapi kunci yang disimpan sebelumnya mungkin masih ada di penyimpanan browser. Hapus data situs ini di pengaturan browser untuk menghapusnya.',
  forgetFailed:
    'Penyimpanan browser tidak dapat dibersihkan. Hapus data situs ini di pengaturan browser.',
  help_anthropic:
    'Permintaan langsung menuju api.anthropic.com. Kunci Anda dan teks yang Anda kirim hanya menuju ke sana.',
  help_openai:
    'Permintaan langsung menuju api.openai.com. Kunci tetap berada di browser ini, tempat skrip dan ekstensi lain di situs ini dapat membacanya, jadi gunakan kunci yang dapat Anda cabut.',
  help_gemini:
    'Permintaan langsung menuju generativelanguage.googleapis.com. Kunci dikirim lewat header, tidak pernah lewat alamat.',
  help_custom:
    'Untuk layanan apa pun yang bekerja seperti API chat OpenAI. Masukkan URL dasarnya, yang biasanya berakhir dengan /v1. Layanan harus menerima permintaan dari halaman web; Uji koneksi akan memberi tahu Anda jika tidak. http:// biasa hanya berfungsi untuk localhost.',
  error_provider: 'Pilih penyedia AI yang didukung.',
  error_key: 'Masukkan kunci API Anda sendiri.',
  error_model: 'Masukkan ID model dari penyedia Anda.',
  error_modelSpaces: 'ID model tidak boleh berisi spasi.',
  error_baseUrl: 'Masukkan URL dasar layanan secara lengkap, misalnya https://api.example.com/v1.',
  error_ipv6:
    'Untuk endpoint HTTP lokal, gunakan http://localhost atau http://127.0.0.1. HTTP melalui IPv6 diblokir oleh kebijakan keamanan browser.',
  error_https: 'Endpoint kustom harus menggunakan HTTPS (atau HTTP di localhost).',
  error_endpointParts: 'Endpoint tidak boleh berisi kredensial, parameter kueri, atau fragmen.',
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
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Ingat kunci saya di keychain sistem',
  rememberNoteDesktop:
    'Tidak dicentang: hanya di memori, dihapus saat GladOffice ditutup atau jendela ini dimuat ulang. Dicentang: disimpan di keychain sistem (Keychain di macOS, Credential Manager di Windows, Secret Service di Linux) sampai Anda melupakannya. Jangan pernah menggunakan kunci bersama.',
  storageUnavailableDesktop:
    'Keychain sistem tidak tersedia. Kunci masih dapat digunakan di memori.',
  savedRememberedDesktop:
    'Disimpan di keychain sistem. Tidak ada yang dikirim sampai Anda menekan Kirim atau Uji koneksi, atau memulai perintah AI.',
  sessionNotStoredDesktop:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di keychain sistem dan kembali setelah dimulai ulang. Hapus entri GladOffice di aplikasi keychain Anda untuk menghapusnya.',
  forgetPartialDesktop:
    'Kunci dinonaktifkan di jendela ini, tetapi kunci yang disimpan sebelumnya mungkin masih ada di keychain sistem. Hapus entri GladOffice di aplikasi keychain Anda untuk menghapusnya.',
  forgetFailedDesktop:
    'Keychain sistem tidak dapat dibersihkan. Hapus entri GladOffice di aplikasi keychain Anda.',
  help_customDesktop:
    'Untuk layanan apa pun yang bekerja seperti API chat OpenAI. Masukkan URL dasarnya, yang biasanya berakhir dengan /v1. http:// biasa hanya berfungsi untuk localhost.',
  instructionsNoteApp:
    'Instruksi tetap yang diikuti AI di satu editor, misalnya format angka atau aturan merek. Instruksi disimpan di GladOffice pada perangkat ini dan dikirim bersama setiap permintaan dari editor tersebut.',
  instructionsSavedApp: 'Disimpan di perangkat ini.',
  rememberMobile: 'Ingat kunci saya di perangkat ini',
  rememberNoteMobile:
    'Tidak dicentang: hanya di memori, dihapus saat GladOffice ditutup. Dicentang: disimpan di penyimpanan aman perangkat ini (Android Keystore atau iOS Keychain) sampai Anda melupakannya. Jangan pernah menggunakan kunci bersama.',
  storageUnavailableMobile:
    'Penyimpanan aman di perangkat ini tidak tersedia. Kunci masih dapat digunakan di memori.',
  savedRememberedMobile:
    'Disimpan di penyimpanan aman perangkat ini. Tidak ada yang dikirim sampai Anda menekan Kirim atau Uji koneksi, atau memulai perintah AI.',
  sessionNotStoredMobile:
    'Siap untuk sesi ini. Kunci baru tidak disimpan, tetapi kunci yang disimpan sebelumnya mungkin masih ada di perangkat ini dan kembali setelah dimulai ulang. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda untuk menghapusnya.',
  forgetPartialMobile:
    'Kunci dinonaktifkan untuk sementara, tetapi kunci yang disimpan sebelumnya mungkin masih ada di perangkat ini. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda untuk menghapusnya.',
  forgetFailedMobile:
    'Penyimpanan aman di perangkat ini tidak dapat dibersihkan. Bersihkan penyimpanan GladOffice di pengaturan perangkat Anda.',
  help_customMobile:
    'Untuk layanan apa pun yang bekerja seperti API chat OpenAI. Masukkan URL dasarnya, yang biasanya berakhir dengan /v1. http:// biasa hanya berfungsi untuk localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Permintaan langsung menuju api.deepseek.com. Buat kunci di platform.deepseek.com. deepseek-flash dapat membaca gambar, jadi ia bisa melihat halaman yang sudah dirender; deepseek-v4-pro hanya membaca teks.',
  help_openrouter:
    'Permintaan langsung menuju openrouter.ai, yang meneruskannya ke model pilihan Anda. Buat kunci di openrouter.ai; Uji koneksi menampilkan daftar ID modelnya.',
  thinkingMode: 'Berpikir',
  thinkingAuto: 'Otomatis (sesuai editor)',
  thinkingOn: 'Selalu aktif',
  thinkingOff: 'Selalu nonaktif',
  thinkingModeNote:
    'Berpikir lebih lambat, tetapi lebih sedikit kesalahan. Mode Otomatis membuat model berpikir di dokumen, spreadsheet, PDF, dan kode, yang mengutamakan akurasi, serta menjawab lebih cepat di desain, situs web, aplikasi, presentasi, dan musik.',
  pictures: 'Model ini dapat membaca gambar',
  picturesNote:
    'Centang jika model menerima gambar (halaman yang dirender, gambar terlampir, anotasi). Uji koneksi mencentangnya jika penyedia menyatakannya.',
  modelReadsPictures: 'membaca gambar',
  modelTextOnly: 'hanya teks',
  testConnection: 'Uji koneksi',
  testing: 'Menguji koneksi…',
  testOk: 'Terhubung. Kunci berfungsi dan model “{model}” tersedia.',
  testPictures: 'Model ini dapat membaca gambar, jadi bisa melihat halaman yang sudah dirender.',
  testNoPictures:
    'Model ini tidak dapat membaca gambar, jadi tidak bisa melihat halaman yang sudah dirender.',
  testModelMissing:
    'Terhubung dan kunci berfungsi, tetapi penyedia ini tidak mencantumkan model “{model}”. Pilih salah satu ID modelnya.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Penyedia menolak kunci API. Periksa apakah Anda menyalin seluruh kunci dan kunci itu masih aktif.',
  problem_rateLimit:
    'Batas laju atau kuota penyedia tercapai. Tunggu sebentar, atau periksa paket dan saldo Anda di penyedia.',
  problem_notFound:
    'Tidak ada yang ditemukan di alamat ini. Periksa URL dasar: biasanya berakhir dengan /v1, tanpa /chat/completions.',
  problem_model: 'Penyedia tidak mengenal ID model ini. Periksa ID model di Pengaturan AI.',
  problem_tooLarge:
    'Permintaan terlalu besar untuk model. Mulai percakapan baru, atau lampirkan lebih sedikit file atau file yang lebih kecil.',
  problem_badRequest:
    'Penyedia menolak permintaan. Periksa ID model di Pengaturan AI; beberapa model tidak menerima gambar atau alat.',
  problem_server: 'Penyedia mengalami masalah di sisinya. Coba lagi sebentar lagi.',
  problem_unreachable:
    'Penyedia tidak dapat dihubungi. Periksa koneksi dan alamatnya. Beberapa layanan tidak menerima permintaan dari halaman web.',
  problem_unreachableDesktop:
    'Penyedia tidak dapat dihubungi. Periksa koneksi dan alamatnya di Pengaturan AI.',
  problem_connectionLost: 'Koneksi ke penyedia terputus sebelum jawaban selesai. Coba lagi.',
  problem_invalidResponse:
    'Penyedia mengirim jawaban yang tidak dapat dibaca GladOffice. Coba lagi; jika terus terjadi, coba model lain.',
  localAgent: 'Agen lokal (ACP)',
  help_acp:
    'Mode ini menggunakan agen pemrograman yang Anda instal di komputer ini. Anda perlu masuk ke akun agen tersebut. Biaya penggunaan tercakup dalam langganan agen. GladOffice hanya menjalankan agen saat Anda menekan Kirim.',
  acpAgent: 'Agen',
  acpCustomAgent: 'Agen kustom',
  acpCommand: 'Perintah',
  acpTermsNote: 'Penggunaan agen di sini tunduk pada ketentuan penyedianya.',
  acpChecking: 'Mencari agen…',
  acpFound: 'Ditemukan: {path}',
  acpNotFound: 'Agen tidak ditemukan di komputer ini. Instal agen:',
  acpLogin: 'Lalu masuk ke akun agen:',
  acpNeedsExtension: 'Memerlukan ekstensi browser dan konektor GladOffice.',
  acpConnectorLink: 'Dapatkan ekstensi dan konektor',
  acpSetup: 'Lalu siapkan konektor:',
  acpNeedsConnector: 'Konektor GladOffice diperlukan. Siapkan dengan cara berikut:',
  copyCommand: 'Salin',
  commandCopied: 'Disalin',
  error_agent: 'Pilih agen lokal.',
  acpProblem_noHost:
    'Untuk memakai agen lokal, gunakan ekstensi browser dan konektor GladOffice atau aplikasi desktop. Lihat Pengaturan AI.',
  acpProblem_notFound:
    'Perintah untuk menjalankan agen tidak ditemukan di komputer ini. Lihat Pengaturan AI.',
  acpProblem_noConnector:
    'Agen tidak dapat terhubung ke GladOffice karena konektor belum disiapkan. Lihat Pengaturan AI.',
  acpProblem_start: 'Agen gagal dijalankan atau tidak merespons.',
  acpProblem_login: 'Masuk ke akun agen melalui terminal, lalu coba lagi:',
  acpProblem_exited: 'Agen berhenti tiba-tiba. Coba lagi.',
  acpProblem_refused: 'Agen menolak permintaan.',
  acpProblem_protocol: 'Agen mengirim jawaban yang tidak dapat dibaca GladOffice.',
  acpProblem_off:
    'Fitur agen lokal nonaktif atau agen ini belum dicentang. Aktifkan di pengaturan ekstensi GladOffice.',
  acpProblem_offDesktop:
    'Fitur agen lokal nonaktif atau agen ini belum dicentang. Aktifkan di Pengaturan AI, pada bagian “Agen lokal di komputer ini”.',
  acpOff: 'Aktifkan opsi ini di pengaturan ekstensi GladOffice.',
  acpOffDesktop: 'Aktifkan opsi ini pada bagian “Agen lokal di komputer ini” di bawah.',
  acpNoneTicked: 'Centang agen di pengaturan ekstensi GladOffice.',
  acpNoneTickedDesktop: 'Centang agen di bawah.',
  acpOpenSettings: 'Buka pengaturan ekstensi',
  acpLocalTitle: 'Agen lokal di komputer ini',
  acpSwitch: 'Izinkan GladOffice menggunakan agen AI lokal',
  acpNoticeLead:
    'Jika opsi ini aktif, halaman GladOffice dapat menjalankan agen AI di komputer ini sesuai pilihan Anda di bawah. Agen tersebut menggunakan akun dan langganan Anda untuk mengedit dokumen Anda.',
  acpNoticeTrust:
    'Anda harus memercayai gladoffice.com karena kode yang berjalan di situs tersebut dapat menjalankan agen yang Anda centang dan menanggapi permintaan izin dari agen tersebut atas nama Anda.',
  acpNoticeTerms:
    'Sebelum memakai agen, periksa apakah ketentuan penyedianya mengizinkan aplikasi pihak ketiga menggunakan langganan Anda dengan cara ini. Sebagian penyedia melarangnya. Misalnya, langganan Claude dari Anthropic tidak dapat digunakan di sini.',
  acpNoticeResponsible:
    'Anda bertanggung jawab atas konsekuensi pelanggaran ketentuan penyedia, misalnya jika akun Anda dibatasi atau ditutup.',
  acpNoticeTurnOff: 'Nonaktifkan opsi ini saat tidak diperlukan.',
  acpUnderstand: 'Saya mengerti',
  acpAllowed: 'Agen yang boleh dijalankan oleh GladOffice',
  acpSaveFailed: 'Pengaturan gagal disimpan.',
  acpSaved: 'Berhasil disimpan.',
  acpSaveCancelled: 'Penyimpanan dibatalkan. Tidak ada perubahan.',
  copyPromptProvider: 'Salin prompt ke alat AI saya (melalui MCP)',
  help_prompt:
    'Tidak ada yang dikirim dari sini. Setiap tindakan AI menyalin prompt. Tempel prompt itu ke alat AI Anda sendiri yang terhubung ke server MCP GladOffice. Alat tersebut akan mengedit dokumen yang terbuka. Siapkan koneksi dengan menjalankan perintah “npx gladoffice setup”.',
  problem_offline:
    'Opsi Bekerja sepenuhnya luring aktif di Pengaturan, jadi tidak ada yang dikirim. Nonaktifkan opsi ini untuk menggunakan penyedia ini.',
  acpProblem_offline:
    'Opsi Bekerja sepenuhnya luring aktif di Pengaturan, jadi agen lokal tidak dijalankan. Nonaktifkan opsi ini untuk menggunakan agen lokal.',
  encryptKey: 'Enkripsi kunci API dengan frasa sandi',
  encryptKeyNote:
    'Kunci disimpan dalam bentuk terenkripsi. Aplikasi meminta frasa sandi sekali per halaman, sebelum permintaan pertama. Frasa sandi yang terlupa tidak dapat dipulihkan. Pilih “Lupakan kunci”, lalu masukkan kembali kunci API Anda.',
  passphrase: 'Frasa sandi',
  passphraseConfirm: 'Konfirmasi frasa sandi',
  passphraseKeep: 'Kosongkan untuk tetap memakai frasa sandi saat ini',
  error_passphrase: 'Masukkan frasa sandi yang sama di kedua kolom.',
  error_locked: 'Kunci masih terkunci. Masukkan frasa sandinya untuk mengubah pengaturan ini.',
  unlockTitle: 'Buka kunci API',
  unlockText:
    'Masukkan frasa sandi yang digunakan untuk mengenkripsi kunci API Anda di browser ini.',
  unlockWrong: 'Frasa sandi salah.',
  unlockButton: 'Buka kunci',
  unlockCancel: 'Batal',
  problem_quota:
    'Akun di penyedia ini tidak memiliki saldo atau kuota tersisa. Periksa paket dan saldo Anda di penyedia tersebut.',
} satisfies AiPanelStrings
