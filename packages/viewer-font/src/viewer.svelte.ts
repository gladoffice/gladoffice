// SPDX-License-Identifier: Apache-2.0
/** The Font viewer (docs/spec/viewers.md, Font) on the shared viewer frame. */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import { FONT_FORMATS } from './formats'
import FontView from './FontView.svelte'
import { stringsFor, text, uiLang } from './i18n'
import { fontFile } from './load'
import { faceNames, FontError, readFont } from './sfnt'

let loaded = 0

export async function openFont(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  let lang = uiLang(context.lang)
  let strings = await stringsFor(lang)
  let font
  try {
    font = await fontFile(file.bytes)
  } catch (error) {
    const reason = error instanceof FontError ? error.reason : 'corrupt'
    throw new Error(text(strings, lang, reason), { cause: error })
  }
  let info
  // a collection opens as its first face; every face is listed for the agent
  let faces: { family: string; style: string }[] | undefined
  try {
    info = readFont(font.sfnt)
    faces = font.faces && faceNames(font.faces)
  } catch (error) {
    throw new Error(text(strings, lang, 'corrupt'), { cause: error })
  }
  const { sfnt, format } = font

  // the browser draws the glyphs with the file itself
  const family = `gladoffice-viewer-font-${++loaded}`
  let face: FontFace | undefined
  if (typeof FontFace !== 'undefined') {
    face = new FontFace(family, (format === 'collection' ? sfnt : file.bytes).slice().buffer)
    document.fonts.add(face)
    await face.load().catch(() => undefined)
  }

  const props = $state({ info, family, lang, strings })
  const converters: Converter[] = [
    {
      ...(info.cff ? FONT_FORMATS.otf : FONT_FORMATS.ttf),
      convert: async () => sfnt,
    },
    {
      ...FONT_FORMATS.woff2,
      async convert({ onProgress }) {
        if (format === 'woff2') return file.bytes
        // the WOFF2 writer and its Brotli compressor load on first use
        return (await import('./woff2-write')).sfntToWoff2(sfnt, onProgress)
      },
    },
  ]

  return {
    mount(target) {
      const view = mount(FontView, { target, props })
      return () => {
        void unmount(view)
        if (face) document.fonts.delete(face)
      }
    },
    converters,
    reader: () => import('./reader').then((m) => m.fontReader(info, format, faces)),
    async setLang(code) {
      lang = uiLang(code)
      strings = await stringsFor(lang)
      props.lang = lang
      props.strings = strings
    },
  }
}
