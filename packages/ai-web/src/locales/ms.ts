// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Tentang {topic}',
  notReady:
    'Tetapan telah disimpan, tetapi pembantu AI kekal tidak aktif sehingga ujian sambungan berjaya.',
  byokNote:
    'GladOffice tidak mempunyai pelayan AI, akaun atau kredit sendiri. Hanya “Gunakan tetapan ini”, “Uji sambungan”, “Hantar” dan arahan AI yang anda mulakan menghubungi pembekal pilihan anda, yang mungkin mengenakan bayaran.',
  provider: 'Pembekal',
  customProvider: 'Tersuai serasi OpenAI',
  customBaseUrl: 'URL asas API tersuai',
  hostsLabel: 'Hos lain yang boleh disambungkan oleh aplikasi (satu setiap baris)',
  hostsNote: 'Hos yang ditambah berkuat kuasa selepas anda memuat semula halaman.',
  hostNotAllowed:
    'Halaman ini tidak dibenarkan bersambung ke {host}. Tambahkannya di bawah “Hos lain yang boleh disambungkan oleh aplikasi”, kemudian muat semula halaman.',
  modelId: 'ID model',
  modelPlaceholder: 'Gunakan ID model daripada pembekal anda',
  apiKey: 'Kunci API',
  remember: 'Ingat kunci saya dalam pelayar ini',
  rememberNote:
    'Tidak ditanda: dalam memori sahaja, dipadam apabila halaman ini ditutup atau dimuat semula. Ditanda: disimpan tanpa penyulitan dalam profil pelayar ini sehingga anda melupakannya atau mengosongkan data tapak. Skrip daripada asalan ini dan sambungan pelayar mungkin dapat mengaksesnya. Jangan sekali-kali gunakan kunci yang dikongsi.',
  useSettings: 'Gunakan tetapan ini',
  forgetKey: 'Lupakan kunci',
  askTitle: 'Tanya AI',
  storageUnavailable:
    'Storan pelayar tidak tersedia. Kunci masih boleh digunakan dalam memori jika dibenarkan.',
  savedRemembered:
    'Disimpan dalam pelayar ini. Tiada apa-apa dihantar sehingga anda menekan Hantar atau Uji sambungan, atau memulakan arahan AI.',
  savedSession:
    'Sedia. Kunci disimpan sehingga halaman ini ditutup atau dimuat semula. Tiada apa-apa dihantar sehingga anda menekan Hantar atau Uji sambungan, atau memulakan arahan AI.',
  sessionNotStored:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar dan kembali selepas dimuat semula. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  saveFailed: 'Tidak dapat menyimpan tetapan.',
  forgotten: 'Kunci telah dikosongkan.',
  forgetPartial:
    'Kunci dinyahdayakan untuk halaman ini, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  forgetFailed:
    'Storan pelayar tidak dapat dikosongkan. Kosongkan data tapak ini dalam tetapan pelayar.',
  help_anthropic:
    'Permintaan terus ke api.anthropic.com. Kunci anda dan teks yang anda hantar hanya pergi ke sana.',
  help_openai:
    'Permintaan terus ke api.openai.com. Kunci kekal dalam pelayar ini, tempat skrip dan sambungan pelayar lain di tapak ini boleh membacanya, jadi gunakan kunci yang boleh anda batalkan.',
  help_gemini:
    'Permintaan terus ke generativelanguage.googleapis.com. Kunci dihantar dalam pengepala, tidak pernah dalam alamat.',
  help_custom:
    'Untuk mana-mana perkhidmatan yang berfungsi seperti API sembang OpenAI. Masukkan URL asasnya, yang biasanya berakhir dengan /v1. Perkhidmatan mesti menerima permintaan daripada halaman web; Uji sambungan akan memberitahu anda jika ia tidak menerimanya. http:// biasa hanya berfungsi untuk localhost.',
  error_provider: 'Pilih pembekal AI yang disokong.',
  error_key: 'Masukkan kunci API anda sendiri.',
  error_model: 'Masukkan ID model daripada pembekal anda.',
  error_modelSpaces: 'ID model tidak boleh mengandungi ruang.',
  error_baseUrl: 'Masukkan URL asas penuh perkhidmatan itu, seperti https://api.example.com/v1.',
  error_ipv6:
    'Untuk titik akhir HTTP setempat, gunakan http://localhost atau http://127.0.0.1. HTTP melalui IPv6 disekat oleh dasar keselamatan pelayar.',
  error_https: 'Titik akhir tersuai mesti menggunakan HTTPS (atau HTTP pada localhost).',
  error_endpointParts:
    'Titik akhir tidak boleh mengandungi bukti kelayakan, parameter pertanyaan atau serpihan.',
  instructionsTitle: 'Arahan',
  instructionsNote:
    'Arahan tetap yang diikuti AI dalam satu editor, seperti format nombor atau peraturan jenama. Arahan disimpan dalam pelayar ini dan dihantar bersama setiap permintaan daripada editor itu.',
  instructionsEditor: 'Editor',
  instructionsText: 'Arahan untuk editor ini',
  instructionsPlaceholder: 'Contohnya: gunakan tarikh ISO dan dua tempat perpuluhan.',
  saveInstructions: 'Simpan arahan',
  instructionsSaved: 'Disimpan dalam pelayar ini.',
  instructionsFailed: 'Arahan tidak dapat disimpan.',
  editor_docs: 'Dokumen',
  editor_sheets: 'Hamparan',
  editor_slides: 'Persembahan',
  editor_pdf: 'PDF',
  editor_design: 'Reka bentuk, tapak web dan apl',
  editor_code: 'Kod dan teks',
  editor_music: 'Muzik',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Ingat kunci saya dalam keychain sistem',
  rememberNoteDesktop:
    'Tidak ditanda: dalam memori sahaja, dipadam apabila GladOffice ditutup atau tetingkap ini dimuat semula. Ditanda: disimpan dalam keychain sistem (Keychain pada macOS, Credential Manager pada Windows, Secret Service pada Linux) sehingga anda melupakannya. Jangan sekali-kali gunakan kunci yang dikongsi.',
  storageUnavailableDesktop:
    'Keychain sistem tidak tersedia. Kunci masih boleh digunakan dalam memori.',
  savedRememberedDesktop:
    'Disimpan dalam keychain sistem. Tiada apa-apa dihantar sehingga anda menekan Hantar atau Uji sambungan, atau memulakan arahan AI.',
  sessionNotStoredDesktop:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam keychain sistem dan kembali selepas dimulakan semula. Padam entri GladOffice dalam apl keychain anda untuk mengalih keluarnya.',
  forgetPartialDesktop:
    'Kunci dinyahdayakan dalam tetingkap ini, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam keychain sistem. Padam entri GladOffice dalam apl keychain anda untuk mengalih keluarnya.',
  forgetFailedDesktop:
    'Keychain sistem tidak dapat dikosongkan. Padam entri GladOffice dalam apl keychain anda.',
  help_customDesktop:
    'Untuk mana-mana perkhidmatan yang berfungsi seperti API sembang OpenAI. Masukkan URL asasnya, yang biasanya berakhir dengan /v1. http:// biasa hanya berfungsi untuk localhost.',
  instructionsNoteApp:
    'Arahan tetap yang diikuti AI dalam satu editor, seperti format nombor atau peraturan jenama. Arahan disimpan dalam GladOffice pada peranti ini dan dihantar bersama setiap permintaan daripada editor itu.',
  instructionsSavedApp: 'Disimpan pada peranti ini.',
  rememberMobile: 'Ingat kunci saya pada peranti ini',
  rememberNoteMobile:
    'Tidak ditanda: dalam memori sahaja, dipadam apabila GladOffice ditutup. Ditanda: disimpan dalam storan selamat peranti ini (Android Keystore atau iOS Keychain) sehingga anda melupakannya. Jangan sekali-kali gunakan kunci yang dikongsi.',
  storageUnavailableMobile:
    'Storan selamat pada peranti ini tidak tersedia. Kunci masih boleh digunakan dalam memori.',
  savedRememberedMobile:
    'Disimpan dalam storan selamat peranti ini. Tiada apa-apa dihantar sehingga anda menekan Hantar atau Uji sambungan, atau memulakan arahan AI.',
  sessionNotStoredMobile:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal pada peranti ini dan kembali selepas dimulakan semula. Kosongkan storan GladOffice dalam tetapan peranti anda untuk memadamnya.',
  forgetPartialMobile:
    'Kunci dinyahdayakan buat sementara, tetapi kunci yang disimpan sebelum ini mungkin kekal pada peranti ini. Kosongkan storan GladOffice dalam tetapan peranti anda untuk memadamnya.',
  forgetFailedMobile:
    'Storan selamat pada peranti ini tidak dapat dikosongkan. Kosongkan storan GladOffice dalam tetapan peranti anda.',
  help_customMobile:
    'Untuk mana-mana perkhidmatan yang berfungsi seperti API sembang OpenAI. Masukkan URL asasnya, yang biasanya berakhir dengan /v1. http:// biasa hanya berfungsi untuk localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Permintaan terus ke api.deepseek.com. Cipta kunci di platform.deepseek.com. deepseek-flash boleh membaca imej, jadi ia boleh melihat halaman yang telah dirender; deepseek-v4-pro hanya membaca teks.',
  help_openrouter:
    'Permintaan terus ke openrouter.ai, yang meneruskannya kepada model pilihan anda. Cipta kunci di openrouter.ai; Uji sambungan menyenaraikan ID modelnya.',
  thinkingMode: 'Pemikiran',
  thinkingAuto: 'Auto (mengikut editor)',
  thinkingOn: 'Sentiasa hidup',
  thinkingOff: 'Sentiasa mati',
  thinkingModeNote:
    'Pemikiran lebih perlahan tetapi mengurangkan kesilapan. Auto membolehkan model berfikir dalam dokumen, hamparan, PDF dan kod, yang mementingkan ketepatan, dan menjawab lebih pantas dalam reka bentuk, tapak web, apl, persembahan dan muzik.',
  pictures: 'Model ini boleh membaca imej',
  picturesNote:
    'Tandakan jika model menerima imej (halaman yang dirender, imej yang dilampirkan, anotasi). Uji sambungan menandakannya apabila pembekal menyatakannya.',
  modelReadsPictures: 'membaca imej',
  modelTextOnly: 'teks sahaja',
  testConnection: 'Uji sambungan',
  testing: 'Menguji sambungan…',
  testOk: 'Disambungkan. Kunci berfungsi dan model “{model}” tersedia.',
  testPictures: 'Ia boleh membaca imej, jadi ia boleh melihat halaman yang telah dirender.',
  testNoPictures:
    'Ia tidak boleh membaca imej, jadi ia tidak boleh melihat halaman yang telah dirender.',
  testModelMissing:
    'Disambungkan dan kunci berfungsi, tetapi pembekal ini tidak menyenaraikan model “{model}”. Pilih salah satu ID modelnya.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'Pembekal menolak kunci API. Semak sama ada anda menyalin keseluruhan kunci dan kunci itu masih aktif.',
  problem_rateLimit:
    'Had kadar atau kuota pembekal telah dicapai. Tunggu sebentar, atau semak pelan dan baki anda pada pembekal.',
  problem_notFound:
    'Tiada apa-apa ditemui di alamat ini. Semak URL asas: biasanya berakhir dengan /v1, tanpa /chat/completions.',
  problem_model: 'Pembekal tidak mengenali ID model ini. Semak ID model dalam Tetapan AI.',
  problem_tooLarge:
    'Permintaan terlalu besar untuk model. Mulakan perbualan baharu, atau lampirkan fail yang lebih sedikit atau lebih kecil.',
  problem_badRequest:
    'Pembekal menolak permintaan. Semak ID model dalam Tetapan AI; sesetengah model tidak menerima imej atau alat.',
  problem_server: 'Pembekal menghadapi masalah di pihaknya. Cuba lagi sebentar nanti.',
  problem_unreachable:
    'Pembekal tidak dapat dihubungi. Semak sambungan dan alamat anda. Sesetengah perkhidmatan tidak menerima permintaan daripada halaman web.',
  problem_unreachableDesktop:
    'Pembekal tidak dapat dihubungi. Semak sambungan dan alamat anda dalam Tetapan AI.',
  problem_connectionLost: 'Sambungan ke pembekal terputus sebelum jawapan selesai. Cuba lagi.',
  problem_invalidResponse:
    'Pembekal menghantar jawapan yang tidak dapat dibaca oleh GladOffice. Cuba lagi; jika ia berterusan, cuba model lain.',
  localAgent: 'Ejen setempat (ACP)',
  help_acp:
    'Mod ini menggunakan ejen pengekodan yang anda pasang pada komputer ini. Anda perlu log masuk ke akaun ejen itu. Kos penggunaan termasuk dalam langganan ejen. GladOffice hanya memulakan ejen apabila anda menekan Hantar.',
  acpAgent: 'Ejen',
  acpCustomAgent: 'Ejen tersuai',
  acpCommand: 'Perintah',
  acpTermsNote: 'Penggunaan ejen di sini tertakluk pada terma pembekalnya.',
  acpChecking: 'Mencari ejen…',
  acpFound: 'Ditemui: {path}',
  acpNotFound: 'Ejen tidak ditemui pada komputer ini. Pasang ejen:',
  acpLogin: 'Kemudian, log masuk:',
  acpNeedsExtension: 'Sambungan pelayar dan penyambung GladOffice diperlukan.',
  acpConnectorLink: 'Dapatkan sambungan pelayar dan penyambung',
  acpSetup: 'Kemudian, sediakan penyambung:',
  acpNeedsConnector: 'Penyambung GladOffice diperlukan. Sediakannya seperti berikut:',
  copyCommand: 'Salin',
  commandCopied: 'Disalin',
  error_agent: 'Pilih ejen setempat.',
  acpProblem_noHost:
    'Ejen setempat memerlukan sambungan pelayar dan penyambung GladOffice atau apl desktop. Lihat Tetapan AI.',
  acpProblem_notFound:
    'Perintah untuk memulakan ejen tidak ditemui pada komputer ini. Lihat Tetapan AI.',
  acpProblem_noConnector:
    'Ejen tidak dapat menyambung ke GladOffice kerana penyambung belum disediakan. Lihat Tetapan AI.',
  acpProblem_start: 'Ejen tidak dapat dimulakan atau tidak memberikan respons.',
  acpProblem_login: 'Log masuk ke akaun ejen melalui terminal, kemudian cuba lagi:',
  acpProblem_exited: 'Ejen terhenti secara tiba-tiba. Cuba lagi.',
  acpProblem_refused: 'Ejen menolak permintaan.',
  acpProblem_protocol: 'Ejen menghantar jawapan yang tidak dapat dibaca oleh GladOffice.',
  acpProblem_off:
    'Ciri ejen setempat dimatikan atau ejen ini belum ditandakan. Hidupkannya dalam tetapan sambungan GladOffice.',
  acpProblem_offDesktop:
    'Ciri ejen setempat dimatikan atau ejen ini belum ditandakan. Hidupkannya dalam Tetapan AI, di bahagian “Ejen setempat pada komputer ini”.',
  acpOff: 'Hidupkan ciri ini dalam tetapan sambungan GladOffice.',
  acpOffDesktop: 'Hidupkan ciri ini di bahagian “Ejen setempat pada komputer ini” di bawah.',
  acpNoneTicked: 'Tandakan satu ejen dalam tetapan sambungan GladOffice.',
  acpNoneTickedDesktop: 'Tandakan satu ejen di bawah.',
  acpOpenSettings: 'Buka tetapan sambungan',
  acpLocalTitle: 'Ejen setempat pada komputer ini',
  acpSwitch: 'Benarkan GladOffice menggunakan ejen AI setempat',
  acpNoticeLead:
    'Apabila ciri ini dihidupkan, halaman GladOffice boleh memulakan ejen AI pada komputer ini mengikut pilihan anda di bawah. Ejen tersebut menggunakan akaun dan langganan anda untuk menyunting dokumen anda.',
  acpNoticeTrust:
    'Anda mesti mempercayai gladoffice.com kerana kod yang berjalan pada laman itu boleh memulakan ejen yang anda tandakan dan menjawab permintaan kebenaran ejen tersebut bagi pihak anda.',
  acpNoticeTerms:
    'Sebelum menggunakan ejen, semak sama ada terma pembekalnya membenarkan apl pihak ketiga menggunakan langganan anda dengan cara ini. Sesetengah pembekal melarangnya. Sebagai contoh, langganan Claude daripada Anthropic tidak boleh digunakan di sini.',
  acpNoticeResponsible:
    'Anda bertanggungjawab atas akibat melanggar terma pembekal, contohnya jika akaun anda dihadkan atau ditutup.',
  acpNoticeTurnOff: 'Matikan ciri ini apabila tidak diperlukan.',
  acpUnderstand: 'Saya faham',
  acpAllowed: 'Ejen yang boleh dimulakan oleh GladOffice',
  acpSaveFailed: 'Tetapan tidak dapat disimpan.',
  acpSaved: 'Disimpan.',
  acpSaveCancelled: 'Penyimpanan dibatalkan. Tiada perubahan dibuat.',
  copyPromptProvider: 'Salin arahan AI ke alat AI saya (melalui MCP)',
  help_prompt:
    'Tiada apa-apa dihantar dari sini. Setiap tindakan AI menyalin prom. Tampal prom itu ke dalam alat AI anda sendiri yang disambungkan ke pelayan MCP GladOffice. Alat itu akan menyunting dokumen yang terbuka. Sediakan sambungan dengan menjalankan arahan “npx gladoffice setup”.',
  problem_offline:
    'Pilihan Bekerja sepenuhnya di luar talian dihidupkan dalam Tetapan, jadi tiada apa-apa dihantar. Matikan pilihan itu untuk menggunakan penyedia ini.',
  acpProblem_offline:
    'Pilihan Bekerja sepenuhnya di luar talian dihidupkan dalam Tetapan, jadi ejen setempat tidak dimulakan. Matikan pilihan itu untuk menggunakan ejen setempat.',
  encryptKey: 'Sulitkan kunci API dengan frasa laluan',
  encryptKeyNote:
    'Kunci disimpan dalam bentuk tersulit. Aplikasi meminta frasa laluan sekali bagi setiap halaman, sebelum permintaan pertama. Frasa laluan yang terlupa tidak dapat dipulihkan. Pilih “Lupakan kunci”, kemudian masukkan semula kunci API anda.',
  passphrase: 'Frasa laluan',
  passphraseConfirm: 'Sahkan frasa laluan',
  passphraseKeep: 'Biarkan kosong untuk mengekalkan frasa laluan semasa',
  error_passphrase: 'Masukkan frasa laluan yang sama dalam kedua-dua medan.',
  error_locked: 'Kunci masih terkunci. Masukkan frasa laluannya untuk mengubah tetapan ini.',
  unlockTitle: 'Buka kunci API',
  unlockText:
    'Masukkan frasa laluan yang digunakan untuk menyulitkan kunci API anda dalam pelayar ini.',
  unlockWrong: 'Frasa laluan salah.',
  unlockButton: 'Buka kunci',
  unlockCancel: 'Batal',
  problem_quota:
    'Akaun dengan pembekal ini tidak mempunyai baki atau kuota lagi. Semak pelan dan baki anda dengan pembekal itu.',
} satisfies AiPanelStrings
