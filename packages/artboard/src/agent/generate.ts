// SPDX-License-Identifier: Apache-2.0
import { fitScriptFonts } from './script-fonts'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { clearRunStyles } from '../text/runs'
import { createPage } from '../utils/factory'
import { newElementOf } from './design-ops'
import {
  designPalette,
  extendedPalette,
  fixTextContrast,
  mapDocColors,
  mappingFn,
  paletteMapping,
  wholePaletteMapping,
} from '../utils/recolor'
import { ACCENT_SLOTS, mapThemeColors } from '../utils/theme'
import { checkDesign, type DesignVerdict } from './validate'

/**
 * "Describe a design" and "Restyle" (docs/spec/agent-editors.md): pure document
 * transformations the artboard agent installs as one undoable edit.
 */

const MAX_PAGES = 60
const MAX_ELEMENTS = 400

/** A generated design's input schema, small enough for every provider. */
export const GENERATED_DESIGN_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    width: { type: 'number', description: 'page width in px (ignored for a presentation)' },
    height: { type: 'number', description: 'page height in px (ignored for a presentation)' },
    pages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          background: { type: 'string', description: 'a CSS color' },
          name: { type: 'string' },
          notes: { type: 'string', description: 'speaker notes of a slide' },
          elements: {
            type: 'array',
            description:
              'text, shape, image or line elements: {type, x, y, width, height, …fields}; unset fields take the editor defaults',
            items: { type: 'object' },
          },
        },
      },
    },
  },
  required: ['pages'],
} as const

type BuiltDesign =
  | {
      ok: true
      doc: ArtboardDocument
      verdict: DesignVerdict
      /** the families changed to draw their text's script */
      fonts: ReturnType<typeof fitScriptFonts>
    }
  | { ok: false; errors: string[] }

const plainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * The document a generated description makes, built with the editor's factory and
 * checked with the template validator. Images are placeholders; groups, ids and
 * unknown element types are not accepted. Schema errors reject the whole design.
 */
/** an id a model may give its element: a short name of letters, digits, - and _ */
const OWN_ID = /^[A-Za-z][\w-]{0,63}$/

export function buildDesign(current: ArtboardDocument, input: unknown): BuiltDesign {
  if (!plainObject(input) || !Array.isArray(input.pages) || !input.pages.length)
    return { ok: false, errors: ['document.pages must be a non-empty array'] }
  if (input.pages.length > MAX_PAGES)
    return { ok: false, errors: [`a design has at most ${MAX_PAGES} pages`] }
  const errors: string[] = []
  const deck = current.kind === 'deck'
  const size = (value: unknown, fallback: number) =>
    !deck && typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  let count = 0
  const ids = new Set<string>()
  const pages: Page[] = input.pages.map((raw, index) => {
    const spec = plainObject(raw) ? raw : {}
    const page = createPage(typeof spec.background === 'string' ? spec.background : '#ffffff')
    if (typeof spec.name === 'string' && spec.name.trim()) page.name = spec.name.trim()
    if (deck && typeof spec.notes === 'string' && spec.notes) page.notes = spec.notes
    const elements = Array.isArray(spec.elements) ? spec.elements : []
    count += elements.length
    page.elements = elements.flatMap((value, k): CanvasElement[] => {
      const where = `page ${index} element ${k}`
      if (!plainObject(value)) {
        errors.push(`${where}: must be an object`)
        return []
      }
      // images are placeholders until the user supplies a picture
      const { type, id, src: _src, ...fields } = value
      if (typeof type !== 'string' || !['text', 'shape', 'image', 'line'].includes(type)) {
        errors.push(`${where}: type must be text, shape, image or line`)
        return []
      }
      // the fields design_apply's addElement takes, checked the same way
      const el = newElementOf(JSON.parse(JSON.stringify({ type, ...fields })))
      if (typeof el === 'string') {
        errors.push(`${where}: ${el}`)
        return []
      }
      // the model's own id stays when usable and unique, so its later edits find the
      // element by the name it chose; otherwise the editor's id
      if (typeof id === 'string' && OWN_ID.test(id) && !ids.has(id)) el.id = id
      ids.add(el.id)
      return [el]
    })
    return page
  })
  if (count > MAX_ELEMENTS) errors.push(`a design has at most ${MAX_ELEMENTS} elements`)
  // a family that does not draw the text's script (Inter for Chinese) takes one that does
  const fonts = fitScriptFonts(pages)
  if (errors.length) return { ok: false, errors: errors.slice(0, 20) }
  const doc: ArtboardDocument = {
    ...current,
    width: size(input.width, current.width),
    height: size(input.height, current.height),
    pages,
    ...(typeof input.name === 'string' && input.name.trim() ? { name: input.name.trim() } : {}),
  }
  const verdict = checkDesign(doc)
  if (verdict.errors.length) return { ok: false, errors: verdict.errors.slice(0, 20) }
  return { ok: true, doc, verdict, fonts }
}

interface RestyleInput {
  palette?: string[]
  mode?: 'whole' | 'accents'
  font?: string
}

/**
 * Map the design onto a palette as the Recolor panel does, keeping text readable, and
 * optionally set every text box's font family. Mutates `doc`
 * (an immer draft); returns how many colors moved and texts changed font.
 */
export function restyle(
  doc: ArtboardDocument,
  input: RestyleInput,
): { colors: number; fonts: number } {
  let colors = 0,
    fonts = 0
  if (input.palette?.length) {
    const mode = input.mode ?? 'whole'
    const current = designPalette(doc)
    const map =
      mode === 'accents'
        ? paletteMapping(current, input.palette)
        : wholePaletteMapping(current, input.palette)
    colors = map.size
    if (map.size) {
      mapDocColors(doc, mappingFn(map))
      // a deck's theme accents follow, as from the Colors panel
      mapThemeColors(doc, mappingFn(map), ACCENT_SLOTS)
      // either mode keeps text readable: an accent can land on a text over a dark band
      fixTextContrast(doc, extendedPalette(input.palette))
    }
  }
  if (input.font) {
    const visit = (els: CanvasElement[]) => {
      for (const el of els) {
        if (el.type === 'group') visit(el.children)
        else if (el.type === 'text') {
          const text = el as TextElement
          if (text.fontFamily !== input.font) fonts++
          text.fontFamily = input.font!
          clearRunStyles(text, ['fontFamily'])
        }
      }
    }
    doc.pages.forEach((page) => visit(page.elements))
  }
  return { colors, fonts }
}
