// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'Fail SVG biasa yang lebih kecil untuk web. Garis masa, tulang dan nama lapisan akan hilang apabila fail ini dibuka semula.',
  'export.optimize.precision': 'Ketepatan',
  'export.optimize.precisionHint':
    'Bilangan tempat perpuluhan yang dikekalkan dalam koordinat dan saiz. Kurangkan bilangannya untuk mengecilkan fail, tetapi jika terlalu sedikit, titik akan beralih dengan ketara.',
  'export.optimize.transformPrecision': 'Ketepatan transformasi',
  'export.optimize.transformPrecisionHint':
    'Bilangan tempat perpuluhan yang dikekalkan dalam transformasi dan matriks laluan.',
  'export.optimize.multipass': 'Ulang pengoptimuman',
  'export.optimize.multipassHint':
    'Mengulangi pengoptimuman sehingga saiz fail tidak lagi berkurang.',
  'export.optimize.pretty': 'Format kemas',
  'export.optimize.prettyHint':
    'Menambah inden pada markup supaya mudah dibaca. Saiz fail akan bertambah.',
  'export.optimize.indent': 'Inden',
  'export.optimize.advanced': 'Lanjutan',
  'export.optimize.reset': 'Pulihkan tetapan lalai',
  'export.optimize.info': 'Perihal {option}',
  'export.optimize.group.document': 'Dokumen',
  'export.optimize.group.ids': 'ID',
  'export.optimize.group.numbers': 'Nombor dan laluan',
  'export.optimize.group.colours': 'Warna',
  'export.optimize.group.styles': 'Gaya',
  'export.optimize.group.structure': 'Struktur',
  'export.optimize.group.attributes': 'Atribut',
  'export.optimize.plugin.removeDoctype': 'Alih keluar doctype',
  'export.optimize.plugin.removeDoctypeHint':
    'Mengalih keluar baris <!DOCTYPE> kerana SVG tidak memerlukannya.',
  'export.optimize.plugin.removeXMLProcInst': 'Alih keluar pengisytiharan XML',
  'export.optimize.plugin.removeXMLProcInstHint':
    'Mengalih keluar baris <?xml …?> di bahagian atas fail.',
  'export.optimize.plugin.removeComments': 'Alih keluar komen',
  'export.optimize.plugin.removeCommentsHint': 'Mengalih keluar <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Alih keluar metadata',
  'export.optimize.plugin.removeMetadataHint':
    'Mengalih keluar elemen <metadata> (maklumat penciptaan dan lesen).',
  'export.optimize.plugin.removeEditorsNSData': 'Alih keluar data editor',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Mengalih keluar atribut dan elemen yang ditambah oleh Inkscape, Illustrator dan editor lain untuk kegunaan sendiri.',
  'export.optimize.plugin.removeTitle': 'Alih keluar tajuk',
  'export.optimize.plugin.removeTitleHint':
    'Mengalih keluar <title> yang digunakan oleh pembaca skrin dan petua alat. Kekalkan supaya grafik mudah diakses.',
  'export.optimize.plugin.removeDesc': 'Alih keluar perihalan kosong',
  'export.optimize.plugin.removeDescHint':
    'Mengalih keluar elemen <desc> yang kosong atau sekadar menyatakan aplikasi yang menghasilkan fail.',
  'export.optimize.plugin.removeDimensions': 'Alih keluar lebar dan tinggi',
  'export.optimize.plugin.removeDimensionsHint':
    'Mengalih keluar lebar dan tinggi supaya saiz imej mengikut bekasnya. Atribut viewBox dikekalkan.',
  'export.optimize.plugin.removeViewBox': 'Alih keluar viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Mengalih keluar viewBox apabila sepadan dengan lebar dan tinggi. Imej tidak lagi diskalakan.',
  'export.optimize.plugin.cleanupIds': 'Pendekkan ID',
  'export.optimize.plugin.cleanupIdsHint':
    'Memendekkan ID dan mengalih keluar ID yang tidak digunakan. ID yang mungkin digunakan oleh helaian gaya atau skrip dikekalkan.',
  'export.optimize.plugin.cleanupNumericValues': 'Bundarkan nombor',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Membundarkan nombor mengikut ketepatan yang ditetapkan dan mengalih keluar unit lalai seperti px.',
  'export.optimize.plugin.cleanupListOfValues': 'Bundarkan senarai nombor',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Turut membundarkan nombor dalam senarai (titik, viewBox dan tatasusunan sengkang).',
  'export.optimize.plugin.convertPathData': 'Pendekkan data laluan',
  'export.optimize.plugin.convertPathDataHint':
    'Menulis data laluan dengan arahan relatif dan arahan yang lebih pendek, serta membundarkan nilai mengikut ketepatan yang ditetapkan.',
  'export.optimize.plugin.convertTransform': 'Pendekkan transformasi',
  'export.optimize.plugin.convertTransformHint':
    'Menggabungkan dan memendekkan senarai transformasi.',
  'export.optimize.plugin.convertShapeToPath': 'Tukar bentuk kepada laluan',
  'export.optimize.plugin.convertShapeToPathHint':
    'Menukar segi empat tepat, garis dan poligon kepada laluan. Dimatikan secara lalai kerana bentuk beranimasi akan berhenti bergerak.',
  'export.optimize.plugin.convertEllipseToCircle': 'Tukar elips kepada bulatan',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Menulis elips yang jejarinya sama sebagai bulatan.',
  'export.optimize.plugin.mergePaths': 'Gabungkan laluan',
  'export.optimize.plugin.mergePathsHint':
    'Menggabungkan laluan bersebelahan yang kelihatan sama menjadi satu laluan.',
  'export.optimize.plugin.convertColors': 'Pendekkan kod warna',
  'export.optimize.plugin.convertColorsHint':
    'Menulis kod warna dalam bentuk terpendek, seperti #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'Kecerunan satu perhentian kepada warna',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Menggantikan kecerunan yang hanya mempunyai satu perhentian dengan warna pada perhentian itu.',
  'export.optimize.plugin.mergeStyles': 'Gabungkan elemen gaya',
  'export.optimize.plugin.mergeStylesHint': 'Menggabungkan beberapa elemen <style> menjadi satu.',
  'export.optimize.plugin.inlineStyles': 'Alihkan gaya ke elemen',
  'export.optimize.plugin.inlineStylesHint':
    'Mengalihkan peraturan CSS yang sepadan dengan satu elemen ke atribut style elemen itu. Dimatikan secara lalai kerana rupa lukisan mungkin berubah.',
  'export.optimize.plugin.minifyStyles': 'Ringkaskan kod gaya',
  'export.optimize.plugin.minifyStylesHint':
    'Memendekkan kod CSS dalam elemen <style> dan atribut style. Animasi dikekalkan.',
  'export.optimize.plugin.convertStyleToAttrs': 'Tukar gaya kepada atribut',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Menulis sifat gaya sebagai atribut jika hasilnya lebih pendek.',
  'export.optimize.plugin.collapseGroups': 'Ringkaskan kumpulan',
  'export.optimize.plugin.collapseGroupsHint':
    'Mengalih keluar kumpulan yang tidak diperlukan. Dimatikan secara lalai kerana animasi watak yang menggunakan tulang akan berhenti berfungsi.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Alihkan atribut sepunya ke kumpulan',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Mengalihkan atribut yang dikongsi oleh semua elemen anak ke kumpulan induknya.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Alihkan transformasi kumpulan ke elemen anak',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'Mengalihkan transformasi kumpulan ke laluan di dalamnya.',
  'export.optimize.plugin.removeHiddenElems': 'Alih keluar elemen tersembunyi',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Mengalih keluar elemen yang tidak kelihatan. Dimatikan secara lalai kerana bentuk yang muncul secara beransur-ansur turut dialih keluar.',
  'export.optimize.plugin.removeEmptyContainers': 'Alih keluar kumpulan kosong',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Mengalih keluar kumpulan dan bekas lain yang kosong.',
  'export.optimize.plugin.removeUselessDefs': 'Alih keluar definisi tidak digunakan',
  'export.optimize.plugin.removeUselessDefsHint':
    'Mengalih keluar kecerunan, corak dan definisi lain yang tidak digunakan.',
  'export.optimize.plugin.removeEmptyText': 'Alih keluar teks kosong',
  'export.optimize.plugin.removeEmptyTextHint':
    'Mengalih keluar elemen teks yang tidak mengandungi teks.',
  'export.optimize.plugin.sortDefsChildren': 'Isih definisi',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Menyusun definisi supaya fail dapat dimampatkan dengan lebih baik.',
  'export.optimize.plugin.cleanupAttrs': 'Kemaskan jarak dalam atribut',
  'export.optimize.plugin.cleanupAttrsHint':
    'Mengalih keluar pemisah baris dan ruang tambahan dalam nilai atribut.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Alih keluar atribut lapuk',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Mengalih keluar atribut yang tidak lagi ditakrifkan oleh SVG jika atribut itu tidak memberi kesan.',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'Alih keluar atribut tidak dikenali dan lalai',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Mengalih keluar atribut yang tidak dikenali oleh SVG serta atribut yang nilainya sama dengan nilai lalai.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs':
    'Alih keluar atribut kumpulan berlebihan',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Mengalih keluar atribut kumpulan yang tidak boleh diwarisi oleh elemen anaknya.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Alih keluar strok dan isian tanpa kesan',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Mengalih keluar tetapan strok dan isian yang tidak melukis apa-apa.',
  'export.optimize.plugin.cleanupEnableBackground': 'Alih keluar enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Mengalih keluar atribut lama enable-background apabila tiada penapis yang memerlukannya.',
  'export.optimize.plugin.removeEmptyAttrs': 'Alih keluar atribut kosong',
  'export.optimize.plugin.removeEmptyAttrsHint':
    'Mengalih keluar atribut yang mempunyai nilai kosong.',
  'export.optimize.plugin.removeUnusedNS': 'Alih keluar ruang nama tidak digunakan',
  'export.optimize.plugin.removeUnusedNSHint':
    'Mengalih keluar pengisytiharan ruang nama yang tidak digunakan.',
  'export.optimize.plugin.sortAttrs': 'Isih atribut',
  'export.optimize.plugin.sortAttrsHint':
    'Menulis atribut dalam susunan tetap supaya fail dapat dimampatkan dengan lebih baik.',
  'export.optimize.plugin.removeXlink': 'Guna href menggantikan xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Menulis pautan dengan href yang boleh dibaca oleh pelayar moden. Pemapar yang sangat lama memerlukan xlink:href.',
} satisfies Record<OptimizeKey, string>
