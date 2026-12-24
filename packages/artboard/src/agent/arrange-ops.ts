// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { SHOW_STEPS, type ArtboardDocument, type Shadow, type TransitionEffect } from '../types'
import { GLAD_TRANSITIONS } from '../export/glad-transitions'
import { resolveKind } from '../export/html/kind'
import { LIMITS } from '../export/glad-limits'
import {
  alignElements,
  distributeElements,
  groupElements,
  reorderElements,
  ungroupElements,
} from '../utils/arrange'
import { uid } from '../utils/id'
import { arrangeHoneycomb } from '../utils/honeycomb'
import { cleanGrain, GRAIN_KINDS } from '../textures/grain'
import {
  cleanForm,
  cleanSite,
  keepSite,
  siteAddress,
  SITE_DESCRIPTION_MAX,
  SITE_TITLE_MAX,
} from '../site/settings'
import { fixPositions } from '../utils/ungroup'
import { normalizeLinkUrl } from '../utils/links'
import { setShapeTexture } from '../utils/fills'
import { designScaleOf } from '../utils/pages'
import { presetShadow, SHADOW_PRESETS } from '../utils/shadow'
import { formatColor, parseColor } from '../utils/color'
import {
  color,
  element,
  elementId,
  elementIds,
  locate,
  onePage,
  pageIndex,
  pageRef,
  picture,
  pictureOf,
  texture,
  textureOf,
  topLevelPage,
  type OpRecord,
} from './op-common'

/**
 * Arrange and format ops of the design catalog (design-ops.ts): z-order, group, align
 * and distribute, effects, picture fill and links. Each runs the editor's own edit
 * (utils/arrange.ts for the Arrange commands; the fields the format controls write).
 */

const shadow = z
  .object({
    preset: z
      .enum(Object.keys(SHADOW_PRESETS) as [string, ...string[]])
      .optional()
      .describe("the Shadow gallery's preset, sized to the page (other fields override it)"),
    x: z.number().optional().describe('px, any'),
    y: z.number().optional().describe('px, any'),
    blur: z.number().min(0).optional().describe('px'),
    color: color.optional(),
    inner: z.boolean().optional(),
  })
  .strict()
  .describe('px offsets and blur; default a soft shadow down-right')

export const ARRANGE_OP_SCHEMAS = {
  reorderElement: z
    .object({
      op: z.literal('reorderElement'),
      ids: elementIds,
      dir: z.enum(['front', 'back', 'forward', 'backward']),
    })
    .describe(
      "Bring to front, send to back, or one step forward/backward among the element's siblings (any depth; in an auto layout the flow order stays and an in-flow element moves past its absolute siblings)",
    ),
  groupElements: z
    .object({
      op: z.literal('groupElements'),
      ids: z.array(elementId).min(2),
      id: z
        .string()
        .optional()
        .describe("the new group's own id (unique), so later ops of the batch can target it"),
    })
    .describe('Group two or more top-level elements of one page. Returns the group id'),
  fixPositions: z
    .object({ op: z.literal('fixPositions'), id: elementId })
    .describe("Remove a group's auto layout, keeping every child where it is drawn"),
  ungroupElement: z
    .object({ op: z.literal('ungroupElement'), id: elementId })
    .describe('Ungroup a group (any depth): its children take its place. Returns their ids'),
  alignElements: z
    .object({
      op: z.literal('alignElements'),
      ids: elementIds,
      mode: z.enum(['left', 'centerH', 'right', 'top', 'centerV', 'bottom']),
      to: z
        .enum(['selection', 'page'])
        .optional()
        .describe('default: one element to the page, several to the box around them'),
    })
    .describe('Align top-level elements of one page'),
  distributeElements: z
    .object({
      op: z.literal('distributeElements'),
      ids: z.array(elementId).min(3),
      axis: z.enum(['horizontal', 'vertical']),
    })
    .describe('Space three or more top-level elements evenly between the outermost two'),
  arrange: z
    .object({
      op: z.literal('arrange'),
      ids: z.array(elementId).min(1).describe('in reading order'),
      layout: z
        .enum(['row', 'column', 'grid', 'honeycomb'])
        .describe('honeycomb: hexagon cells in interlocking rows, grouped; returns the group'),
      box: z
        .object({
          x: z.number().describe('px, any'),
          y: z.number().describe('px, any'),
          width: z.number().positive().max(20000).describe('px'),
          height: z.number().positive().max(20000).describe('px'),
        })
        .strict()
        .optional()
        .describe('page px; default the box around the elements'),
      gap: z.number().min(0).optional().describe('px between cells (default 24; honeycomb 8)'),
      columns: z
        .number()
        .int()
        .min(1)
        .max(24)
        .optional()
        .describe('grid, honeycomb: cells per row'),
      fit: z
        .boolean()
        .optional()
        .describe('default true: each takes its cell size (a group keeps its own)'),
    })
    .describe(
      'Lay top-level elements of one page out in equal cells of a box: a row, a column or a grid',
    ),
  setEffects: z
    .object({
      op: z.literal('setEffects'),
      id: elementId,
      shadow: shadow.nullable().optional(),
      glow: z
        .object({
          color,
          size: z.number().positive().max(LIMITS.effect).describe('px'),
          opacity: z.number().min(0).max(1).optional().describe("0–1: the colour's alpha"),
        })
        .strict()
        .nullable()
        .optional()
        .describe('a halo size px wide (text, shapes, pictures, lines)'),
      softEdge: z
        .number()
        .positive()
        .max(LIMITS.effect)
        .nullable()
        .optional()
        .describe('px the edges fade over (shapes and pictures)'),
      reflection: z
        .object({
          size: z.number().min(0).max(1).describe('0–1 of the height'),
          distance: z.number().min(0).max(LIMITS.gap).describe('px'),
          transparency: z.number().min(0).max(1).describe('0-1 fraction'),
        })
        .strict()
        .nullable()
        .optional()
        .describe('a mirrored copy below (shapes and pictures)'),
    })
    .describe(
      'Shadow and glow (text, shapes, pictures), soft edges and reflection; null removes one',
    ),
  setGrain: z
    .object({
      op: z.literal('setGrain'),
      id: elementId.optional(),
      page: pageRef.optional(),
      grain: z
        .object({
          kind: z.enum(GRAIN_KINDS),
          amount: z.number().min(0).max(1).describe('fraction 0–1: the strength'),
          size: z
            .number()
            .positive()
            .optional()
            .describe('px: film 0.5–8, halftone dot pitch 2–48'),
        })
        .strict()
        .nullable(),
    })
    .describe('Film grain or halftone dots over a picture (id) or a page; null removes it'),
  setSiteSettings: z
    .object({
      op: z.literal('setSiteSettings'),
      title: z.string().max(SITE_TITLE_MAX).nullable().optional(),
      description: z.string().max(SITE_DESCRIPTION_MAX).nullable().optional(),
      shareImage: picture.nullable().optional().describe('default: the first page'),
      favicon: picture.nullable().optional(),
      lang: z.string().nullable().optional().describe('BCP 47, e.g. en, pt-BR'),
      url: z
        .string()
        .nullable()
        .optional()
        .describe('where it is published, e.g. https://example.com: absolute head links'),
      form: z
        .object({ action: z.string(), method: z.enum(['post', 'get']).optional() })
        .strict()
        .nullable()
        .optional()
        .describe('where its forms send: an https or mailto: address; absent: nothing is sent'),
      standardPages: z
        .object({ article: z.boolean().optional(), lists: z.boolean().optional() })
        .strict()
        .nullable()
        .optional()
        .describe('Article & text pages, List pages (blog, category, tag); both off by default'),
    })
    .describe(
      "A website's title, description, share picture, favicon, language and standard pages (its export writes them); null clears one",
    ),
  setImageFill: z
    .object({
      op: z.literal('setImageFill'),
      id: elementId,
      picture: picture.nullable().optional(),
      texture: texture.optional(),
    })
    .describe(
      "Fill a shape with a picture (an embedded data URL, or an image element's picture) or a procedural texture over its fill; picture null removes either",
    ),
  setLink: z
    .object({
      op: z.literal('setLink'),
      id: elementId,
      link: z
        .union([
          // the first two choices as they were, the later ones added (an additive contract change)
          z.object({ url: z.string().min(1) }).strict(),
          z.object({ page: pageRef }).strict(),
          z
            .object({
              page: pageRef,
              element: elementId.optional().describe('an element of that page to scroll to'),
              transition: z
                .object({
                  effect: z.enum([...GLAD_TRANSITIONS] as [
                    TransitionEffect,
                    ...TransitionEffect[],
                  ]),
                  duration: z.number().min(100).max(3000).optional().describe('ms'),
                  params: z
                    .record(z.string(), z.union([z.number(), z.string(), z.boolean()]))
                    .optional()
                    .describe("as a page transition's (guide animation)"),
                })
                .strict()
                .optional()
                .describe('the arrival an app screen plays when reached through this link'),
            })
            .strict(),
          z.object({ show: z.enum(SHOW_STEPS) }).strict(),
        ])
        .nullable()
        .describe(
          "{url} a web, mail or phone address; {page} another page; {show} a deck's slide step; null removes it",
        ),
    })
    .describe('Link an element to a web address, another page or a section of it, or a slide step'),
} as const

/** the box around elements (their unrotated boxes) */
function boundsOf(els: { x: number; y: number; width: number; height: number }[]) {
  const x = Math.min(...els.map((e) => e.x))
  const y = Math.min(...els.map((e) => e.y))
  return {
    x,
    y,
    width: Math.max(...els.map((e) => e.x + e.width)) - x,
    height: Math.max(...els.map((e) => e.y + e.height)) - y,
  }
}

type ArrangeOp = {
  [K in keyof typeof ARRANGE_OP_SCHEMAS]: z.infer<(typeof ARRANGE_OP_SCHEMAS)[K]>
}[keyof typeof ARRANGE_OP_SCHEMAS]

export function applyArrangeOp(doc: ArtboardDocument, op: ArrangeOp): OpRecord {
  switch (op.op) {
    case 'reorderElement': {
      // at any depth: each among its siblings (an auto layout keeps its flow order)
      const page = onePage(doc, op.ids)
      reorderElements(page, op.ids, op.dir)
      return { op: op.op, page: page.id }
    }
    case 'groupElements': {
      const page = topLevelPage(doc, op.ids)
      if (op.id !== undefined && locate(doc, op.id))
        throw new OpError(`element id "${op.id}" is already used`)
      const id = op.id ?? uid()
      if (!groupElements(page, op.ids, id)) throw new OpError('give two or more distinct elements')
      return { op: op.op, created: id }
    }
    case 'fixPositions': {
      const { el, page } = element(doc, op.id)
      if (el.type !== 'group' || !el.autoLayout)
        throw new OpError(`element "${op.id}" is not a group with auto layout`)
      if (!fixPositions(doc, page, op.id))
        throw new OpError(
          `group "${op.id}" is a menu or an accordion at a breakpoint: it keeps its auto layout`,
        )
      return { op: op.op, page: page.id }
    }
    case 'ungroupElement': {
      const { el, page } = element(doc, op.id)
      if (el.type !== 'group') throw new OpError(`element "${op.id}" is not a group`)
      return { op: op.op, ids: ungroupElements(doc, page, [op.id]) }
    }
    case 'alignElements': {
      const page = topLevelPage(doc, op.ids)
      alignElements(doc, page, op.ids, op.mode, op.to)
      return { op: op.op, page: page.id }
    }
    case 'distributeElements': {
      const page = topLevelPage(doc, op.ids)
      if (new Set(op.ids).size < 3) throw new OpError('give three or more distinct elements')
      distributeElements(page, op.ids, op.axis === 'horizontal' ? 'h' : 'v')
      return { op: op.op, page: page.id }
    }
    case 'arrange': {
      const page = topLevelPage(doc, op.ids)
      if (new Set(op.ids).size !== op.ids.length) throw new OpError('ids must be distinct')
      const els = op.ids.map((id) => element(doc, id, true).el)
      if (op.layout === 'honeycomb') {
        const hive = arrangeHoneycomb(
          page,
          op.ids,
          { columns: op.columns, gap: op.gap, box: op.box },
          uid(),
        )
        if (!hive)
          throw new OpError(
            'a honeycomb takes two or more top-level elements, no element already nested as deep as groups go, and a box with room for cells of at least 1 px after the gaps',
          )
        return { op: op.op, page: page.id, created: hive.id }
      }
      const box = op.box ?? boundsOf(els)
      const n = els.length
      const columns =
        op.layout === 'row'
          ? n
          : op.layout === 'column'
            ? 1
            : Math.min(n, op.columns ?? Math.ceil(Math.sqrt(n)))
      const rows = Math.ceil(n / columns)
      const gap = op.gap ?? 24
      const cellW = (box.width - gap * (columns - 1)) / columns
      const cellH = (box.height - gap * (rows - 1)) / rows
      if (cellW <= 0 || cellH <= 0) throw new OpError('the box is too small for the gaps')
      els.forEach((el, i) => {
        el.x = box.x + (i % columns) * (cellW + gap)
        el.y = box.y + Math.floor(i / columns) * (cellH + gap)
        // a group's children are not scaled: it keeps its size
        if (op.fit === false || el.type === 'group') return
        el.width = cellW
        el.height = cellH
        if (el.type === 'text') el.autoHeight = false
      })
      return { op: op.op, page: page.id }
    }
    case 'setEffects': {
      const { el } = element(doc, op.id)
      const fx = el as unknown as { shadow?: Shadow } & Record<string, unknown>
      const effects = el.type === 'shape' || el.type === 'image'
      // a line takes a glow only (a light ray; video gaps, 2026-11-18)
      if (el.type === 'line') {
        const other = [op.shadow, op.softEdge, op.reflection].some((v) => v !== undefined)
        if (op.glow === undefined || other) throw new OpError('a line takes a glow only')
        if (op.glow === null) delete fx.glow
        else fx.glow = op.glow
        return { op: op.op, id: el.id }
      }
      if (!effects && el.type !== 'text') throw new OpError(`a ${el.type} element takes no effects`)
      if (!effects && (op.softEdge !== undefined || op.reflection !== undefined))
        throw new OpError(
          'text takes a shadow and a glow only (soft edges and reflection: shapes and pictures)',
        )
      if (
        op.shadow === undefined &&
        op.glow === undefined &&
        op.softEdge === undefined &&
        op.reflection === undefined
      )
        throw new OpError('give shadow, glow, softEdge or reflection')
      if (op.shadow === null) delete fx.shadow
      else if (op.shadow) {
        const { preset, color: tint, ...own } = op.shadow
        // a plain #rrggbb takes the preset's transparency, as the Shadow colour picker does
        const exact = tint && !/^#[0-9a-f]{6}$/i.test(tint) ? { color: tint } : {}
        fx.shadow = {
          ...presetShadow(preset ?? 'outer-br', designScaleOf(doc), tint),
          ...own,
          ...exact,
        }
        if (!fx.shadow.inner) delete fx.shadow.inner
      }
      if (op.glow) {
        // the opacity is the colour's alpha, as the glow stores it
        const { opacity, ...glow } = op.glow
        const rgba = opacity === undefined ? null : parseColor(glow.color)
        fx.glow = rgba ? { ...glow, color: formatColor({ ...rgba, a: opacity! }) } : glow
      } else if (op.glow === null) delete fx.glow
      for (const key of ['softEdge', 'reflection'] as const) {
        const value = op[key]
        if (value === null) delete fx[key]
        else if (value !== undefined) fx[key] = value
      }
      return { op: op.op, id: el.id }
    }
    case 'setGrain': {
      if ((op.id === undefined) === (op.page === undefined))
        throw new OpError('give id (a picture) or page')
      const target =
        op.page !== undefined ? doc.pages[pageIndex(doc, op.page)]! : element(doc, op.id!).el
      if ('type' in target && target.type !== 'image')
        throw new OpError(`a ${target.type} element takes no grain (pictures and pages only)`)
      const grain = cleanGrain(op.grain)
      if (grain) target.grain = grain
      else delete target.grain
      return { op: op.op, ...(op.page !== undefined ? { page: target.id } : { id: target.id }) }
    }
    case 'setSiteSettings': {
      const { op: _op, ...given } = op
      const next: Record<string, unknown> = { ...doc.site }
      for (const [key, value] of Object.entries(given)) {
        if (value === undefined) continue
        if (value === null) delete next[key]
        else if (key === 'url') {
          next.url = siteAddress(value as string)
          if (!next.url) throw new OpError('a site address is an https or http address')
        } else if (key === 'form') {
          next.form = cleanForm(value)
          if (!next.form) throw new OpError('a form sends to an https, http or mailto: address')
        } else if (key === 'standardPages') {
          const on = cleanSite({ standardPages: value })?.standardPages
          if (on) next.standardPages = on
          else delete next.standardPages
        } else next[key] = typeof value === 'object' ? pictureOf(doc, value as never).src : value
      }
      if (typeof next.lang === 'string' && cleanSite({ lang: next.lang })?.lang !== next.lang)
        throw new OpError(`"${next.lang}" is not a language tag (en, pt-BR)`)
      doc.site = next
      keepSite(doc)
      return { op: op.op }
    }
    case 'setImageFill': {
      const { el } = element(doc, op.id)
      if (el.type !== 'shape') throw new OpError(`a ${el.type} element takes no picture fill`)
      if ((op.picture === undefined) === (op.texture === undefined))
        throw new OpError('give exactly one of picture or texture')
      if (op.texture) setShapeTexture(el, textureOf(doc, op.texture, el.fill))
      else if (op.picture) {
        el.fillImage = pictureOf(doc, op.picture)
        delete el.fillSketch
      } else delete el.fillImage
      return { op: op.op, id: el.id }
    }
    case 'setLink': {
      const { el } = element(doc, op.id)
      if (!op.link) delete el.link
      else if ('url' in op.link) {
        const url = normalizeLinkUrl(op.link.url)
        if (!url) throw new OpError(`"${op.link.url}" is not a web, mail or phone address`)
        el.link = { url }
      } else if ('show' in op.link) {
        if (resolveKind(doc) !== 'deck') throw new OpError('a slide step link is for a deck')
        el.link = { show: op.link.show }
      } else {
        const anchor = 'element' in op.link ? op.link.element : undefined
        const transition = 'transition' in op.link ? op.link.transition : undefined
        const page = doc.pages[pageIndex(doc, op.link.page)]!
        if (anchor !== undefined && locate(doc, anchor)?.page !== page)
          throw new OpError(`no element "${anchor}" on page ${op.link.page}`)
        el.link = {
          page: page.id,
          ...(anchor !== undefined ? { element: anchor } : {}),
          ...(transition ? { transition } : {}),
        }
      }
      return { op: op.op, id: el.id }
    }
  }
}
