---
id: dither-1bit
dimension: style
summary: "Hanya piksel hitam dan putih, setiap tingkat abu-abu dibangun dari pola teratur atau bintik difusi galat."
source: {"summary":"949d3eec","how":"05fbcb9c","accent":"97c92183","avoid":"f72095bf","prompt":"7a85e607"}
---

## How it works
Kurangi gambar menjadi hitam dan putih pada resolusi rendah, sekitar 512 piksel lebarnya, lalu perbesar tanpa penghalusan. Bangun setiap nada tengah dari pola piksel: kisi arsir silang teratur untuk area halus seperti langit, bintik difusi galat untuk permukaan organik. Pertahankan setidaknya lima tingkat nada yang terbaca antara hitam pekat dan putih, dan terangi subjek dengan kontras kuat agar siluetnya tetap bertahan.

## As an accent
Ambil hanya satu pita abu-abu dithering sebagai tekstur.

## Avoid
Piksel abu-abu atau tepi yang dihaluskan, pembesaran yang buram, rona warna, pola yang begitu halus sehingga terbaca sebagai abu-abu datar.

## Image prompt template
`{subject} sebagai gambar dithering 1 bit: hanya piksel hitam dan putih, nada tengah dibangun dari pola arsir silang Bayer teratur dan bintik difusi galat, piksel persegi yang tajam tanpa anti-aliasing, resolusi rendah, kontras kuat. Tanpa teks, tanpa logo, tanpa wajah.`
