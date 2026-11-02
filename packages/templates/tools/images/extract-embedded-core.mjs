// SPDX-License-Identifier: MIT
/**
 * Embedded pictures (IMAGES.md, Embedded pictures): the rules of `extract-embedded.mjs`,
 * pure so the tests can check them. A template picture held as a data URL of
 * `ASSET_LIMITS.embeddedChars` characters or more is moved to a shipped picture,
 * `asset:<file>`; identical pictures (the same decoded bytes) become one file.
 */
import { ASSET_LIMITS } from '../../scripts/assets-core.mjs'
import { forEachPictureSource } from '../../scripts/picture-sources.mjs'

/** What the manifest's `generator` says of an extracted picture. */
export const EXTRACTED_GENERATOR =
  "extracted from the template's embedded data (tools/images/extract-embedded.mjs)"

const DATA_URL = /^data:(image\/[a-z0-9.+-]+)((?:;[^,;]*)*?)(;base64)?,/i

/**
 * The picture a data URL holds: its type and bytes, or null for anything else.
 * @param {string} src
 * @returns {{ mime: string, bytes: Buffer } | null}
 */
export function decodeDataUrl(src) {
  const m = DATA_URL.exec(src)
  if (!m) return null
  const body = src.slice(m[0].length)
  const bytes = m[3] ? Buffer.from(body, 'base64') : Buffer.from(decodeURIComponent(body), 'utf8')
  return { mime: m[1].toLowerCase(), bytes }
}

/**
 * The embedded pictures of a template that must move to shipped pictures: data URLs of
 * `limit` characters or more in a picture source (`forEachPictureSource`).
 * @returns {{ field: string, holder: any, page: number, element?: any, src: string }[]}
 */
export function embeddedPictures(template, limit = ASSET_LIMITS.embeddedChars) {
  const out = []
  forEachPictureSource(template, (source) => {
    const src = source.holder.src
    if (src.startsWith('data:') && src.length >= limit) out.push({ ...source, src })
  })
  return out
}

const slug = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')

/** The short id at the end of a template id (`g32536`, `tl010`), else the whole id. */
export function templateShortId(id) {
  return /-((?:g|tl)\d+)$/.exec(id)?.[1] ?? slug(id)
}

/**
 * The file name for an extracted picture on picture site `site` (IMAGES.md, Embedded
 * pictures): a texture `img<N>-texture-<kind>-<hash>`, any other picture
 * `img<N>-<template short id>-<element id, or page-<n>>`, with `ext`. `taken(name)` says a
 * name is used by another picture; the hash then tells them apart.
 */
export function extractedName({ template, use, sha256, ext, site, taken }) {
  const prefix = site ? `img${site}-` : ''
  const texture = use.holder.texture
  if (texture)
    return `${prefix}texture-${slug(texture.kind) || 'tile'}-${sha256.slice(0, 10)}.${ext}`
  const what =
    slug(use.element?.id) ||
    `page-${use.page + 1}${use.field === 'background' ? '-background' : ''}`
  const base = `${prefix}${templateShortId(template.id)}-${what}`
  for (const name of [`${base}.${ext}`, `${base}-${sha256.slice(0, 8)}.${ext}`])
    if (!taken(name)) return name
  throw new Error(`no free name for ${base}`)
}

/** The manifest record of an extracted picture (sizes are added when it is written). */
export function extractedRecord({ template, kind }) {
  return {
    kind,
    method: 'extracted',
    extractedFrom: template.id,
    generator: EXTRACTED_GENERATOR,
    author: template.author,
    license: 'CC0-1.0',
    createdAt: String(template.created).slice(0, 10),
  }
}

/** The manifest kind of an extracted picture unless a label says otherwise. */
export const defaultKind = (use) => (use.holder.texture ? 'texture' : 'illustration')
