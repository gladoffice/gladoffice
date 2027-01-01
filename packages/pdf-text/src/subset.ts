// SPDX-License-Identifier: Apache-2.0
/**
 * Font subsetting with HarfBuzz's hb-subset (harfbuzzjs' standalone harfbuzz-subset.wasm):
 * a TrueType face cut down to the characters a PDF draws. pdf-lib's own subsetting
 * (fontkit) drops glyph outlines of some faces (Carlito, Noto Sans SC: the text extracts
 * but renders blank), so the PDF embeds this subset whole instead. The calls follow
 * GenOffice's former PDF editor (apps/pdf/src/main/font-subset.ts).
 */

/** harfbuzz-subset.wasm exports we call (numbers are pointers into its linear memory) */
interface HbSubset {
  memory: WebAssembly.Memory
  malloc(size: number): number
  free(ptr: number): void
  hb_blob_create(data: number, len: number, mode: number, userData: number, destroy: number): number
  hb_blob_destroy(blob: number): void
  hb_blob_get_data(blob: number, len: number): number
  hb_blob_get_length(blob: number): number
  hb_face_create(blob: number, index: number): number
  hb_face_destroy(face: number): void
  hb_face_reference_blob(face: number): number
  hb_set_add(set: number, value: number): void
  hb_subset_input_create_or_fail(): number
  hb_subset_input_destroy(input: number): void
  hb_subset_input_unicode_set(input: number): number
  hb_subset_input_glyph_set(input: number): number
  hb_subset_input_set_flags(input: number, flags: number): void
  hb_subset_input_pin_all_axes_to_default(input: number, face: number): number
  hb_subset_input_pin_axis_location(input: number, face: number, tag: number, value: number): number
  hb_subset_or_fail(face: number, input: number): number
}

/** Characters that many faces give a glyph without outline and width; some draw the joiners. */
export const ZERO_WIDTH = '\u200b\u200c\u200d\ufeff'
/**
 * Hebrew to Myanmar, Khmer, and the Hebrew and Arabic forms: shaped text needs a blank glyph
 * (shaped-font.ts). Kept here, as an export cuts a face more than once on its way to the PDF.
 */
const SHAPED = /[\u0590-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufefc]/

const HB_MEMORY_MODE_WRITABLE = 2
/** HB_SUBSET_FLAGS_RETAIN_GIDS and HB_SUBSET_FLAGS_NO_LAYOUT_CLOSURE */
const ONLY_GLYPHS = 0x202
/** HB_TAG('w','g','h','t') */
const WGHT = 0x77676874

/** HarfBuzz's tag number of a four-character axis tag */
const hbTag = (tag: string) =>
  ((tag.charCodeAt(0) << 24) |
    (tag.charCodeAt(1) << 16) |
    (tag.charCodeAt(2) << 8) |
    tag.charCodeAt(3)) >>>
  0

/** Loads the wasm bytes (a fetch in the browser, a file read in tests). */
export type WasmSource = () => Promise<BufferSource>

export interface SubsetOptions {
  /**
   * The weight to draw: a variable font becomes a static instance at this `wght` (its
   * other axes at their defaults), so a PDF viewer draws what the page showed.
   */
  weight?: number
  /**
   * Other axes to pin by tag (`wdth` in percent, `opsz`, `CASL`…), with `weight`: the
   * instance the page drew (font-stretch, font-variation-settings). Axes the font lacks
   * are ignored; the rest stay at their defaults.
   */
  axes?: Record<string, number>
  /** Glyphs to keep besides the text's, when it is laid out already: all keep their numbers */
  glyphs?: number[]
  /** The face to cut out of a collection (`.ttc`); 0 for a single font */
  faceIndex?: number
}

export interface Subsetter {
  /** `font` cut down to the code points of `text` (and what layout needs for them) */
  subset(font: Uint8Array, text: string, options?: SubsetOptions): Promise<Uint8Array>
}

export function subsetter(wasm: WasmSource): Subsetter {
  let hb: Promise<HbSubset> | null = null
  // one linear memory: one subset at a time
  let chain: Promise<unknown> = Promise.resolve()
  return {
    subset(font, text, options = {}) {
      const ready = (hb ??= wasm()
        .then((bytes) => WebAssembly.instantiate(bytes))
        .then(({ instance }) => instance.exports as unknown as HbSubset)
        .catch((error) => {
          hb = null // a failed download is tried again at the next font
          throw error
        }))
      const run = chain.then(async () => cut(await ready, font, text, options))
      chain = run.catch(() => undefined)
      return run
    },
  }
}

function cut(hb: HbSubset, font: Uint8Array, text: string, options: SubsetOptions): Uint8Array {
  const input = hb.hb_subset_input_create_or_fail()
  if (!input) throw new Error('hb_subset_input_create_or_fail failed')
  const fontPtr = hb.malloc(font.byteLength)
  // views are taken after each allocation: malloc may grow (and detach) the memory
  new Uint8Array(hb.memory.buffer).set(font, fontPtr)
  const blob = hb.hb_blob_create(fontPtr, font.byteLength, HB_MEMORY_MODE_WRITABLE, 0, 0)
  const face = hb.hb_face_create(blob, options.faceIndex ?? 0)
  hb.hb_blob_destroy(blob)
  let subset = 0
  let result = 0
  try {
    const unicodes = hb.hb_subset_input_unicode_set(input)
    for (const char of SHAPED.test(text) ? text + ZERO_WIDTH : text)
      hb.hb_set_add(unicodes, char.codePointAt(0)!)
    if (options.glyphs) {
      hb.hb_subset_input_set_flags(input, ONLY_GLYPHS)
      const glyphs = hb.hb_subset_input_glyph_set(input)
      for (const glyph of options.glyphs) hb.hb_set_add(glyphs, glyph)
    }
    if (options.weight !== undefined || options.axes) {
      // a static font has no axes: these calls leave it as it is
      hb.hb_subset_input_pin_all_axes_to_default(input, face)
      if (options.weight !== undefined)
        hb.hb_subset_input_pin_axis_location(input, face, WGHT, options.weight)
      for (const [tag, value] of Object.entries(options.axes ?? {}))
        if (/^[\x20-\x7e]{4}$/.test(tag) && Number.isFinite(value))
          hb.hb_subset_input_pin_axis_location(input, face, hbTag(tag), value)
    }
    subset = hb.hb_subset_or_fail(face, input)
    if (!subset) throw new Error('hb_subset_or_fail failed')
    result = hb.hb_face_reference_blob(subset)
    const length = hb.hb_blob_get_length(result)
    if (!length) throw new Error('hb-subset produced an empty font')
    const data = hb.hb_blob_get_data(result, 0)
    // fontkit 1.1.1 reads a ten-byte glyf header even for an empty final glyph
    // (Cairo's space). Trailing zero padding supplies its empty bounding box without
    // changing any sfnt table or checksum.
    const bytes = new Uint8Array(length + 12)
    bytes.set(new Uint8Array(hb.memory.buffer, data, length))
    return bytes
  } finally {
    if (result) hb.hb_blob_destroy(result)
    if (subset) hb.hb_face_destroy(subset)
    hb.hb_face_destroy(face)
    hb.hb_subset_input_destroy(input)
    hb.free(fontPtr)
  }
}

/**
 * harfbuzz-subset.wasm in the workspace's hoisted node_modules (harfbuzzjs exports no
 * path to it); the bundler copies it into the build and loads it only when used.
 */
export const subsetWasmUrl = new URL(
  '../../../node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm',
  import.meta.url,
).href

/** Fetches harfbuzz-subset.wasm from our own origin. */
export const fetchSubsetWasm: WasmSource = async () => {
  const response = await fetch(subsetWasmUrl)
  if (!response.ok) throw new Error('The font subsetter could not be loaded.')
  return await response.arrayBuffer()
}
