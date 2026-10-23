// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Pembekal AI dan tetapan kunci setempat',
  byokTitle: 'Gunakan kunci anda sendiri',
  byokNote:
    'GladOffice tidak mempunyai pelayan AI, akaun atau kredit. Hanya mengklik Hantar akan menghubungi pembekal pilihan anda dan mungkin dikenakan caj API pembekal itu.',
  provider: 'Pembekal',
  customProvider: 'Tersuai serasi OpenAI',
  customBaseUrl: 'URL asas API tersuai',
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
  savedRemembered: 'Disimpan dalam pelayar ini. Tiada permintaan rangkaian dibuat.',
  savedSession: 'Sedia untuk sesi ini. Tiada permintaan rangkaian dibuat.',
  sessionNotStored:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar dan kembali selepas dimuat semula. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  saveFailed: 'Tidak dapat menyimpan tetapan.',
  forgotten: 'Kunci telah dikosongkan.',
  forgetPartial:
    'Kunci dinyahdayakan untuk halaman ini, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  forgetFailed:
    'Storan pelayar tidak dapat dikosongkan. Kosongkan data tapak ini dalam tetapan pelayar.',
  help_anthropic:
    'Permintaan terus menyertakan pengepala direct-browser-access yang diwajibkan oleh Anthropic. Kunci anda dan teks yang dipilih hanya dihantar ke api.anthropic.com.',
  help_openai:
    'Permintaan terus dihantar ke api.openai.com. OpenAI mengesyorkan kunci disimpan di sebelah pelayan; menggunakan kunci sendiri dalam pelayar mendedahkannya kepada skrip dan sambungan. Sokongan CORS mungkin berbeza mengikut titik akhir atau akaun.',
  help_gemini:
    'Permintaan terus dihantar ke generativelanguage.googleapis.com, dengan kunci dalam pengepala, tidak sekali-kali dalam URL. Google mengesyorkan kunci pengeluaran disimpan di sebelah pelayan.',
  help_custom:
    'Gunakan titik akhir yang anda percayai. Ia mesti menyokong POST /chat/completions dan permintaan pra-terbang OPTIONS yang membenarkan asalan anda, Content-Type dan Authorization. GladOffice tidak dapat memintas CORS. HTTP hanya dibenarkan untuk localhost atau 127.0.0.1, tertakluk pada kebenaran rangkaian setempat pelayar.',
  error_provider: 'Pilih pembekal AI yang disokong.',
  error_key: 'Masukkan kunci API anda sendiri.',
  error_model: 'Masukkan ID model daripada pembekal anda.',
  error_modelSpaces: 'ID model tidak boleh mengandungi ruang.',
  error_baseUrl: 'Masukkan URL asas API tersuai yang lengkap.',
  error_ipv6:
    'Untuk titik akhir HTTP setempat, gunakan http://localhost atau http://127.0.0.1. HTTP melalui IPv6 disekat oleh dasar keselamatan pelayar.',
  error_https: 'Titik akhir tersuai mesti menggunakan HTTPS (atau HTTP pada localhost).',
  error_endpointParts:
    'Titik akhir tidak boleh mengandungi bukti kelayakan, parameter pertanyaan atau serpihan.',
  decisionsTitle: 'Keputusan',
  decisionsNote:
    'Sesetengah langkah membuat pilihan dan bukannya menulis, seperti memilih susun atur yang sesuai. Model sembang anda mengendalikannya melainkan anda memilih Jev, model pembuat keputusan, melalui OpenRouter.',
  decisionsChatModel: 'Gunakan model sembang',
  decisionsJev: 'Jev melalui OpenRouter',
  openRouterKey: 'Kunci API OpenRouter',
  help_jev:
    'Permintaan keputusan kemudian dihantar ke openrouter.ai dengan kunci ini, hanya apabila sesuatu langkah memerlukannya. Kunci mengikut tetapan Ingat di atas.',
  error_decisionsKey: 'Masukkan kunci API OpenRouter anda untuk Jev.',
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
  editor_music: 'Music',
  error_decisionsKeyRejected:
    'OpenRouter menolak kunci untuk keputusan Jev. Semak kunci dalam tetapan AI.',
  rememberDesktop: 'Ingat kunci saya dalam keychain sistem',
  rememberNoteDesktop:
    'Tidak ditanda: dalam memori sahaja, dipadam apabila GladOffice ditutup atau tetingkap ini dimuat semula. Ditanda: disimpan dalam keychain sistem (Keychain pada macOS, Credential Manager pada Windows, Secret Service pada Linux) sehingga anda melupakannya. Jangan sekali-kali gunakan kunci yang dikongsi.',
  storageUnavailableDesktop:
    'Keychain sistem tidak tersedia. Kunci masih boleh digunakan dalam memori.',
  savedRememberedDesktop: 'Disimpan dalam keychain sistem. Tiada permintaan rangkaian dibuat.',
  sessionNotStoredDesktop:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam keychain sistem dan kembali selepas dimulakan semula. Padam entri GladOffice dalam apl keychain anda untuk mengalih keluarnya.',
  forgetPartialDesktop:
    'Kunci dinyahdayakan dalam tetingkap ini, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam keychain sistem. Padam entri GladOffice dalam apl keychain anda untuk mengalih keluarnya.',
  forgetFailedDesktop:
    'Keychain sistem tidak dapat dikosongkan. Padam entri GladOffice dalam apl keychain anda.',
  help_customDesktop:
    'Gunakan titik akhir yang anda percayai. Ia mesti menyokong POST /chat/completions. Apl desktop menghantar permintaan sendiri, jadi CORS tidak terpakai. HTTP hanya dibenarkan untuk localhost atau 127.0.0.1.',
  decisionsNoteDesktop:
    'Sesetengah langkah membuat pilihan dan bukannya menulis, seperti memilih susun atur yang sesuai. Model sembang anda mengendalikannya melainkan anda memilih Jev, model pembuat keputusan, melalui OpenRouter atau TypeSafe.',
  decisionsJevTypeSafe: 'Jev melalui TypeSafe',
  typeSafeKey: 'Kunci API TypeSafe',
  help_jevTypeSafe:
    'Permintaan keputusan kemudian dihantar ke api.typesafe.ai dengan kunci ini, hanya apabila sesuatu langkah memerlukannya. Kunci mengikut tetapan Ingat di atas.',
  error_decisionsKeyTypeSafe: 'Masukkan kunci API TypeSafe anda untuk Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'TypeSafe menolak kunci untuk keputusan Jev. Semak kunci dalam tetapan AI.',
  instructionsNoteApp:
    'Arahan tetap yang diikuti AI dalam satu editor, seperti format nombor atau peraturan jenama. Arahan disimpan dalam GladOffice pada peranti ini dan dihantar bersama setiap permintaan daripada editor itu.',
  instructionsSavedApp: 'Disimpan pada peranti ini.',
  rememberMobile: 'Ingat kunci saya pada peranti ini',
  rememberNoteMobile:
    'Tidak ditanda: dalam memori sahaja, dipadam apabila GladOffice ditutup. Ditanda: disimpan dalam storan selamat peranti ini (Android Keystore atau iOS Keychain) sehingga anda melupakannya. Jangan sekali-kali gunakan kunci yang dikongsi.',
  storageUnavailableMobile:
    'Storan selamat pada peranti ini tidak tersedia. Kunci masih boleh digunakan dalam memori.',
  savedRememberedMobile:
    'Disimpan dalam storan selamat peranti ini. Tiada permintaan rangkaian dibuat.',
  sessionNotStoredMobile:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal pada peranti ini dan kembali selepas dimulakan semula. Kosongkan storan GladOffice dalam tetapan peranti anda untuk memadamnya.',
  forgetPartialMobile:
    'Kunci dinyahdayakan buat sementara, tetapi kunci yang disimpan sebelum ini mungkin kekal pada peranti ini. Kosongkan storan GladOffice dalam tetapan peranti anda untuk memadamnya.',
  forgetFailedMobile:
    'Storan selamat pada peranti ini tidak dapat dikosongkan. Kosongkan storan GladOffice dalam tetapan peranti anda.',
  help_customMobile:
    'Gunakan titik akhir yang anda percayai. Ia mesti menyokong POST /chat/completions. Apl menghantar permintaan sendiri, jadi CORS tidak terpakai. HTTP hanya dibenarkan untuk localhost atau 127.0.0.1.',
} satisfies AiPanelStrings
