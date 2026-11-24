// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'SVG biasa berukuran lebih kecil untuk web. Jika dibuka kembali, timeline, tulang, dan nama layer akan hilang.',
  'export.optimize.precision': 'Presisi',
  'export.optimize.precisionHint':
    'Presisi menentukan jumlah digit desimal untuk koordinat dan ukuran. Mengurangi digit memperkecil file dan bisa membuat titik tampak bergeser jika jumlahnya terlalu sedikit.',
  'export.optimize.transformPrecision': 'Presisi transformasi',
  'export.optimize.transformPrecisionHint':
    'Angka di belakang koma yang disimpan untuk transformasi dan matriks path.',
  'export.optimize.multipass': 'Optimasi berulang',
  'export.optimize.multipassHint': 'Mengulang optimasi hingga ukuran file berhenti berkurang.',
  'export.optimize.pretty': 'Rapikan markup',
  'export.optimize.prettyHint':
    'Menambahkan indentasi agar markup mudah dibaca. Ukuran file bertambah.',
  'export.optimize.indent': 'Indentasi',
  'export.optimize.advanced': 'Lanjutan',
  'export.optimize.reset': 'Pulihkan pengaturan bawaan',
  'export.optimize.info': 'Tentang {option}',
  'export.optimize.group.document': 'Dokumen',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': 'Angka dan path',
  'export.optimize.group.colours': 'Warna',
  'export.optimize.group.styles': 'Gaya',
  'export.optimize.group.structure': 'Struktur',
  'export.optimize.group.attributes': 'Atribut',
  'export.optimize.plugin.removeDoctype': 'Hapus doctype',
  'export.optimize.plugin.removeDoctypeHint':
    'Menghapus baris <!DOCTYPE> karena SVG tidak membutuhkannya.',
  'export.optimize.plugin.removeXMLProcInst': 'Hapus deklarasi XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'Menghapus baris <?xml …?> di bagian atas.',
  'export.optimize.plugin.removeComments': 'Hapus komentar',
  'export.optimize.plugin.removeCommentsHint': 'Menghapus <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Hapus metadata',
  'export.optimize.plugin.removeMetadataHint':
    'Menghapus elemen <metadata> (data pembuatan dan lisensi).',
  'export.optimize.plugin.removeEditorsNSData': 'Hapus data editor',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Menghapus atribut dan elemen khusus yang ditambahkan oleh Inkscape, Illustrator, dan editor lain.',
  'export.optimize.plugin.removeTitle': 'Hapus judul',
  'export.optimize.plugin.removeTitleHint':
    'Menghapus <title> yang digunakan pembaca layar dan tooltip. Pertahankan agar gambar tetap aksesibel.',
  'export.optimize.plugin.removeDesc': 'Hapus deskripsi kosong',
  'export.optimize.plugin.removeDescHint':
    'Menghapus elemen <desc> yang kosong atau hanya menyebut aplikasi pembuat file.',
  'export.optimize.plugin.removeDimensions': 'Hapus lebar dan tinggi',
  'export.optimize.plugin.removeDimensionsHint':
    'Menghapus lebar dan tinggi agar skala gambar mengikuti wadahnya. viewBox dipertahankan.',
  'export.optimize.plugin.removeViewBox': 'Hapus viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Menghapus viewBox jika cocok dengan lebar dan tinggi. Gambar tidak lagi menyesuaikan skala.',
  'export.optimize.plugin.cleanupIds': 'Persingkat ID',
  'export.optimize.plugin.cleanupIdsHint':
    'Memperpendek ID dan menghapus ID yang tidak digunakan. ID yang mungkin dirujuk oleh stylesheet atau skrip tetap dipertahankan.',
  'export.optimize.plugin.cleanupNumericValues': 'Bulatkan angka',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Membulatkan angka sesuai presisi dan menghapus satuan bawaan seperti px.',
  'export.optimize.plugin.cleanupListOfValues': 'Bulatkan daftar angka',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Juga membulatkan angka dalam daftar seperti points, viewBox, dan pola garis putus-putus.',
  'export.optimize.plugin.convertPathData': 'Persingkat data path',
  'export.optimize.plugin.convertPathDataHint':
    'Menulis data path dengan perintah relatif dan perintah yang lebih ringkas. Angka dibulatkan sesuai presisi.',
  'export.optimize.plugin.convertTransform': 'Persingkat transformasi',
  'export.optimize.plugin.convertTransformHint':
    'Menggabungkan dan memperpendek daftar transformasi.',
  'export.optimize.plugin.convertShapeToPath': 'Ubah bentuk menjadi path',
  'export.optimize.plugin.convertShapeToPathHint':
    'Mengubah persegi panjang, garis, dan poligon menjadi path. Opsi ini nonaktif secara bawaan karena bentuk beranimasi akan berhenti bergerak.',
  'export.optimize.plugin.convertEllipseToCircle': 'Ubah elips menjadi lingkaran',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Menulis elips dengan jari-jari yang sama sebagai lingkaran.',
  'export.optimize.plugin.mergePaths': 'Gabungkan path',
  'export.optimize.plugin.mergePathsHint':
    'Menggabungkan path berdekatan dengan tampilan yang sama menjadi satu.',
  'export.optimize.plugin.convertColors': 'Persingkat kode warna',
  'export.optimize.plugin.convertColorsHint':
    'Menulis warna dalam bentuk tersingkat, seperti #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Ubah gradien satu stop menjadi warna',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Mengganti gradien yang hanya memiliki satu stop dengan warna stop tersebut.',
  'export.optimize.plugin.mergeStyles': 'Gabungkan elemen gaya',
  'export.optimize.plugin.mergeStylesHint': 'Menggabungkan beberapa elemen <style> menjadi satu.',
  'export.optimize.plugin.inlineStyles': 'Pindahkan gaya ke elemen',
  'export.optimize.plugin.inlineStylesHint':
    'Memindahkan aturan CSS yang hanya cocok dengan satu elemen ke atribut style elemen itu. Opsi ini nonaktif secara bawaan karena dapat mengubah tampilan gambar.',
  'export.optimize.plugin.minifyStyles': 'Ringkas gaya',
  'export.optimize.plugin.minifyStylesHint':
    'Meringkas CSS dalam elemen <style> dan atribut style. Animasi dipertahankan.',
  'export.optimize.plugin.convertStyleToAttrs': 'Ubah gaya menjadi atribut',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Menulis properti gaya sebagai atribut jika hasilnya lebih ringkas.',
  'export.optimize.plugin.collapseGroups': 'Ringkas grup',
  'export.optimize.plugin.collapseGroupsHint':
    'Menghapus grup yang tidak berpengaruh. Opsi ini nonaktif secara bawaan karena merusak animasi karakter yang memakai tulang.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Pindahkan atribut yang sama ke grup',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Memindahkan atribut yang dimiliki semua elemen anak ke grupnya.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Pindahkan transformasi grup ke elemen anak',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Memindahkan transformasi grup ke path di dalamnya.',
  'export.optimize.plugin.removeHiddenElems': 'Hapus elemen tersembunyi',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Menghapus elemen yang tidak terlihat. Opsi ini nonaktif secara bawaan karena bentuk yang awalnya tersembunyi lalu muncul perlahan juga akan terhapus.',
  'export.optimize.plugin.removeEmptyContainers': 'Hapus grup kosong',
  'export.optimize.plugin.removeEmptyContainersHint': 'Menghapus grup dan wadah lain yang kosong.',
  'export.optimize.plugin.removeUselessDefs': 'Hapus definisi yang tidak dipakai',
  'export.optimize.plugin.removeUselessDefsHint':
    'Menghapus gradien, pola, dan definisi lain yang tidak digunakan.',
  'export.optimize.plugin.removeEmptyText': 'Hapus teks kosong',
  'export.optimize.plugin.removeEmptyTextHint': 'Menghapus elemen teks yang tidak berisi teks.',
  'export.optimize.plugin.sortDefsChildren': 'Urutkan definisi',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Mengurutkan definisi agar hasil kompresi file lebih kecil.',
  'export.optimize.plugin.cleanupAttrs': 'Rapikan spasi atribut',
  'export.optimize.plugin.cleanupAttrsHint':
    'Menghapus pemisah baris dan spasi berlebih dalam nilai atribut.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Hapus atribut usang',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Menghapus atribut yang tidak lagi didefinisikan oleh SVG jika atribut itu tidak berpengaruh.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Hapus atribut tak dikenal atau bernilai bawaan',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Menghapus atribut yang tidak dikenali SVG dan atribut yang nilainya sama dengan nilai bawaan.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Hapus atribut grup yang tak terpakai',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Menghapus atribut grup yang tidak dapat diwarisi elemen anak.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Hapus goresan dan isi yang tak terpakai',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Menghapus pengaturan goresan dan isi yang tidak menggambar apa pun.',
  'export.optimize.plugin.cleanupEnableBackground': 'Hapus enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Menghapus atribut lama enable-background jika tidak diperlukan oleh filter apa pun.',
  'export.optimize.plugin.removeEmptyAttrs': 'Hapus atribut kosong',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Menghapus atribut yang nilainya kosong.',
  'export.optimize.plugin.removeUnusedNS': 'Hapus namespace yang tidak dipakai',
  'export.optimize.plugin.removeUnusedNSHint':
    'Menghapus deklarasi namespace yang tidak digunakan.',
  'export.optimize.plugin.sortAttrs': 'Urutkan atribut',
  'export.optimize.plugin.sortAttrsHint':
    'Menulis atribut dalam urutan yang tetap agar hasil kompresi file lebih kecil.',
  'export.optimize.plugin.removeXlink': 'Ganti xlink:href dengan href',
  'export.optimize.plugin.removeXlinkHint':
    'Menulis tautan dengan href, yang didukung browser saat ini. Aplikasi penampil yang sangat lama memerlukan xlink:href.',
} satisfies Record<OptimizeKey, string>
