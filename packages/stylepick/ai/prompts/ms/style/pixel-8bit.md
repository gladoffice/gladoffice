---
id: pixel-8bit
dimension: style
summary: "Piksel tebal yang kelihatan, beberapa warna bagi setiap sprite dan latar belakang rata, seperti konsol permainan rumah pertengahan 1980-an."
source: {"summary":"5da7d4cf","how":"1a774e90","accent":"cfdc48e2","avoid":"47936b6e","prompt":"8df5e371"}
---

## How it works
Bekerja pada grid yang sangat kecil, kira-kira 128 piksel lebar, dan besarkan dengan jiran terdekat supaya setiap piksel ialah segi empat sama yang keras. Beri setiap sprite tiga warna serta lut sinar daripada palet tetap kira-kira 25, tanpa anti-aliasing dan tanpa gradien dither. Latar belakang ialah warna rata atau jubin berulang yang ringkas; subjek ialah siluet yang boleh dibaca setinggi beberapa puluh piksel. Imej yang dijana dikecilkan, dikuantumkan dan dibesarkan dengan cara yang sama.

## As an accent
Pinjam hanya satu sprite tebal atau satu baris jubin piksel segi empat sama.

## Avoid
Piksel kabur atau tidak sekata, gradien licin, lebih daripada empat warna bagi setiap sprite, saiz piksel bercampur, perincian beresolusi tinggi.

## Image prompt template
`Seni piksel 8 bit bagi {subject}: resolusi sangat rendah, piksel segi empat sama yang tebal, tiga warna bagi setiap sprite daripada palet terhad, tiada anti-aliasing, tiada dither, latar belakang warna rata atau jubin ringkas, siluet yang boleh dibaca. Tiada teks, tiada logo, tiada wajah.`
