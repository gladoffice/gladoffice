// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { autoAnimate, modeForKind } from '../animation/auto'
import { renameInputCopies } from '../calc/model'
import { resolveKind } from '../export/html/kind'
import { WARP_GALLERY } from '../text/warp'
import { WORDART, applyWordArt, setWarp, wordArtLook } from '../text/wordArt'
import { SMARTART_LAYOUTS, smartArt, type SmartArtLayout } from '../smartart/smartart'
import { setPlainText } from '../text/runs'
import type { ArtboardDocument, CanvasElement, TextElement } from '../types'
import { cloneElement } from '../utils/factory'
import { pageHeight } from '../utils/pages'
import { themeOf } from '../utils/theme'
import {
  boxFields,
  DUPLICATE_STEP,
  element,
  elementId,
  pageIndex,
  pageRef,
  relayIn,
  stackIndex,
  styleValue,
  type OpRecord,
} from './op-common'
import { restyle } from './generate'
import { fontFamilies } from './validate'
import { placed } from './table-ops'

/**
 * One-click editor actions of the design catalog (docs/spec/agent-editors.md, Editor
 * actions): Duplicate, Auto-animate, WordArt, SmartArt and Recolor, each through the editor's
 * own pure edit.
 */

const WARPS = WARP_GALLERY.flatMap((g) => g.presets) as [string, ...string[]]

export const ACTION_OP_SCHEMAS = {
  duplicateElement: z
    .object({
      op: z.literal('duplicateElement'),
      id: elementId,
      dx: z
        .number()
        .optional()
        .describe('px, any: the copy sits right of the original, default 16'),
      dy: z.number().optional().describe('px, any: the copy sits below the original, default 16'),
    })
    .describe(
      'Duplicate an element (⌘D): a full copy with fresh ids, its animations, runs, effects and links, just above it in the same group. Returns the new id and copies {original id: copy id}',
    ),
  autoAnimate: z
    .object({
      op: z.literal('autoAnimate'),
      page: pageRef.optional().describe('one page (default: every page)'),
    })
    .describe(
      "Auto-animate (Animate panel): give a page's elements entrance animations suited to the document (a deck, video, website, app); replaces the page's animations; a video scene may grow to hold them",
    ),
  setWordArt: z
    .object({
      op: z.literal('setWordArt'),
      id: elementId,
      style: z
        .number()
        .int()
        .min(0)
        .max(WORDART.length - 1)
        .optional()
        .describe(
          `WordArt styles gallery, 0-${WORDART.length - 1} in PowerPoint's order (fill, outline and shadow in the theme colours)`,
        ),
      warp: z
        .enum(WARPS)
        .nullable()
        .optional()
        .describe('WordArt › Transform: the text follows a path or a warp; null: straight'),
    })
    .describe('WordArt on a text box: a style from the gallery and/or a text warp'),
  addSmartArt: z
    .object({
      op: z.literal('addSmartArt'),
      page: pageRef,
      layout: z.enum(SMARTART_LAYOUTS.map((l) => l.id) as [SmartArtLayout, ...SmartArtLayout[]]),
      labels: z
        .array(z.string().min(1))
        .optional()
        .describe('the nodes’ text in order (default "Text" in each)'),
      ...boxFields,
      index: stackIndex,
    })
    .describe(
      'Insert › SmartArt: a layout as a group of editable shapes and text boxes (default: centred, 60 % of the page wide). Returns the group id and its text ids',
    ),
  recolorDesign: z
    .object({
      op: z.literal('recolorDesign'),
      palette: z
        .array(z.string().regex(/^#[0-9a-f]{6}$/i))
        .min(2)
        .max(8)
        .describe('"#rrggbb"'),
      mode: z
        .enum(['whole', 'accents'])
        .optional()
        .describe('whole (default): backgrounds and text too; accents: accent colours only'),
      font: styleValue.optional().describe('then every text box in this font family'),
    })
    .describe(
      'Recolor panel: map the whole design onto a palette, text kept readable; returns changed (colours moved) and fonts (text boxes refonted)',
    ),
} as const

type ActionOp = {
  [K in keyof typeof ACTION_OP_SCHEMAS]: z.infer<(typeof ACTION_OP_SCHEMAS)[K]>
}[keyof typeof ACTION_OP_SCHEMAS]

export const ACTION_NOTES = [
  `setWordArt warps: ${WARP_GALLERY.map((g) => `${g.group.toLowerCase()} ${g.presets.join(', ')}`).join('; ')}.`,
]

const idsOf = (el: { id: string; type: string; children?: unknown }): string[] =>
  el.type === 'group' ? [el.id, ...(el.children as (typeof el)[]).flatMap(idsOf)] : [el.id]

export function applyActionOp(doc: ArtboardDocument, op: ActionOp): OpRecord {
  switch (op.op) {
    case 'duplicateElement': {
      const { el, list, page } = element(doc, op.id)
      const [copy] = renameInputCopies(doc, [cloneElement(el, 0)])
      copy!.x += op.dx ?? DUPLICATE_STEP
      copy!.y += op.dy ?? DUPLICATE_STEP
      list.splice(list.indexOf(el) + 1, 0, copy!)
      // a layout frame places the copy, in the CLI as in the app (glued ends: settle.ts)
      relayIn(doc, page)
      const from = idsOf(el)
      const to = idsOf(copy!)
      return {
        op: op.op,
        id: copy!.id,
        created: copy!.id,
        copies: Object.fromEntries(from.map((id, i) => [id, to[i]!])),
      }
    }
    case 'autoAnimate': {
      const only = op.page === undefined ? undefined : pageIndex(doc, op.page)
      const mode = modeForKind(resolveKind(doc))
      doc.pages = doc.pages.map((p, i) =>
        only === undefined || i === only
          ? autoAnimate(
              p,
              mode,
              { width: doc.width, height: pageHeight(doc, p) },
              i,
              doc.pages[i - 1],
            )
          : p,
      )
      return { op: op.op, changed: only === undefined ? doc.pages.length : 1 }
    }
    case 'setWordArt': {
      const { el } = element(doc, op.id)
      if (el.type !== 'text') throw new OpError(`element "${op.id}" is a ${el.type}, not text`)
      if (op.style === undefined && op.warp === undefined) throw new OpError('give style or warp')
      if (op.style !== undefined) applyWordArt(el, wordArtLook(op.style, themeOf(doc), el.fontSize))
      if (op.warp !== undefined) setWarp(el, op.warp)
      return { op: op.op, id: el.id }
    }
    case 'addSmartArt': {
      const at = pageIndex(doc, op.page)
      const box = placed(doc, at, op, {
        width: Math.round(doc.width * 0.6),
        height: Math.round(doc.height * 0.55),
      })
      const group = smartArt(op.layout, box.width, box.height, 'Text')
      Object.assign(group, { x: box.x, y: box.y })
      const texts: TextElement[] = []
      const walk = (els: CanvasElement[]): void => {
        for (const e of els)
          if (e.type === 'group') walk(e.children)
          else if (e.type === 'text') texts.push(e)
      }
      walk(group.children)
      if ((op.labels?.length ?? 0) > texts.length)
        throw new OpError(
          `${op.layout} has ${texts.length} nodes; give at most ${texts.length} labels`,
        )
      op.labels?.forEach((label, i) => setPlainText(texts[i]!, label))
      const list = doc.pages[at]!.elements
      list.splice(op.index ?? list.length, 0, group)
      return { op: op.op, page: doc.pages[at]!.id, created: group.id, ids: texts.map((t) => t.id) }
    }
    case 'recolorDesign': {
      if (op.font && !fontFamilies().includes(op.font))
        throw new OpError(`"${op.font}" is not a self-hosted font family`)
      const { colors, fonts } = restyle(doc, op)
      return { op: op.op, changed: colors, fonts }
    }
  }
}
