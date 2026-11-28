// SPDX-License-Identifier: Apache-2.0
/**
 * A `.glad` document's `fonts` (schema 6; docs/spec/font-embedding.md, 5, and
 * docs/format/glad.md, Embedded fonts): the stored setting and the faces the file carries.
 */
import {
  DEFAULT_FONT_EMBED_SETTING,
  FACE_STYLES,
  FONT_EMBED_SCOPES,
  type EmbedFace,
  type FontEmbedScope,
  type FontEmbedSetting,
} from '@gladoffice/platform/font-embed'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import type { DocFonts } from '../types-fonts'

/** a face's source once the package's media are read back: a TrueType or OpenType data URL */
const FONT_SRC = /^data:font\/(ttf|otf);base64,[A-Za-z0-9+/]*={0,2}$/

/** at most this many families and faces: a document uses a handful */
const MAX_FAMILIES = 256

/** The file's scope, else the default (Used characters). */
const scopeOf = (fonts: Pick<DocFonts, 'scope'> | Record<string, unknown>): FontEmbedScope =>
  FONT_EMBED_SCOPES.find((scope) => scope === fonts.scope) ?? DEFAULT_FONT_EMBED_SETTING.scope

/**
 * The document's `fonts` with malformed values left out: a face without a family, a known
 * style or a font file is dropped, a value that is not a setting drops the whole field.
 */
export function sanitizeFonts(raw: Record<string, unknown>): void {
  if (raw.fonts === undefined) return
  const f = raw.fonts as Record<string, unknown> | null
  if (!f || typeof f !== 'object' || Array.isArray(f) || typeof f.embed !== 'boolean') {
    delete raw.fonts
    return
  }
  const name = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.length <= 256
  const families = Array.isArray(f.families)
    ? [...new Set(f.families.filter(name))].slice(0, MAX_FAMILIES)
    : undefined
  const files = Array.isArray(f.files)
    ? (f.files as Record<string, unknown>[])
        .filter(
          (file) =>
            !!file &&
            name(file.family) &&
            (FACE_STYLES as readonly unknown[]).includes(file.style) &&
            typeof file.src === 'string' &&
            FONT_SRC.test(file.src),
        )
        .slice(0, MAX_FAMILIES * 4)
        .map(({ family, style, src }) => ({ family, style, src }))
    : []
  raw.fonts = {
    embed: f.embed,
    scope: scopeOf(f),
    ...(families ? { families } : {}),
    ...(files.length ? { files } : {}),
  } as DocFonts
}

/** The document's stored choice, or the default for a document with no font settings. */
export const gladFontSetting = (fonts: DocFonts | undefined): FontEmbedSetting =>
  fonts
    ? { embed: fonts.embed, scope: scopeOf(fonts), families: fonts.families ?? null }
    : { ...DEFAULT_FONT_EMBED_SETTING }

/** Write the scope and omit settings that use every default and carry no faces. */
function fontsForSave(fonts: DocFonts | undefined): DocFonts | undefined {
  if (!fonts) return
  const { embed, families, files } = fonts
  const scope = scopeOf(fonts)
  if (!embed && scope === DEFAULT_FONT_EMBED_SETTING.scope && !families && !files?.length) return
  return {
    embed,
    scope,
    ...(families ? { families } : {}),
    ...(files?.length ? { files } : {}),
  }
}

/** `documentObject`'s `fonts` entry: the field as saved, or nothing when it says nothing. */
export function fontsEntry(fonts: DocFonts | undefined): { fonts?: DocFonts } {
  const saved = fontsForSave(fonts)
  return saved ? { fonts: saved } : {}
}

/** A TrueType or OpenType (CFF) face, by its first four bytes. */
const fontType = (bytes: Uint8Array) =>
  String.fromCharCode(...bytes.subarray(0, 4)) === 'OTTO' ? 'font/otf' : 'font/ttf'

/** The document's `fonts` for a setting and the faces a save writes with it. */
export function docFontsOf(setting: FontEmbedSetting, faces: readonly EmbedFace[]): DocFonts {
  const files = (setting.embed ? faces : []).map(({ family, style, bytes }) => ({
    family,
    style,
    src: bytesToDataUrl(bytes, fontType(bytes)),
  }))
  return {
    embed: setting.embed,
    scope: setting.scope,
    ...(setting.families ? { families: [...setting.families] } : {}),
    ...(files.length ? { files } : {}),
  }
}
