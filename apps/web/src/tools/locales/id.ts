// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Alat',
  failed: 'Alat tidak bisa dibuka: {error}',
  copy: 'Salin',
  copied: 'Disalin',
  notCopied: 'Browser tidak mengizinkan penyalinan.',
  files: 'File',
  everyday: 'Sehari-hari',
  'short_merge-pdf': 'Gabungkan PDF',
  'short_compress-pictures': 'Kompres gambar',
  'short_remove-background': 'Hapus latar belakang',
  'short_picture-text': 'Teks dari gambar',
  'short_recording-text': 'Teks dari rekaman',
  tool_calculator: 'Kalkulator',
  tool_qr: 'Kode QR',
  tool_zones: 'Zona waktu',
  tool_timer: 'Pewaktu',
  tool_dates: 'Tanggal',
  tool_units: 'Satuan',
  tool_text: 'Teks',
  about_calculator: 'Hitung angka, persen, dan pinjaman',
  about_qr: 'Buat atau pindai kode QR',
  about_zones: 'Waktu di berbagai kota pada saat yang sama',
  about_timer: 'Hitung mundur dan stopwatch',
  about_dates: 'Kalender, hari libur, dan selisih hari',
  about_units: 'Panjang, berat, suhu, dan lainnya',
  about_text: 'Hitung, urutkan, rapikan, dan bandingkan',
  words_convert:
    'konversi file, ubah format file, ganti format, konversi banyak file, ubah beberapa file sekaligus, konverter file',
  words_calculator:
    'persen, persentase, diskon, potongan harga, pinjaman, bunga pinjaman, cicilan, kredit rumah, hitung jumlah',
  words_qr:
    'barcode, kode batang, pindai kode, scan kode, pindai pakai kamera, pindai kode dari gambar, kode wi-fi, kode kontak, vcard',
  words_zones:
    'jam dunia, waktu dunia, beda waktu, selisih waktu, konversi zona waktu, jam berapa, utc, gmt',
  words_timer: 'stopwatch, hitung mundur, alarm, timer, timer masak, waktu putaran',
  words_dates:
    'kalender, hari libur, libur nasional, tanggal merah, umur, usia, ulang tahun, tanggal lahir, selisih hari, hitung hari, hari kerja, tambah hari',
  words_units:
    'konversi satuan, panjang, berat, suhu, luas, volume, kecepatan, data, inci, sentimeter, kilogram, celsius, hektar, liter, km/jam, megabita',
  words_text:
    'hitung kata, jumlah kata, hitung karakter, jumlah huruf, bandingkan teks, beda teks, urutkan baris, hapus baris duplikat, huruf besar, huruf kecil',
  'words_merge-pdf':
    'gabung pdf, satukan pdf, sambung pdf, jadikan pdf satu file, gabung halaman pdf, gabung beberapa file pdf',
  'words_compress-pictures':
    'perkecil gambar, kecilkan foto, kurangi ukuran file gambar, kompres foto, ubah ukuran gambar, perkecil ukuran file foto',
  'words_remove-background':
    'hapus background, hilangkan latar, pisahkan subjek, potong objek dari latar, latar transparan',
  'words_picture-text':
    'ocr, pindai tulisan, scan teks, pengenalan karakter, ambil teks dari foto, ubah gambar jadi tulisan, baca teks dari hasil scan',
  'words_recording-text':
    'ubah rekaman jadi teks, transkrip audio, transkripsi rekaman, ubah file audio ke teks, salin ucapan dari rekaman, transkrip wawancara',
} satisfies Record<keyof typeof en, string>
