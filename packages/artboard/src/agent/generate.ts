// SPDX-License-Identifier: Apache-2.0
import { fitScriptFonts } from './script-fonts'
import { OpError } from '@gladoffice/platform/op-catalog'
import { resolveKind } from '../export/html/kind'
import type { ArtboardDocument, CanvasElement, Page, TextElement } from '../types'
import { clearRunStyles } from '../text/runs'
import { createPage } from '../utils/factory'
import { newElementOf } from './design-element-fields'
import { pageSemantics, setPageSemantics } from './design-page-fields'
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
          role: { type: 'string' },
          post: { type: 'object', description: 'website post metadata, as in setPage' },
          notes: { type: 'string', description: 'speaker notes of a slide' },
          elements: {
            type: 'array',
            description:
              '{type, x, y, width, height, …fields}; groups take children in group coordinates',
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

/** an id a model may give its element: a short name of letters, digits, - and _ */
const OWN_ID = /^[A-Za-z][\w-]{0,63}$/

/** Build a generated description with the op schemas and check it with the template validator. */
export function buildDesign(current: ArtboardDocument, input: unknown): BuiltDesign {
  if (!plainObject(input) || !Array.isArray(input.pages) || !input.pages.length)
    return { ok: false, errors: ['document.pages must be a non-empty array'] }
  if (input.pages.length > MAX_PAGES)
    return { ok: false, errors: [`a design has at most ${MAX_PAGES} pages`] }
  const errors: string[] = []
  const kind = resolveKind(current)
  const deck = current.kind === 'deck'
  const size = (value: unknown, fallback: number) =>
    !deck && typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback
  let count = 0
  const ids = new Set<string>()
  const prepareElement = ({ id, src: _src, ...fields }: Record<string, unknown>) => {
    count++
    // Images start as placeholders. Usable, unique ids stay for the model's later edits.
    if (typeof id === 'string' && OWN_ID.test(id) && !ids.has(id)) {
      ids.add(id)
      return { ...fields, id }
    }
    return fields
  }
  const pages: Page[] = input.pages.map((raw, index) => {
    const spec = plainObject(raw) ? raw : {}
    const page = createPage(typeof spec.background === 'string' ? spec.background : '#ffffff')
    if (typeof spec.name === 'string' && spec.name.trim()) page.name = spec.name.trim()
    if (deck && typeof spec.notes === 'string' && spec.notes) page.notes = spec.notes
    const semantics = pageSemantics.safeParse(spec)
    if (semantics.success) {
      try {
        setPageSemantics(page, kind, semantics.data)
      } catch (error) {
        if (!(error instanceof OpError)) throw error
        errors.push(`page ${index}: ${error.message}`)
      }
    } else {
      const issue = semantics.error.issues[0]!
      errors.push(`page ${index} ${issue.path.join('.')}: ${issue.message}`)
    }
    const elements = Array.isArray(spec.elements) ? spec.elements : []
    page.elements = elements.flatMap((value, k): CanvasElement[] => {
      const where = `page ${index} element ${k}`
      const el = newElementOf(value, prepareElement)
      if (typeof el === 'string') {
        errors.push(`${where}: ${el}`)
        return []
      }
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
