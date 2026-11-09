---
id: voronoi-cells
dimension: style
summary: "Subjek dipecah menjadi sel cembung yang tak beraturan, kecil di sepanjang tepi dan besar di area tenang, masing-masing satu warna datar."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Sebarkan titik benih di atas gambar, rapat di sepanjang tepi dan detail subjek, jarang di area kosong, dan beri setiap titik wilayah bidang yang paling dekat dengannya. Isi setiap sel dengan satu warna datar yang diambil dari subjek di tempat itu, dipisahkan oleh celah tipis yang pucat. Beberapa ratus sel sudah cukup: subjek terbaca ketika Anda menyipitkan mata, sementara setiap sel tetap berupa poligon cembung yang bersih.

## As an accent
Ambil hanya hamparan sel Voronoi pucat yang besar sebagai latar.

## Avoid
Heksagon atau segitiga beraturan, ukuran sel yang sama di mana-mana, gradasi di dalam sel, tekstur lumpur retak.

## Image prompt template
`{subject} yang dirender sebagai mozaik Voronoi: gambar dibagi menjadi sel poligon cembung tak beraturan di sekitar titik benih yang tersebar, sel lebih kecil di sepanjang tepi dan detail, sel lebih besar di area datar, setiap sel diisi satu warna datar, celah pucat tipis di antara sel. Tanpa teks, tanpa logo, tanpa wajah.`
