// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { autoAnimate, modeForKind } from '../animation/auto'
import { renameInputCopies } from '../calc/model'
import { resolveKind } from '../export/html/kind'
import { WARP_GALLERY } from '../text/warp'
import { WORDART, applyWordArt, setWarp, wordArtLook } from '../text/wordArt'
import { SMARTART_LAYOUTS, smartArt, type SmartArtLayout } from '../smartart/smartart'
import { editDiagram, nodeTextIds } from '../smartart/element'
import { isDiagram } from '../smartart/find'
import { graphLook } from '../smartart/graph'
import { safeImageSrc } from '../export/safe-image-src'
import {
  checkDiagramOp,
  createDiagram,
  diagramFromText,
  DiagramOpError,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  notUnderstood,
  NODE_KINDS,
  OUTLINE_SYNTAX,
  type DiagramOp,
} from '@gladoffice/diagram-core'
import type { ArtboardDocument, GroupElement } from '../types'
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
  fontName,
  type OpRecord,
} from './op-common'
import { restyle } from './generate'
import { fitScriptFonts } from './script-fonts'
import { fontFamilies } from './validate'
import { placed } from './table-ops'

/**
 * One-click editor actions of the design catalog (docs/spec/agent-editors.md, Editor
 * actions): Duplicate, Auto-animate, WordArt, SmartArt and Recolor, each through the editor's
 * own pure edit.
 */

const WARPS = WARP_GALLERY.flatMap((g) => g.presets) as [string, ...string[]]
const layout = z.enum(SMARTART_LAYOUTS.map((l) => l.id) as [SmartArtLayout, ...SmartArtLayout[]])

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
      layout: z
        .enum([...layout.options, 'vertical-list'])
        .describe('vertical-list: the former name of vertical-bullet-list'),
      labels: z
        .array(z.string())
        .optional()
        .describe(
          'the nodes’ text in outline order (default: the layout’s sample, "Text" in each)',
        ),
      levels: z
        .array(z.number().int().min(0).max(MAX_DIAGRAM_LEVEL))
        .max(MAX_DIAGRAM_NODES)
        .optional()
        .describe(
          'each label’s outline level, 0 top-level (default 0 each); a level is at most one deeper than the one before',
        ),
      outline: z
        .string()
        .optional()
        .describe(`instead of labels, for mind-map and flowchart-*: ${OUTLINE_SYNTAX}`),
      ...boxFields,
      index: stackIndex,
    })
    .describe(
      'Insert › SmartArt or Diagram: a diagram (an outline of nodes laid out by the layout) as a group of shapes and text boxes (default: centred, 60 % of the page wide). Returns the group id, the node ids and their text box ids',
    ),
  editSmartArt: z
    .object({
      op: z.literal('editSmartArt'),
      id: elementId.describe('the SmartArt group'),
      action: z.enum([
        'add',
        'remove',
        'promote',
        'demote',
        'moveUp',
        'moveDown',
        'move',
        'collapse',
        'expand',
        'setLayout',
        'setText',
        'setPicture',
        'setKind',
        'setLabel',
        'link',
        'unlink',
        'setOutline',
      ]),
      node: z
        .string()
        .optional()
        .describe(
          'a node id (design read › diagram); add: the node to add after (default: after the last); every other action but setLayout and setOutline needs it',
        ),
      text: z
        .string()
        .optional()
        .describe(
          'add, setText: the text; setLabel, link: the link’s label; setOutline: the outline',
        ),
      kind: z.enum(NODE_KINDS).optional().describe('setKind: what a flowchart node is'),
      to: z
        .string()
        .optional()
        .describe('link, unlink: the node the link goes to; move: the new parent'),
      child: z.boolean().optional().describe('add: as the node’s last child'),
      layout: layout.optional().describe('setLayout'),
      picture: z
        .string()
        .regex(/^data:image\//i)
        .nullable()
        .optional()
        .describe('setPicture: the node’s picture as a data:image URL; null removes it'),
    })
    .describe(
      'One SmartArt node op: add, remove (with its subtree), promote, demote, moveUp, moveDown, move (with its subtree, last under `to`), collapse, expand (what is below a node of a mind map or flowchart), setLayout, setText, setPicture, setKind, setLabel (the link into the node), link, unlink, setOutline; the diagram is laid out again in its box. Returns the node ids after the op',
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
      font: fontName.optional().describe('then every text box in this font family'),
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

/** what the diagram refuses is the op's own error */
function refusing<T>(edit: () => T): T {
  try {
    return edit()
  } catch (e) {
    if (e instanceof DiagramOpError) throw new OpError(e.message)
    throw e
  }
}

function smartArtOp(op: Extract<ActionOp, { op: 'editSmartArt' }>): DiagramOp {
  const { action, node } = op
  if (action === 'add') return { op: 'add', after: node, text: op.text ?? '', child: op.child }
  if (action === 'setLayout') {
    if (!op.layout) throw new OpError('setLayout needs layout')
    return { op: 'setLayout', layout: op.layout }
  }
  if (action === 'setOutline') return checkDiagramOp({ op: action, text: op.text })
  if (node === undefined) throw new OpError(`${action} needs node`)
  if (action === 'setPicture') {
    if (op.picture === undefined) throw new OpError('setPicture needs picture (null removes it)')
    if (op.picture !== null && !safeImageSrc(op.picture))
      throw new OpError('picture is not a picture the document can hold')
    return { op: 'setPicture', id: node, picture: op.picture }
  }
  if (action === 'setText' && op.text === undefined) throw new OpError('setText needs text')
  return checkDiagramOp({ op: action, id: node, kind: op.kind, to: op.to, text: op.text })
}

/** what a Mermaid outline says that the diagram does not have */
const leftOut = (outline = '') => {
  const left = notUnderstood(outline)
  return left.length ? { leftOut: left } : {}
}

/** a diagram group's nodes, each with its text box; `nodes` only when one is drawn without */
const diagramIds = (group: GroupElement) => {
  const nodes = group.diagram?.nodes.map((n) => n.id) ?? []
  const texts = isDiagram(group) ? nodeTextIds(group) : {}
  return { ...(nodes.every((n) => n in texts) ? {} : { nodes }), texts }
}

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
      const kind = op.layout === 'vertical-list' ? 'vertical-bullet-list' : op.layout
      // refused here, not by the schema, which API version 2 shipped without bounds
      if ((op.labels?.length ?? 0) > MAX_DIAGRAM_NODES)
        throw new OpError(
          `a diagram has at most ${MAX_DIAGRAM_NODES} nodes; give at most ${MAX_DIAGRAM_NODES} labels`,
        )
      const { outline } = op
      const diagram = op.labels?.length
        ? createDiagram(kind, op.labels, op.levels)
        : outline !== undefined
          ? refusing(() => diagramFromText(kind, outline))
          : undefined
      const group = smartArt(kind, box.width, box.height, 'Text', diagram, graphLook(doc, at))
      Object.assign(group, { x: box.x, y: box.y })
      fitScriptFonts([{ elements: [group] }])
      const list = doc.pages[at]!.elements
      list.splice(op.index ?? list.length, 0, group)
      return {
        op: op.op,
        page: doc.pages[at]!.id,
        created: group.id,
        ...diagramIds(group),
        ...leftOut(outline),
      }
    }
    case 'editSmartArt': {
      const { el, page } = element(doc, op.id)
      if (!isDiagram(el)) throw new OpError(`element "${op.id}" is not a SmartArt diagram`)
      const look = graphLook(doc, doc.pages.indexOf(page))
      const r = refusing(() => editDiagram(el, smartArtOp(op), look))
      fitScriptFonts([{ elements: [el] }])
      return {
        op: op.op,
        id: el.id,
        ...(r.nodeId ? { node: r.nodeId } : {}),
        ...diagramIds(el),
        ...leftOut(op.action === 'setOutline' ? op.text : undefined),
      }
    }
    case 'recolorDesign': {
      if (op.font && !fontFamilies().includes(op.font))
        throw new OpError(`"${op.font}" is not a self-hosted font family`)
      const { colors, fonts } = restyle(doc, op)
      return { op: op.op, changed: colors, fonts }
    }
  }
}
