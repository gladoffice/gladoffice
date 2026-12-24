// SPDX-License-Identifier: Apache-2.0
import { uid } from '../utils/id'
import type { ArtboardDocument } from '../types'
import { editableUnknownFields, type UnknownElement } from '../types-unknown'
import { COMMON_ELEMENT_FIELDS } from './glad-fields'

type Json = Record<string, unknown>

/** Marks only actual element objects at the file boundary. Never written as a JSON field. */
export const opaqueElement = Symbol('unknown .glad element')
type OpaquePayload = { original: Json; media?: Record<string, string> }
export type OpaqueJson = Json & { [opaqueElement]: OpaquePayload }

export const isOpaque = (value: object): value is OpaqueJson => opaqueElement in value

export interface GladWireDocument {
  doc: ArtboardDocument
  opaque: { element: Json; payload: OpaquePayload }[]
}

/**
 * Copy state proxies, strings shared and undefined fields left out, as JSON has none. Keep
 * symbol payloads beside the tree so user keys stay untouched.
 */
export function gladDocumentForWorker(doc: ArtboardDocument): GladWireDocument {
  const opaque: GladWireDocument['opaque'] = []
  const copy = (value: unknown): unknown => {
    if (!value || typeof value !== 'object') return value
    if (Array.isArray(value)) return value.map(copy)
    const entries = Object.entries(value).filter(([, item]) => item !== undefined)
    for (const entry of entries) entry[1] = copy(entry[1])
    const element = Object.fromEntries(entries)
    if (isOpaque(value))
      opaque.push({ element, payload: copy(value[opaqueElement]) as OpaquePayload })
    return element
  }
  return { doc: copy(doc) as ArtboardDocument, opaque }
}

/** Structured clone keeps each entry's reference to its element in the copied tree. */
export function gladDocumentFromWorker({ doc, opaque }: GladWireDocument): ArtboardDocument {
  for (const { element, payload } of opaque) Object.assign(element, { [opaqueElement]: payload })
  return doc
}

export const POSTER_DATA = /^data:image\/(png|jpeg|webp|gif|avif|svg\+xml);base64,/i
export const isPoster = (value: unknown): value is string =>
  typeof value === 'string' && POSTER_DATA.test(value)

/** Keep the untouched file object separate from the common fields the editor sanitises. */
export function openUnknown(raw: Json): UnknownElement {
  const { original, media } = isOpaque(raw)
    ? raw[opaqueElement]
    : { original: raw, media: undefined }
  const common = Object.fromEntries(
    COMMON_ELEMENT_FIELDS.filter((key) => Object.hasOwn(raw, key)).map((key) => [key, raw[key]]),
  )
  const initial = {
    x: raw.x as number,
    y: raw.y as number,
    width: raw.width as number,
    height: raw.height as number,
    id: typeof raw.id === 'string' ? raw.id : uid(),
    rotation: typeof raw.rotation === 'number' && Number.isFinite(raw.rotation) ? raw.rotation : 0,
    opacity:
      typeof raw.opacity === 'number' && raw.opacity >= 0 && raw.opacity <= 1 ? raw.opacity : 1,
    name: typeof raw.name === 'string' ? raw.name : undefined,
    locked: typeof raw.locked === 'boolean' ? raw.locked : undefined,
    hidden: typeof raw.hidden === 'boolean' ? raw.hidden : undefined,
    poster: isPoster(raw.poster) ? raw.poster : undefined,
  }
  return {
    ...structuredClone(common),
    ...initial,
    initial,
    type: 'unknown',
    originalType: raw.type as string,
    original,
    ...(media && { media }),
  } as UnknownElement
}

/** Overlay edited fields in place in a copy, preserving explicit defaults and property order. */
export function saveUnknown(el: UnknownElement): OpaqueJson {
  const out = { ...el.original }
  for (const key of editableUnknownFields) {
    if (el[key] !== el.initial[key] || (key === 'poster' && el.poster !== undefined)) {
      if (el[key] === undefined) delete out[key]
      else out[key] = el[key]
    }
  }
  return { ...out, [opaqueElement]: { original: el.original, media: el.media } }
}
