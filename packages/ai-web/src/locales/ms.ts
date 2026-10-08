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
  askNote:
    'Jawapan ialah cadangan. Semak sebelum menggunakannya. Panel ini tidak menyunting dokumen secara automatik.',
  conversation: 'Perbualan AI',
  yourMessage: 'Mesej anda',
  promptPlaceholder: 'Tulis permintaan atau tampal teks yang anda perlukan bantuan',
  includeContext: 'Sertakan teks dokumen semasa dalam permintaan ini',
  send: 'Hantar kepada pembekal',
  stop: 'Henti',
  storageUnavailable:
    'Storan pelayar tidak tersedia. Kunci masih boleh digunakan dalam memori jika dibenarkan.',
  savedRemembered: 'Disimpan dalam pelayar ini. Tiada permintaan rangkaian dibuat.',
  savedSession: 'Sedia untuk sesi ini. Tiada permintaan rangkaian dibuat.',
  sessionNotStored:
    'Sedia untuk sesi ini. Kunci baharu tidak disimpan, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar dan kembali selepas dimuat semula. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  saveFailed: 'Tidak dapat menyimpan tetapan.',
  forgotten: 'Kunci dan perbualan ini telah dikosongkan.',
  forgetPartial:
    'Kunci dinyahdayakan untuk halaman ini, tetapi kunci yang disimpan sebelum ini mungkin kekal dalam storan pelayar. Kosongkan data tapak ini dalam tetapan pelayar untuk mengalih keluarnya.',
  forgetFailed:
    'Storan pelayar tidak dapat dikosongkan. Kosongkan data tapak ini dalam tetapan pelayar.',
  chooseProviderFirst: 'Pilih pembekal dan gunakan tetapan kunci anda di atas terlebih dahulu.',
  waitingFor: 'Menunggu {provider}…',
  you: 'Anda',
  ai: 'AI',
  noText: 'Tiada teks dikembalikan.',
  maxTokens: 'Pembekal berhenti pada had token output.',
  requestFailed: 'Permintaan AI gagal.',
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
} satisfies AiPanelStrings
