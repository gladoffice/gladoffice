---
id: pixel-8bit
dimension: style
summary: "Piksel tebal yang terlihat, beberapa warna per sprite, dan latar datar, seperti konsol gim rumahan pertengahan 1980-an."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Kerjakan di atas grid yang sangat kecil, selebar sekitar 128 piksel, lalu perbesar dengan nearest-neighbour agar setiap piksel menjadi persegi yang keras. Beri setiap sprite tiga warna ditambah transparansi dari palet tetap sekitar 25 warna, tanpa anti-aliasing dan tanpa gradasi dither. Latar berupa warna datar atau ubin berulang yang sederhana; subjeknya siluet yang terbaca setinggi beberapa lusin piksel. Gambar hasil generasi diperkecil, dikuantisasi, dan diperbesar dengan cara yang sama.

## As an accent
Pinjam hanya satu sprite tebal atau sebaris ubin piksel persegi.

## Avoid
Piksel buram atau tidak seragam, gradasi mulus, lebih dari empat warna per sprite, ukuran piksel campuran, detail beresolusi tinggi.

## Image prompt template
`Seni piksel 8-bit tentang {subject}: resolusi sangat rendah, piksel persegi yang tebal, tiga warna per sprite dari palet terbatas, tanpa anti-aliasing, tanpa dither, latar warna datar atau ubin sederhana, siluet yang terbaca. Tanpa teks, tanpa logo, tanpa wajah.`
