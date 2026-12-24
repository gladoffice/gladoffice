// SPDX-License-Identifier: Apache-2.0
// Indonesian aliases of the svg command search (docs/spec/command-search.md, Search quality):
// what people type when they do not know our name, keyed by command id.
export default {
  'svg.edit.undo': 'urungkan, batalkan tindakan, mundur satu langkah, undo',
  'svg.edit.redo': 'ulangi, kembalikan tindakan yang diurungkan, maju satu langkah, redo',
  'svg.edit.cut': 'potong, potong ke papan klip, cut',
  'svg.edit.copy': 'salin, salin ke papan klip, copy',
  'svg.edit.paste': 'tempel, masukkan dari papan klip, paste',
  'svg.edit.duplicate': 'gandakan, duplikat, buat salinan, salin di tempat',
  'svg.edit.delete': 'hapus, buang, hilangkan',
  'svg.edit.selectAll': 'pilih semua, tandai semua, pilih semua objek',
  'svg.edit.group': 'kelompokkan, gabung ke grup, jadikan satu grup',
  'svg.edit.ungroup': 'pisahkan grup, urai grup, batalkan pengelompokan, lepas objek dari grup',
  'svg.edit.makeClip':
    'masker potong, pangkas sesuai bentuk, jalur pemotong, clipping mask, clipPath',
  'svg.edit.releaseClip': 'lepas masker potong, batalkan potongan, hapus jalur pemotong, unclip',
  'svg.edit.makeMask':
    'masker transparansi, pudarkan, masker luminans, masker alfa, masker lembut, tepi lembut',
  'svg.edit.releaseMask': 'hapus masker opasitas, lepas masker, hilangkan masker',
  'svg.edit.bringForward':
    'majukan satu tingkat, naikkan satu lapisan, geser satu lapisan ke depan',
  'svg.edit.sendBackward':
    'mundurkan satu tingkat, turunkan satu lapisan, geser satu lapisan ke belakang',
  'svg.edit.bringToFront':
    'bawa ke paling depan, pindah ke lapisan teratas, taruh di atas semua objek',
  'svg.edit.sendToBack':
    'kirim ke paling belakang, pindah ke lapisan terbawah, taruh di bawah semua objek',
  'svg.edit.convertToPath':
    'ubah menjadi jalur, ubah teks menjadi kurva, ubah objek menjadi garis luar, outline text',
  'svg.edit.reversePath': 'balik arah jalur, balik arah kurva, ubah arah lintasan',
  'svg.edit.simplifyPath': 'sederhanakan jalur, kurangi titik, kurangi simpul, rapikan jalur',
  'svg.edit.union': 'gabungkan bentuk, satukan jalur, gabungan bentuk, gabungan boolean, union',
  'svg.edit.subtract': 'kurangi bentuk, potong dengan bentuk di depan, selisih bentuk, subtract',
  'svg.edit.intersect':
    'irisan bentuk, ambil bagian yang bertumpuk, sisakan area irisan, intersect',
  'svg.edit.exclude': 'kecualikan irisan, buang area yang bertumpuk, selisih simetris, XOR',
  'svg.view.designMode': 'mode desain, mode gambar, mode pengeditan statis',
  'svg.view.animateMode': 'mode animasi, buat gerakan, linimasa, frame kunci, keyframe',
  'svg.view.showBones': 'tampilkan tulang, tampilkan kerangka, tampilkan rig',
  'svg.view.snap': 'jepret ke kisi, magnet, snap, jepret ke panduan',
  'svg.tool.select': 'alat pilih, penunjuk, kursor, pilih objek',
  'svg.tool.node': 'alat simpul, pilihan langsung, titik jangkar, sunting jalur, edit node',
  'svg.tool.rect': 'persegi panjang, kotak, gambar persegi',
  'svg.tool.ellipse': 'lingkaran, elips, oval, gambar bulatan',
  'svg.tool.line': 'garis lurus, ruas garis, garis pemisah, gambar garis',
  'svg.tool.pen': 'pena, jalur vektor, kurva Bézier, gambar jalur',
  'svg.tool.text': 'tambah teks, sisipkan teks, ketik tulisan, alat teks',
  'svg.tool.bone': 'alat tulang, tambah tulang, buat kerangka, rig, sendi',
  'svg.tool.hand': 'tangan, geser kanvas, seret tampilan, pan',
  'svg.library': 'pustaka aset, galeri aset, clip art, pustaka ikon, sisipkan gambar',
  'svg.export': 'unduh, ekspor, simpan dalam format lain, PNG, Lottie, GIF, video',
  'svg.panel.properties':
    'properti, inspektor, atribut objek, pengaturan objek, isi dan garis tepi',
  'svg.panel.layers': 'panel lapisan, daftar objek, hierarki lapisan, pohon lapisan',
  'svg.panel.bones': 'panel tulang, daftar tulang, hierarki tulang, daftar kerangka',
  'svg.panel.swatches': 'contoh warna, palet warna, koleksi warna',
  'svg.align.left': 'rata kiri, ratakan ke kiri, sejajarkan tepi kiri',
  'svg.align.centerX':
    'rata tengah horizontal, tengahkan secara horizontal, sejajarkan di tengah lebar',
  'svg.align.right': 'rata kanan, ratakan ke kanan, sejajarkan tepi kanan',
  'svg.align.top': 'rata atas, sejajarkan ke atas, sejajarkan tepi atas',
  'svg.align.centerY':
    'rata tengah vertikal, tengahkan secara vertikal, sejajarkan di tengah tinggi',
  'svg.align.bottom': 'rata bawah, sejajarkan ke bawah, sejajarkan tepi bawah',
  'svg.distribute.horizontal':
    'sebar merata horizontal, ratakan jarak horizontal, samakan jarak mendatar',
  'svg.distribute.vertical': 'sebar merata vertikal, ratakan jarak vertikal, samakan jarak tegak',
  'svg.timeline.start': 'kembali ke awal, putar balik ke awal, lompat ke frame pertama',
  'svg.timeline.play': 'putar animasi, pratinjau animasi, jeda',
  'svg.timeline.loop': 'putar berulang, ulangi pemutaran, loop',
  'svg.timeline.autoKey': 'frame kunci otomatis, rekam frame kunci, keyframe otomatis',
  'shortcuts.list': 'pintasan keyboard, pintasan papan ketik, jalan pintas, daftar pintasan',
  'zoom.slider': 'penggeser zoom, pengatur pembesaran, bilah zoom',
  'zoom.in': 'perbesar, perbesar tampilan, zoom in',
  'zoom.out': 'perkecil, perkecil tampilan, zoom out',
  'zoom.level': 'tingkat pembesaran, skala tampilan, persentase zoom, 100%',
  'zoom.fit-page': 'pas layar, tampilkan seluruh kanvas, sesuaikan kanvas dengan jendela',
  'zoom.fit-width': 'sesuaikan lebar, paskan ke lebar kanvas, lebar penuh',
}
