// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Nama situs',
  'API token': 'Token API',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Token memerlukan izin berikut: Workers Scripts, Edit, dan Account Settings, Read.',
  'Create a token': 'Buat token',
  'Anyone on the internet can open the site.': 'Siapa pun di internet dapat membuka situs ini.',
  Publish: 'Publikasikan',
  'Publishing…': 'Memublikasikan…',
  'Preparing the files…': 'Menyiapkan file…',
  '{done} of {total} files sent': '{done} dari {total} file terkirim',
  'Forget token': 'Lupakan token',
  'The token could not be removed: {error}': 'Token tidak dapat dihapus: {error}',
  'Your website is online.': 'Situs web Anda sudah online.',
  'A new address can take a minute to answer.':
    'Alamat baru mungkin perlu satu menit untuk merespons.',
  Open: 'Buka',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'Keychain sistem tidak tersedia: token disimpan sampai Anda menutup GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Gunakan huruf kecil, angka, dan tanda hubung untuk nama, tanpa tanda hubung di awal atau akhir.',
  'Cloudflare did not accept the token.': 'Cloudflare tidak menerima token tersebut.',
  'The token lacks a permission.': 'Token tidak memiliki salah satu izin.',
  'The token reaches several accounts. Create one for a single account.':
    'Token ini menjangkau beberapa akun. Buat token untuk satu akun saja.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Akun Cloudflare Anda belum memiliki alamat workers.dev. Buka Workers & Pages di dasbornya sekali, lalu coba lagi.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Akun Anda sudah memiliki Worker dengan nama ini, dan dokumen ini tidak memublikasikannya. Pilih nama lain.',
  'Cloudflare takes files of up to 25 MB: {file}': 'Cloudflare menerima file hingga 25 MB: {file}',
  'The website has more than 20,000 files.': 'Situs web memiliki lebih dari 20.000 file.',
  'Cloudflare is busy. Try again later.': 'Cloudflare sedang sibuk. Coba lagi nanti.',
  'Cloudflare could not be reached. Check your connection.':
    'Cloudflare tidak dapat dijangkau. Periksa koneksi Anda.',
  'Publishing failed: {error}': 'Publikasi gagal: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Beri token hanya repositori ini, dengan izin Contents dan Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Beri token hanya repositori ini, dengan izin Contents, Read and write.',
  'Write the repository as owner/name.': 'Tulis repositori sebagai owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'Repositori tidak memiliki cabang tersebut. Kosongkan kolom untuk memakai cabang bawaan.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Gunakan huruf, angka, titik, tanda hubung, dan garis miring untuk folder.',
  'GitHub did not accept the token.': 'GitHub tidak menerima token tersebut.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub tidak menampilkan repositori ini kepada token. Periksa nama repositori dan token.',
  'The branch is protected. Choose another branch.': 'Cabang ini dilindungi. Pilih cabang lain.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'Repositori berisi file yang bukan dari situs web ini ({file}), dan tidak ada yang diubah. Pilih repositori lain atau folder baru di dalamnya.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Di sini ada situs web dari dokumen lain. Pilih repositori lain atau folder baru di dalamnya.',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub menerima file hingga 100 MB: {file}',
  'The repository has too many files.': 'Repositori memiliki terlalu banyak file.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub sedang sibuk atau meminta jeda. Coba lagi nanti.',
  'GitHub could not be reached. Check your connection.':
    'GitHub tidak dapat dijangkau. Periksa koneksi Anda.',
  'The website is in your GitHub repository.': 'Situs web sudah ada di repositori GitHub Anda.',
  'The repository already has this version of the website.':
    'Repositori sudah memiliki versi situs web ini.',
  Repository: 'Repositori',
  'GitHub token': 'Token GitHub',
  'Remember the token in this browser, unencrypted': 'Ingat token di browser ini, tanpa enkripsi',
  Options: 'Opsi',
  Branch: 'Cabang',
  'Default branch': 'Cabang bawaan',
  'Folder in the repository': 'Folder di repositori',
  'Publish as': 'Publikasikan sebagai',
  'Website files': 'File situs web',
  'Astro project': 'Proyek Astro',
  'Hugo project': 'Proyek Hugo',
  'Publish with GitHub Actions': 'Publikasikan dengan GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Semua orang dapat melihat file di repositori publik.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Sekali saja: tambahkan secret CLOUDFLARE_API_TOKEN dan CLOUDFLARE_ACCOUNT_ID ke repositori, lalu jalankan alur kerja lagi. Setelah itu, setiap “Publikasikan” akan memperbarui situs web.',
  'Add the secrets': 'Tambahkan secret',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Sekali saja: di Cloudflare, buat aplikasi dari repositori ini. Setelah itu, setiap “Publikasikan” akan memperbarui situs web.',
  'Project name': 'Nama proyek (Project name)',
  'Build command': 'Perintah build (Build command)',
  'Root directory': 'Direktori root (Root directory)',
  'Articles changed in the repository, left as they are: {count}':
    'Artikel yang diubah di repositori dan dibiarkan apa adanya: {count}',
  'Edit articles…': 'Edit artikel…',
} satisfies Record<keyof typeof en, string>
