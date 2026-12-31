// SPDX-License-Identifier: Apache-2.0
/**
 * The format categories (docs/spec/conversions.md, 10.8; help-site.md, Icons and
 * Conversion diagrams): which category each file format is in, in which order the categories
 * come, the other spellings of a format, and a conversion map's boxes. Pure data, shared by
 * the Help site's icons and maps and the Batch convert page's map.
 */

/**
 * Each category's formats, in category order. A list's order is also the icons' shade order
 * (the Help site's `formatColor`): the first keeps the category colour, so a new format
 * goes at the end of its list.
 */
export const CATEGORY_FORMATS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries({
    document: 'docx odt rtf doc docm dotx pages wps dotm gladdoc',
    spreadsheet: 'xlsx csv ods xls xlsm tsv numbers xlsb xltx xltm xlam gladsheet',
    presentation: 'pptx odp ppt pptm ppsx key potx potm ppsm',
    pdf: 'pdf xps djvu oxps djv',
    picture:
      'jpg png heic webp gif avif tiff bmp psd ico raw jxl tga dng cr2 cr3 nef arw orf rw2 raf apng gladimage',
    vector: 'svg glad ai eps dxf vsdx vsd pub',
    audio: 'mp3 wav flac ogg opus m4a aac gladaudio gladsound',
    music: 'gladmusic musicxml mid mxl mscz abc',
    video: 'mp4 webm mov mkv avi m4v lottie',
    ebook: 'epub azw3 mobi fb2 cbz cbr fbz',
    archive: 'zip 7z tar rar gz bz2 xz',
    font: 'ttf woff2 otf woff',
    code: 'html js css ts py ipynb sql sh tex',
    text: 'txt md log srt vtt ass ssa sbv ttml lrc',
    data: 'json xml yaml toml sqlite ini',
    model: 'stl glb obj gltf 3mf',
    mail: 'eml msg mbox',
    calendar: 'ics vcf',
  }).map(([category, list]) => [category, list.split(' ')]),
)

/** every category in order; `other` (a format no list names) last */
export const FORMAT_CATEGORIES: readonly string[] = [...Object.keys(CATEGORY_FORMATS), 'other']

/** Other spellings of the same format (`jpeg` is `jpg`). */
export const ALIASES: Readonly<Record<string, string>> = {
  jpeg: 'jpg',
  tif: 'tiff',
  heif: 'heic',
  htm: 'html',
  markdown: 'md',
  midi: 'mid',
  yml: 'yaml',
  azw: 'azw3',
  tgz: 'gz',
  dfxp: 'ttml',
}

const clean = (ext: string) => String(ext).toLowerCase().replace(/^\./, '')
/** a format's id: the extension without the dot, lower-case, other spellings mapped */
export const canonical = (ext: string): string => ALIASES[clean(ext)] ?? clean(ext)

const BY_EXT = new Map(
  Object.entries(CATEGORY_FORMATS).flatMap(([category, list]) =>
    list.map((ext) => [ext, category] as const),
  ),
)
/** a format's category, `other` when no list names it */
export const categoryOf = (ext: string): string => BY_EXT.get(canonical(ext)) ?? 'other'

/**
 * A conversion map's boxes: every format the pairs start or end at, once, in its category's
 * box (categories in order, formats sorted), each with the pairs that start at it.
 */
export function mapGroups<P extends { from: string; to: string }>(pairs: readonly P[]) {
  const exts = [...new Set(pairs.flatMap((p) => [p.from, p.to]))].sort()
  return FORMAT_CATEGORIES.map((category) => ({
    category,
    formats: exts
      .filter((ext) => categoryOf(ext) === category)
      .map((ext) => ({ ext, targets: pairs.filter((p) => p.from === ext) })),
  })).filter((g) => g.formats.length)
}
