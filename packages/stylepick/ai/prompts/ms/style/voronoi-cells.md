---
id: voronoi-cells
dimension: style
summary: "Subjek dipecahkan kepada sel cembung yang tidak sekata, kecil di sepanjang tepi dan besar di kawasan yang tenang, setiap satu berwarna rata."
source: {"summary":"33925a51","how":"2f9964d6","accent":"b7fb1f0a","avoid":"177e9e68","prompt":"f5364d6a"}
---

## How it works
Taburkan titik benih ke seluruh imej, padat di sepanjang tepi dan butiran subjek, jarang di kawasan kosong, dan berikan setiap titik kawasan satah yang paling hampir dengannya. Isi setiap sel dengan satu warna rata yang diambil daripada subjek di situ, dipisahkan oleh celah pucat yang nipis. Beberapa ratus sel sudah mencukupi: subjek dapat dibaca apabila mata dikecilkan, sementara setiap sel kekal sebagai poligon cembung yang bersih.

## As an accent
Pinjam hanya bidang sel Voronoi pucat yang besar sebagai latar belakang.

## Avoid
Heksagon atau segi tiga yang sekata, saiz sel yang sama di mana-mana, kecerunan di dalam sel, tekstur lumpur merekah.

## Image prompt template
`{subject} dipaparkan sebagai mozek Voronoi: imej dibahagikan kepada sel poligon cembung yang tidak sekata di sekitar titik benih yang bertaburan, sel yang lebih kecil di sepanjang tepi dan butiran, sel yang lebih besar di kawasan rata, setiap sel diisi dengan satu warna rata, celah pucat yang nipis di antara sel. Tiada teks, tiada logo, tiada wajah.`
