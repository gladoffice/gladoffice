// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: native IPC edit shims reused with browser-local dispatch.
import { Buffer } from 'buffer'
import {
  Session,
  sessions,
  markMetaDirty,
  OpLogEntry,
  journalOps,
  takeSnapshot,
  scheduleHistoryNotify,
  scheduleDeckBroadcast,
  pushHistory,
  beginHistoryBatch,
  endHistoryBatch,
  registerAiSnapshot,
  restoreAiSnapshot,
  restoreSnapshot,
  settleStaleHistoryBatch,
  getFontMetrics,
  buildAllRenderSlides,
  makeMediaResolver,
  rebuildSlide,
  rebuildSlideWithReparse,
} from './session-state'
import { tm } from '../shared/dialog-strings'
interface BrowserInvokeEvent {
  sender: { id: number }
}
type InvokeHandler = (event: BrowserInvokeEvent, ...args: any[]) => any
const operations = new Map<string, InvokeHandler>()
const ipcMain = { handle: (name: string, handler: InvokeHandler) => operations.set(name, handler) }
const commentAuthorName = () => 'Author'
const dialogParent = () => undefined
const dialog = {
  showMessageBox: async (...args: unknown[]) => {
    const options = args.at(-1) as { message: string; detail?: string }
    return { response: window.confirm(options.message + '\n' + (options.detail ?? '')) ? 0 : 1 }
  },
}
const safeExternalUrl = (
  value: string,
  options: { allowedProtocols?: readonly string[] } = {},
): string | null => {
  try {
    const u = new URL(value)
    return (options.allowedProtocols ?? ['https:', 'http:', 'mailto:']).includes(u.protocol)
      ? u.href
      : null
  } catch {
    return null
  }
}
import {
  resolveGroupChildId,
  runTxn,
  type Op,
  type OpRecord,
  type TxnRequest,
  type TxnResult,
  mapScriptOps,
} from '@gladoffice/pptx-ops'

import { matchesElementRef } from '@gladoffice/pptx-engine/identity'

import {
  findGroupChild,
  patchBodyPrAutofit,
  getElementLink,
  getSlideLinks,
  getRunLinks,
  readHeaderFooter,
  listSlideLayouts,
  editChartElement,
  getChartElementData,
  materializeSlide,
  listMasterParts,
  parseMasterPart,
  EMU_PER_PT,
  slideDurableId,
  getSlideComments,
  getSlideNotes,
  getSlideTransition,
  elementSpid,
  getSlideAnimations,
  parseTheme,
  reparseDeck,
  builtinLayoutInfos,
  ensureBuiltinLayout,
  shouldOfferBuiltinLayouts,
  BUILTIN_LAYOUT_PREFIX,
  getSections,
  normalizeSections,
  type SectionInfo,
  type OpenedPptx,
  type Paragraph,
  type Slide,
  type TextElement,
} from '@gladoffice/pptx-engine'

import {
  buildRenderSlide,
  layoutText,
  makeViewport,
  EMU_PER_PX_96,
  imageDpiFromBytes,
  type RenderSlide,
  type RenderTextLayout,
} from '@gladoffice/pptx-render'

import { DEFAULT_PICTURE_DPI, pictureFrame } from '../shared/picture-frame'

import type {
  AddChartOp,
  AddCommentOp,
  AddElementOp,
  AddImageBytesOp,
  AddInkOp,
  ReplacePictureBytesOp,
  AddBlankSlideOp,
  AddSlideOp,
  DeleteSlidesOp,
  DuplicateSlidesOp,
  MoveSlidesOp,
  SetSlidesHiddenOp,
  AddSlideWithLayoutOp,
  AddSmartArtOp,
  AddTableOp,
  ApplyThemeOp,
  HeaderFooterOp,
  SetLinkOp,
  DeleteCommentOp,
  DeleteElementOp,
  DeleteElementsOp,
  EditFillOp,
  GradientFillSpec,
  EditStrokeOp,
  FlipElementOp,
  EditPictureSrcRectOp,
  GroupElementsOp,
  UngroupElementOp,
  BatchEditTransformOp,
  EditTextOp,
  EditTransformOp,
  EditTransformMultiOp,
  EditConnectorEndpointsOp,
  SetShapeGeometryOp,
  SetElementFontOp,
  SetElementParagraphFormatOp,
  FindReplaceOp,
  TableMergeIpcOp,
  SetSlideLayoutOp,
  SetSlideSizeOp,
  MasterEditTextOp,
  MasterEditTransformOp,
  MasterEditFillOp,
  MasterEditStrokeOp,
  MasterDeleteElementOp,
  MasterEnterResult,
  EditPictureOpacityOp,
  EditTableCellOp,
  EditTableStyleOp,
  EditChartOp,
  SetTableColWidthOp,
  SetTableRowHeightOp,
  SetTableCellAnchorOp,
  TableStructureIpcOp,
  ReorderElementOp,
  SetAdvanceTimesOp,
  SetAnimationsOp,
  SetNotesOp,
  SetSlideHiddenOp,
  SetTransitionOp,
  AddSectionOp,
  RenameSectionOp,
  RemoveSectionOp,
  RemoveSectionSlidesOp,
  MoveSectionOp,
  MoveSlideOp,
  ApplyEditScriptOp,
  ApplyTxnOp,
  ApplyTxnResult,
  AnimationItem,
  ShapeKey,
  SetEffectsPatch,
} from '../shared/ipc'

import { DECK_LINK_PROTOCOLS } from '../shared/run-link'

import { planSlideDuplicates, planSlideMoves } from '../shared/slide-selection'

const gradientStops = (g: GradientFillSpec['gradient']): Array<{ pos: number; color: string }> =>
  g.stops?.length
    ? g.stops
    : [
        { pos: 0, color: g.from },
        { pos: 1, color: g.to },
      ]

const gradientPathKind = (
  g: GradientFillSpec['gradient'],
): 'circle' | 'rect' | 'shape' | undefined => g.path ?? (g.radial ? 'circle' : undefined)

const gradientFillTo = (
  g: GradientFillSpec['gradient'],
): { l: number; t: number; r: number; b: number } | undefined =>
  g.center ? { l: g.center.x, t: g.center.y, r: 1 - g.center.x, b: 1 - g.center.y } : undefined

function findEl(slide: Slide, sourceId: string): TextElement | undefined {
  const el = slide.elements.find((e) => matchesElementRef(e, sourceId))
  if (el && (el.type === 'text' || el.type === 'shape')) return el as TextElement
  return undefined
}

function journaledTxn(
  session: Session,
  source: Exclude<OpLogEntry['source'], 'reset'>,
  req: TxnRequest,
): TxnResult {
  const r = runTxn(session.opened, req)
  if (r.applied) {
    journalOps(session, source, r.records ?? [])
    scheduleDeckBroadcast(session)
  }
  return r
}

export function applySessionTxn(session: Session, req: ApplyTxnOp): ApplyTxnResult | null {
  const ops = Array.isArray(req?.ops) ? (req.ops as Parameters<typeof runTxn>[1]['ops']) : []
  if (ops.length === 0 || ops.length > 50) {
    return {
      applied: false,
      failures: [
        { index: 0, error: 'ops must be a non-empty array (at most 50 per transaction).' },
      ],
    }
  }
  const isolation = req.isolation === 'per_op' ? ('per_op' as const) : ('atomic' as const)
  const compact = (fails?: Array<{ index: number; error: string }>) =>
    fails?.map((f) => ({ index: f.index, error: f.error }))
  if (req.dryRun) {
    const r = runTxn(session.opened, { ops, isolation, dryRun: true })
    return {
      applied: false,
      dryRun: true,
      plan: r.plan ?? [],
      ...(r.failures?.length ? { failures: compact(r.failures) } : {}),
    }
  }
  // Plan before pushing history (a no-op request must not clear the redo stack)
  const plan = runTxn(session.opened, { ops, isolation, dryRun: true })
  const invalid = plan.failures?.length ?? 0
  if (isolation === 'atomic' ? invalid > 0 : invalid >= ops.length) {
    return { applied: false, failures: compact(plan.failures) }
  }
  pushHistory(session)
  const r = journaledTxn(session, 'batch', { ops, isolation })
  if (!r.applied) {
    session.undoStack.pop()
    return { applied: false, failures: compact(r.failures) }
  }
  // Some ops change only package state (setNotes, a theme commit) and leave no
  // element dirty, so without this the session would still look clean and a
  // close could discard the edit. Element-level ops set their own flags; this
  // covers the archive-only ones.
  markMetaDirty(session)
  // Post-pass mirroring the dedicated shims (autofit/reparse are render concerns and live
  // outside the executor): text ops get autofit resize + fontScale write-back, level changes
  // materialize, and XML-patching ops reparse the page so the final render reflects them.
  // Slides are re-found by the executor-stamped durable id: a numeric target.slide drifts
  // when a later structural op (deleteSlide/moveSlide/duplicateSlide) shifts pages.
  const slideIdxOf = (rec: OpRecord): number => {
    if (rec.slideId)
      return session.opened.deck.slides.findIndex((s) => slideDurableId(s) === rec.slideId)
    return -1
  }
  const renderedByIdx = new Map<number, ReturnType<typeof rebuildSlide>>()
  for (const rec of r.records ?? []) {
    const o = rec.op
    const idx = slideIdxOf(rec)
    if (idx < 0) continue
    if (o.op === 'setTableStyle' || o.op === 'setChart') {
      rebuildSlideWithReparse(session, idx)
      renderedByIdx.delete(idx)
      continue
    }
    const id = o.target?.el
    if (!id || o.group) continue
    if (o.op !== 'setText' && o.op !== 'setFont' && o.op !== 'setParagraphFormat') continue
    if (o.op === 'setText' && (rec.after as { levelDirty?: boolean } | undefined)?.levelDirty)
      continue
    if (
      o.op === 'setParagraphFormat' &&
      (o.format as { indentDelta?: number } | undefined)?.indentDelta
    ) {
      materializeSlide(session.opened, idx)
      renderedByIdx.delete(idx)
      continue
    }
    let rendered = renderedByIdx.has(idx) ? renderedByIdx.get(idx)! : rebuildSlide(session, idx)
    rendered = applyAutofitResize(session, idx, id, rendered)
    rendered = syncAutofitScale(session, idx, id, rendered)
    renderedByIdx.set(idx, rendered)
  }
  return {
    applied: true,
    records: (r.records ?? []).map((rec) => ({
      op: rec.op.op,
      ...(rec.op.target
        ? { target: `${rec.op.target.slide}${rec.op.target.el ? `/${rec.op.target.el}` : ''}` }
        : {}),
      ...(rec.created ? { created: rec.created } : {}),
    })),
    ...(r.failures?.length ? { failures: compact(r.failures) } : {}),
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
  }
}

function applyAutofitResize(
  session: Session,
  slideIndex: number,
  sourceId: string,
  rendered: RenderSlide | null,
): RenderSlide | null {
  if (!rendered) return rendered
  const slide = session.opened.deck.slides[slideIndex]
  const el = slide ? findEl(slide, sourceId) : undefined
  if (!el?.text || el.text.autofit !== 'resize') return rendered
  const node = rendered.nodes.find((n) => n.sourceId === el.id)
  if (!node || (node.type !== 'shape' && node.type !== 'text') || !node.text) return rendered
  const text = node.text
  const needH = text.contentHeight + text.insets.t + text.insets.b
  const needW = !text.wrap && !text.vert ? nowrapContentWidth(text) : node.box.w
  if (Math.abs(needH - node.box.h) < 1 && Math.abs(needW - node.box.w) < 1) return rendered
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = session.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.max(Math.round((px / scale) * EMU_PER_PX_96), 1)
  // A nowrap box grows around its alignment: right-aligned text keeps the right edge, centered keeps the center
  const align = text.lines[0]?.align
  const shiftX =
    align === 'right' ? node.box.w - needW : align === 'center' ? (node.box.w - needW) / 2 : 0
  el.transform = {
    ...el.transform,
    offset: {
      ...el.transform.offset,
      x: el.transform.offset.x + Math.round((shiftX / scale) * EMU_PER_PX_96),
      cx: toEmu(needW),
      cy: toEmu(needH),
    },
  }
  el.dirtyTransform = true
  return rebuildSlide(session, slideIndex)
}

function nowrapContentWidth(text: RenderTextLayout): number {
  let left = Infinity
  let right = -Infinity
  for (const line of text.lines)
    for (const run of line.runs) {
      left = Math.min(left, run.x)
      right = Math.max(right, run.x + run.widthPx)
    }
  const content = right > left ? right - left : 0
  return content + text.insets.l + text.insets.r
}

function syncAutofitScale(
  session: Session,
  slideIndex: number,
  sourceId: string,
  rendered: RenderSlide | null,
): RenderSlide | null {
  if (!rendered) return rendered
  const slide = session.opened.deck.slides[slideIndex]
  const el = slide ? findEl(slide, sourceId) : undefined
  if (!el?.text || el.text.autofit !== 'shrink') return rendered
  const node = rendered.nodes.find((n) => n.sourceId === el.id)
  if (!node || (node.type !== 'shape' && node.type !== 'text') || !node.text) return rendered
  // The plain render honors the stored fontScale as-is (PowerPoint-on-open semantics);
  // after a text edit, re-run the layout with the autofit ladder enabled to find the
  // ratio PowerPoint would now use (still capped at the stored value).
  const refit = layoutText({
    body: el.text,
    boxWidthPx: node.box.w,
    boxHeightPx: node.box.h,
    metrics: getFontMetrics(),
    vp: makeViewport(session.opened.deck.size, session.fitWidthPx),
    refitAutofit: true,
  })
  const effective = refit.fontScale
  const effectiveRed = refit.lnSpcReduction ?? 0
  if (
    Math.abs(effective - (el.text.fontScale ?? 1)) < 0.005 &&
    Math.abs(effectiveRed - (el.text.lnSpcReduction ?? 0)) < 0.005
  )
    return rendered
  el.text.fontScale = effective
  if (effectiveRed) el.text.lnSpcReduction = effectiveRed
  else delete el.text.lnSpcReduction
  el.anchor.originalXml = patchBodyPrAutofit(el.anchor.originalXml, effective, effectiveRed)
  slide!.structureDirty = true
  // The render above used the pre-edit stored scale; redo it at the written-back value
  return rebuildSlide(session, slideIndex) ?? rendered
}

const CHART_COLOR_SCHEMES: Record<string, string[]> = {
  default: [],
  blue: ['#2E75B6', '#4472C4', '#5B9BD5', '#70AD47', '#ED7D31'],
  warm: ['#ED7D31', '#FFC000', '#FF0000', '#C55A11', '#833C00'],
  cool: ['#0070C0', '#00B0F0', '#00B0A0', '#7030A0', '#2E75B6'],
  mono: ['#404040', '#666666', '#888888', '#AAAAAA', '#CCCCCC'],
}

const FALLBACK_ACCENTS = ['#4472C4', '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47']

function mixHex(hex: string, target: number, ratio: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return hex
  const v = parseInt(m[1]!, 16)
  const ch = (x: number) => Math.round(x + (target - x) * ratio)
  const r = ch((v >> 16) & 255)
  const g = ch((v >> 8) & 255)
  const b = ch(v & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0').toUpperCase()}`
}

function deckAccents(opened: OpenedPptx): string[] {
  const slide = opened.deck.slides[0]
  if (!slide) return FALLBACK_ACCENTS
  try {
    const chain = opened.archive.resolveSlideChain(slide.path)
    const xml = chain.themePath ? opened.archive.readText(chain.themePath) : null
    const colors = xml ? parseTheme(xml).colors : undefined
    const acc = ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']
      .map((k) => colors?.[k])
      .filter((c): c is string => !!c)
    return acc.length >= 3 ? acc : FALLBACK_ACCENTS
  } catch {
    return FALLBACK_ACCENTS
  }
}

function chartColorSchemes(
  opened: OpenedPptx,
): Array<{ key: string; label: string; colors: string[] }> {
  const acc = deckAccents(opened)
  const rot = [...acc.slice(3), ...acc.slice(0, 3)]
  const mono = (c: string) => [
    mixHex(c, 0, 0.25),
    c,
    mixHex(c, 255, 0.25),
    mixHex(c, 255, 0.45),
    mixHex(c, 255, 0.65),
  ]
  return [
    { key: 'default', label: tm('schemeThemeDefault'), colors: [] },
    { key: 'colorful', label: tm('schemeColorful'), colors: acc },
    { key: 'colorful2', label: tm('schemeColorful2'), colors: rot },
    ...acc.map((c, i) => ({
      key: `mono-accent${i + 1}`,
      label: tm('schemeMono', { n: i + 1 }),
      colors: mono(c),
    })),
  ]
}

const sessionTxn = (
  session: Session,
  req: TxnRequest,
  source: Exclude<OpLogEntry['source'], 'reset'> = 'edit',
): TxnResult | null => {
  const plan = runTxn(session.opened, { ...req, dryRun: true })
  const invalid = plan.failures?.length ?? 0
  if ((req.isolation ?? 'atomic') === 'atomic' ? invalid > 0 : invalid >= req.ops.length)
    return null
  pushHistory(session)
  const r = journaledTxn(session, source, req)
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  return r
}

const transformPayload = (
  session: Session,
  slideIndex: number,
  fitWidthPx: number,
  item: Omit<EditTransformOp, 'slideIndex' | 'fitWidthPx' | 'preview'>,
) => {
  const slide = session.opened.deck.slides[slideIndex]
  if (!slide) return null
  const childId = item.groupId
    ? resolveGroupChildId(slide, item.groupId, item.sourceId)
    : item.sourceId
  const grpChild = item.groupId ? findGroupChild(slide, item.groupId, childId) : null
  if (item.groupId && !grpChild) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  let box: { x: number; y: number; cx: number; cy: number }
  if (grpChild) {
    const ch = grpChild.grp.childOffset
    const chX = ch?.x ?? grpChild.grp.transform.offset.x
    const chY = ch?.y ?? grpChild.grp.transform.offset.y
    const gExt = grpChild.grp.transform.offset
    const gsx = ch?.cx ? gExt.cx / ch.cx : 1
    const gsy = ch?.cy ? gExt.cy / ch.cy : 1
    box = {
      x: toEmu(item.xPx / gsx) + chX,
      y: toEmu(item.yPx / gsy) + chY,
      cx: toEmu(item.wPx / gsx),
      cy: toEmu(item.hPx / gsy),
    }
  } else {
    box = { x: toEmu(item.xPx), y: toEmu(item.yPx), cx: toEmu(item.wPx), cy: toEmu(item.hPx) }
  }
  return {
    op: 'setTransform' as const,
    target: { slide: slideIndex, el: item.sourceId },
    box,
    rotDeg: item.rotationDeg,
    // Tables redistribute gridCol widths / tr heights so the file matches the frame
    ...(item.groupId ? { group: item.groupId } : { resizeTableGrid: true }),
  }
}

const resolveLayoutPath = (session: Session, layoutPath?: string): string | undefined => {
  if (!layoutPath?.startsWith(BUILTIN_LAYOUT_PREFIX)) return layoutPath
  return (
    ensureBuiltinLayout(
      session.opened.archive,
      session.opened.deck.size,
      layoutPath.slice(BUILTIN_LAYOUT_PREFIX.length),
    ) ?? undefined
  )
}

const buildMasterRenderSlide = (session: Session): RenderSlide | null => {
  const me = session.masterEdit
  if (!me) return null
  return buildRenderSlide(me.slide, session.opened.deck.size, {
    fitWidthPx: session.fitWidthPx,
    media: makeMediaResolver(session.opened),
    metrics: getFontMetrics(),
  })
}

const masterTxn = (session: Session, me: { partPath: string; slide: Slide }, op: Op) =>
  sessionTxn(session, { ops: [op], parts: new Map([[me.partPath, me.slide]]) })

const masterEditDone = (session: Session): RenderSlide | null => {
  markMetaDirty(session)
  return buildMasterRenderSlide(session)
}

const sectionShim = (e: BrowserInvokeEvent, op: Record<string, unknown>) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, { ops: [op as Parameters<typeof runTxn>[1]['ops'][0]] })
  if (!r) return null
  markMetaDirty(session)
  return r.records![0]!.after
}

ipcMain.handle('slides:edit-text', (e, op: EditTextOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    ops: [
      {
        op: 'setText',
        target: { slide: op.slideIndex, el: op.sourceId },
        paragraphs: op.paragraphs,
        ...(op.groupId ? { group: op.groupId } : {}),
      },
    ],
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  const levelDirty = (r.records?.[0]?.after as { levelDirty?: boolean } | undefined)?.levelDirty
  if (op.groupId || levelDirty) return rebuildSlide(session, op.slideIndex)
  const rendered = applyAutofitResize(
    session,
    op.slideIndex,
    op.sourceId,
    rebuildSlide(session, op.slideIndex),
  )
  return syncAutofitScale(session, op.slideIndex, op.sourceId, rendered)
})

ipcMain.handle('slides:set-element-font', (e, op: SetElementFontOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const font = {
    fontFamily: op.fontFamily,
    fontSizePt: op.fontSizePt,
    fontSizeStep: op.fontSizeStep,
    strike: op.strike,
    bold: op.bold,
    italic: op.italic,
    underline: op.underline,
    color: op.color,
  }
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    isolation: 'per_op',
    ops: op.sourceIds.map((id) => ({
      op: 'setFont',
      target: { slide: op.slideIndex, el: id },
      font,
      ...(op.groupId ? { group: op.groupId } : {}),
    })),
  })
  if (!r.applied) {
    session.undoStack.pop() // All non-text elements (images etc.): nothing happened, pop the just-pushed history
    return null
  }
  let rendered = rebuildSlide(session, op.slideIndex)
  for (const id of op.sourceIds) {
    rendered = applyAutofitResize(session, op.slideIndex, id, rendered)
    rendered = syncAutofitScale(session, op.slideIndex, id, rendered)
  }
  return rendered
})

ipcMain.handle('slides:set-element-paragraph-format', (e, op: SetElementParagraphFormatOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const format = {
    bullet: op.bullet,
    bulletChar: op.bulletChar,
    bulletFont: op.bulletFont,
    numType: op.numType,
    startAt: op.startAt,
    bulletImage: op.bulletImage,
    bulletHangEmu: op.bulletHangEmu,
    bulletSizePct: op.bulletSizePct,
    bulletColor: op.bulletColor,
    lineSpacingPct: op.lineSpacingPct,
    spaceBeforePt: op.spaceBeforePt,
    spaceAfterPt: op.spaceAfterPt,
    align: op.align,
    rtl: op.rtl,
    indentDelta: op.indentDelta,
  }
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    isolation: 'per_op',
    ops: op.sourceIds.map((id) => ({
      op: 'setParagraphFormat',
      target: { slide: op.slideIndex, el: id },
      format,
      ...(op.groupId ? { group: op.groupId } : {}),
    })),
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  if (op.indentDelta) {
    // Level changes affect inherited defaults; bake into bytes then reparse
    materializeSlide(session.opened, op.slideIndex)
    return rebuildSlide(session, op.slideIndex)
  }
  let rendered = rebuildSlide(session, op.slideIndex)
  for (const id of op.sourceIds) {
    rendered = applyAutofitResize(session, op.slideIndex, id, rendered)
    rendered = syncAutofitScale(session, op.slideIndex, id, rendered)
  }
  return rendered
})

ipcMain.handle('slides:edit-transform', (e, op: EditTransformOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const payload = transformPayload(session, op.slideIndex, op.fitWidthPx, op)
  if (!payload) return null
  // Validate BEFORE the preview bookkeeping: a failed first preview must not set
  // transformPreview (later frames would skip pushHistory and the eventual commit
  // would lose its undo step) and must not clear the redo stack.
  if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
  // Undo semantics for preview gestures: one whole drag = one undo step.
  // The first preview pushes a pre-gesture snapshot; later previews and the final commit do not.
  let pushed = false
  if (op.preview) {
    if (!session.transformPreview) {
      pushHistory(session)
      pushed = true
      session.transformPreview = true
    }
  } else if (session.transformPreview) {
    session.transformPreview = false
  } else {
    pushHistory(session)
    pushed = true
  }
  // Journal only the settled commit: preview frames would flood the ring with
  // intermediate boxes (undo coalesces the gesture the same way via transformPreview).
  const r = op.preview
    ? runTxn(session.opened, { ops: [payload] })
    : journaledTxn(session, 'edit', { ops: [payload] })
  if (!r.applied) {
    // Apply-time failure (e.g. a group-child slice that validation cannot see):
    // unwind everything this call did, including the preview flag it set — a stuck
    // flag would make later frames skip pushHistory and cost the commit its undo step.
    if (pushed) {
      session.undoStack.pop()
      if (op.preview) session.transformPreview = false
    }
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:edit-transform-multi', (e, op: EditTransformMultiOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const ops: NonNullable<ReturnType<typeof transformPayload>>[] = []
  for (const item of op.items) {
    const payload = transformPayload(session, op.slideIndex, op.fitWidthPx, item)
    if (!payload) return null
    ops.push(payload)
  }
  if (!ops.length) return null
  const r = sessionTxn(session, { ops })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:edit-connector-endpoints', (e, op: EditConnectorEndpointsOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setConnectorEndpoints',
        target: { slide: op.slideIndex, el: op.sourceId },
        p1: { x: toEmu(op.x1Px), y: toEmu(op.y1Px) },
        p2: { x: toEmu(op.x2Px), y: toEmu(op.y2Px) },
        start: op.start,
        end: op.end,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:get-render-slides', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  return session.opened.deck.slides.map((_, i) => rebuildSlide(session, i))
})

ipcMain.handle('slides:batch-edit-transform', (e, op: BatchEditTransformOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const r = sessionTxn(session, {
    ops: op.items.map((item) => ({
      op: 'setTransform',
      target: { slide: op.slideIndex, el: item.sourceId },
      box: { x: toEmu(item.xPx), y: toEmu(item.yPx), cx: toEmu(item.wPx), cy: toEmu(item.hPx) },
      rotDeg: item.rotationDeg,
      // Legacy parity: the batch path never redistributed table grids
    })),
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:apply-txn', (e, req: ApplyTxnOp): ApplyTxnResult | null => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  return applySessionTxn(session, req)
})

ipcMain.handle('slides:apply-edit-script', (e, op: ApplyEditScriptOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const ops = mapScriptOps(session.opened, op)
  if (ops.length === 0) return null
  const plan = runTxn(session.opened, { ops, dryRun: true })
  if (plan.failures?.length) return { error: plan.failures[0]!.error }
  pushHistory(session)
  const r = journaledTxn(session, 'script', { ops })
  if (!r.applied) {
    session.undoStack.pop()
    return { error: r.failures?.[0]?.error ?? 'the transaction could not be applied' }
  }
  let rendered = rebuildSlide(session, op.slideIndex)
  for (const rec of r.records ?? []) {
    const o = rec.op
    const id = o.target?.el
    if (!id || o.group || !rendered) continue
    if (o.op === 'setText') {
      // Level changes rematerialized inside the op; autofit would fight the reparse
      if ((rec.after as { levelDirty?: boolean } | undefined)?.levelDirty) continue
      rendered = applyAutofitResize(session, op.slideIndex, id, rendered)
      rendered = syncAutofitScale(session, op.slideIndex, id, rendered)
    } else if (o.op === 'setFont' || o.op === 'setParagraphFormat') {
      rendered = applyAutofitResize(session, op.slideIndex, id, rendered)
      rendered = syncAutofitScale(session, op.slideIndex, id, rendered)
    }
  }
  return rendered ? { slide: rendered } : null
})

ipcMain.handle('slides:add-element', (e, op: AddElementOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const paragraphs: Paragraph[] | undefined = op.paragraphs?.length
    ? (op.paragraphs as Paragraph[])
    : op.text
      ? op.text.split('\n').map((line) => ({ runs: [{ text: line }] }))
      : undefined
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addElement',
        target: { slide: op.slideIndex },
        kind: op.kind,
        offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
        ...(paragraphs ? { paragraphs } : {}),
        ...(op.fillColor ? { fill: op.fillColor } : {}),
        ...(op.stroke
          ? {
              stroke: {
                color: op.stroke.color,
                widthEmu: Math.round(op.stroke.widthPt * EMU_PER_PT),
              },
            }
          : {}),
        ...(op.bodyPr ? { bodyPr: op.bodyPr } : {}),
      },
    ],
  })
  if (!r) return null
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:delete-element', (e, op: DeleteElementOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    ops: [{ op: 'deleteElement', target: { slide: op.slideIndex, el: op.sourceId } }],
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:delete-elements', (e, op: DeleteElementsOp) => {
  const session = sessions.get(e.sender.id)
  if (!session || !op.sourceIds.length) return null
  const r = sessionTxn(session, {
    isolation: 'per_op',
    ops: op.sourceIds.map((id) => ({
      op: 'deleteElement' as const,
      target: { slide: op.slideIndex, el: id },
    })),
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:edit-stroke', (e, op: EditStrokeOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const patch = op.stroke
    ? {
        color: op.stroke.color,
        widthEmu: Math.round(op.stroke.widthPt * EMU_PER_PT),
        ...(op.stroke.dash ? { dash: op.stroke.dash } : {}),
        ...(op.stroke.cap ? { cap: op.stroke.cap } : {}),
        ...(op.stroke.join ? { join: op.stroke.join } : {}),
        ...(op.stroke.compound ? { compound: op.stroke.compound } : {}),
        ...(op.stroke.gradient
          ? {
              gradient: {
                stops: op.stroke.gradient.stops,
                angle: Math.round(op.stroke.gradient.angleDeg * 60000),
              },
            }
          : {}),
      }
    : null
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    ops: [
      {
        op: 'setStroke',
        target: { slide: op.slideIndex, el: op.sourceId },
        stroke: patch,
        ...(op.groupId ? { group: op.groupId } : {}),
      },
    ],
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:flip-elements', (e, op: FlipElementOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'flipElements',
        target: { slide: op.slideIndex },
        els: op.sourceIds,
        axis: op.axis,
        ...(op.groupId ? { group: op.groupId } : {}),
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:edit-picture-src-rect', (e, op: EditPictureSrcRectOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  let box: { x: number; y: number; cx: number; cy: number } | undefined
  if (op.boxPx && op.fitWidthPx) {
    const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
    const scale = op.fitWidthPx / baseWidthPx
    const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
    box = {
      x: toEmu(op.boxPx.x),
      y: toEmu(op.boxPx.y),
      cx: toEmu(op.boxPx.w),
      cy: toEmu(op.boxPx.h),
    }
  }
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setPictureSrcRect',
        target: { slide: op.slideIndex, el: op.sourceId },
        srcRect: op.srcRect,
        ...(box ? { box } : {}),
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:group-elements', (e, op: GroupElementsOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [{ op: 'groupElements', target: { slide: op.slideIndex }, els: op.sourceIds }],
  })
  if (!r) return null
  const renderSlide = rebuildSlide(session, op.slideIndex)
  return renderSlide ? { slide: renderSlide, groupId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:ungroup-element', (e, op: UngroupElementOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [{ op: 'ungroupElement', target: { slide: op.slideIndex, el: op.sourceId } }],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:edit-fill', (e, op: EditFillOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const fill =
    typeof op.fill === 'string'
      ? op.fill
      : {
          stops: gradientStops(op.fill.gradient),
          ...((pk) =>
            pk
              ? {
                  path: pk,
                  ...((ft) => (ft ? { fillTo: ft } : {}))(gradientFillTo(op.fill.gradient)),
                }
              : { angle: Math.round((op.fill.gradient.angleDeg ?? 0) * 60000) })(
            gradientPathKind(op.fill.gradient),
          ),
        }
  pushHistory(session)
  const r = journaledTxn(session, 'edit', {
    ops: [
      {
        op: 'setFill',
        target: { slide: op.slideIndex, el: op.sourceId },
        fill,
        ...(op.groupId ? { group: op.groupId } : {}),
      },
    ],
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:add-slide', (e, op: AddSlideOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'duplicateSlide',
        target: { slide: op.sourceIndex },
        ...(op.clearText ? { clearText: true } : {}),
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, op.fitWidthPx),
    index: op.sourceIndex + 1,
  }
})

ipcMain.handle('slides:add-blank-slide', (e, op: AddBlankSlideOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      { op: 'addBlankSlide', target: { slide: op.sourceIndex } },
      // ops are validated against the pre-transaction deck, so move the existing
      // source slide down past the new one rather than targeting the new index
      ...(op.before
        ? [{ op: 'moveSlide', target: { slide: op.sourceIndex }, to: op.sourceIndex + 1 }]
        : []),
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  // Always: the blank slide is parsed fresh, so neither structureDirty nor an
  // element dirty flag is set and the insert would otherwise be unsaveable.
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, op.fitWidthPx),
    index: op.before ? op.sourceIndex : op.sourceIndex + 1,
  }
})

ipcMain.handle('slides:add-slide-with-layout', (e, op: AddSlideWithLayoutOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  // 'builtin:' resolution may inject a layout part — do it before the undo snapshot
  // is taken so a failed insert still rolls back to a consistent package
  pushHistory(session)
  const layoutPath = resolveLayoutPath(session, op.layoutPath)
  const r = layoutPath
    ? journaledTxn(session, 'edit', {
        ops: [{ op: 'addSlideWithLayout', target: { slide: op.sourceIndex }, layoutPath }],
      })
    : null
  if (!r?.applied) {
    session.undoStack.pop()
    return null
  }
  session.fitWidthPx = op.fitWidthPx
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, op.fitWidthPx),
    index: op.sourceIndex + 1,
  }
})

ipcMain.handle('slides:get-layouts', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const layouts = listSlideLayouts(session.opened.archive)
  // Decks whose own layouts carry no placeholders (AI-generated single blank layout)
  // get the built-in standard set, injected into the package on first use
  if (shouldOfferBuiltinLayouts(layouts)) {
    layouts.push(
      ...builtinLayoutInfos(session.opened.deck.size, new Set(layouts.map((l) => l.name))),
    )
  }
  return { layouts, size: { ...session.opened.deck.size } }
})

ipcMain.handle('slides:master-enter', (e, fitWidthPx: number): MasterEnterResult | null => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  session.fitWidthPx = fitWidthPx
  const items: MasterEnterResult['items'] = []
  for (const p of listMasterParts(session.opened.archive)) {
    const slide = parseMasterPart(session.opened.archive, p.partPath)
    if (!slide) continue
    const rendered = buildRenderSlide(slide, session.opened.deck.size, {
      fitWidthPx,
      media: makeMediaResolver(session.opened),
      metrics: getFontMetrics(),
    })
    items.push({ partPath: p.partPath, kind: p.kind, name: p.name, slide: rendered })
    if (!session.masterEdit) session.masterEdit = { partPath: p.partPath, slide }
  }
  return items.length ? { items } : null
})

ipcMain.handle('slides:master-open', (e, partPath: string) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = parseMasterPart(session.opened.archive, partPath)
  if (!slide) return null
  session.masterEdit = { partPath, slide }
  return buildMasterRenderSlide(session)
})

ipcMain.handle('slides:master-close', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  session.masterEdit = null
  // Edits were materialized one by one; here we only fetch the full render tree
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:master-edit-text', (e, op: MasterEditTextOp) => {
  const session = sessions.get(e.sender.id)
  const me = session?.masterEdit
  if (!session || !me) return null
  const r = masterTxn(session, me, {
    op: 'setText',
    target: { part: me.partPath, el: op.sourceId },
    paragraphs: op.paragraphs,
  })
  if (!r) return null
  return masterEditDone(session)
})

ipcMain.handle('slides:master-edit-transform', (e, op: MasterEditTransformOp) => {
  const session = sessions.get(e.sender.id)
  const me = session?.masterEdit
  if (!session || !me) return null
  const el = me.slide.elements.find((x) => x.id === op.sourceId)
  if (!el) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  if (op.preview) {
    // Previews are not persisted: mutate the live master slide only (the final
    // commit at drag end goes through the op executor against the entry bytes)
    if (!session.transformPreview) {
      pushHistory(session)
      session.transformPreview = true
    }
    el.transform = {
      ...el.transform,
      offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
      rot: Math.round(op.rotationDeg * 60000),
    }
    return buildMasterRenderSlide(session)
  }
  const payload = {
    op: 'setTransform',
    target: { part: me.partPath, el: op.sourceId },
    box: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
    rotDeg: op.rotationDeg,
  }
  const seed = new Map([[me.partPath, me.slide]])
  let r: TxnResult | null
  if (session.transformPreview) {
    // The gesture's first preview frame already pushed the undo step
    session.transformPreview = false
    const applied = journaledTxn(session, 'edit', { ops: [payload], parts: seed })
    r = applied.applied ? applied : null
  } else {
    r = sessionTxn(session, { ops: [payload], parts: seed })
  }
  if (!r) return null
  return masterEditDone(session)
})

ipcMain.handle('slides:master-edit-fill', (e, op: MasterEditFillOp) => {
  const session = sessions.get(e.sender.id)
  const me = session?.masterEdit
  if (!session || !me) return null
  const fill =
    typeof op.fill === 'string'
      ? op.fill
      : {
          stops: gradientStops(op.fill.gradient),
          ...((pk) =>
            pk
              ? {
                  path: pk,
                  ...((ft) => (ft ? { fillTo: ft } : {}))(gradientFillTo(op.fill.gradient)),
                }
              : { angle: Math.round((op.fill.gradient.angleDeg ?? 0) * 60000) })(
            gradientPathKind(op.fill.gradient),
          ),
        }
  const r = masterTxn(session, me, {
    op: 'setFill',
    target: { part: me.partPath, el: op.sourceId },
    fill,
  })
  if (!r) return null
  return masterEditDone(session)
})

ipcMain.handle('slides:master-edit-stroke', (e, op: MasterEditStrokeOp) => {
  const session = sessions.get(e.sender.id)
  const me = session?.masterEdit
  if (!session || !me) return null
  const r = masterTxn(session, me, {
    op: 'setStroke',
    target: { part: me.partPath, el: op.sourceId },
    stroke: op.stroke
      ? { color: op.stroke.color, widthEmu: Math.round(op.stroke.widthPt * EMU_PER_PT) }
      : null,
  })
  if (!r) return null
  return masterEditDone(session)
})

ipcMain.handle('slides:master-delete-element', (e, op: MasterDeleteElementOp) => {
  const session = sessions.get(e.sender.id)
  const me = session?.masterEdit
  if (!session || !me) return null
  const r = masterTxn(session, me, {
    op: 'deleteElement',
    target: { part: me.partPath, el: op.sourceId },
  })
  if (!r) return null
  return masterEditDone(session)
})

ipcMain.handle('slides:edit-picture-opacity', (e, op: EditPictureOpacityOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setPictureOpacity',
        target: { slide: op.slideIndex, el: op.sourceId },
        opacity: op.opacity,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:set-slide-size', (e, op: SetSlideSizeOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, { ops: [{ op: 'setSlideSize', cx: op.cx, cy: op.cy }] })
  if (!r) return null
  markMetaDirty(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:get-slide-size', (e) => {
  const session = sessions.get(e.sender.id)
  return session ? { ...session.opened.deck.size } : null
})

ipcMain.handle('slides:set-slide-layout', (e, op: SetSlideLayoutOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  pushHistory(session)
  const layoutPath = resolveLayoutPath(session, op.layoutPath)
  // A named layout that fails to resolve is an error; an absent layoutPath means reset
  const r =
    op.layoutPath && !layoutPath
      ? null
      : journaledTxn(session, 'edit', {
          ops: [
            {
              op: 'setSlideLayout',
              target: { slide: op.slideIndex },
              ...(layoutPath ? { layoutPath } : {}),
            },
          ],
        })
  if (!r?.applied) {
    session.undoStack.pop()
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:find-replace', (e, op: FindReplaceOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'findReplace',
        find: op.find,
        replace: op.replace,
        matchCase: op.matchCase,
        firstOnly: op.firstOnly,
        slideIndex: op.slideIndex,
        elementId: op.elementId,
      },
    ],
  })
  if (!r) return { count: 0, slides: null }
  const count = (r.records![0]!.after as { count: number }).count
  return { count, slides: buildAllRenderSlides(session.opened, session.fitWidthPx) }
})

ipcMain.handle('slides:delete-slide', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, { ops: [{ op: 'deleteSlide', target: { slide: slideIndex } }] })
  if (!r) return null
  markMetaDirty(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:delete-slides', (e, op: DeleteSlidesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const indexes = [...new Set(op.slideIndexes)].sort((a, b) => b - a)
  if (!indexes.length || indexes.length >= session.opened.deck.slides.length) return null
  const r = sessionTxn(session, {
    ops: indexes.map((i) => ({ op: 'deleteSlide' as const, target: { slide: i } })),
  })
  if (!r) return null
  markMetaDirty(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:duplicate-slides', (e, op: DuplicateSlidesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const steps = planSlideDuplicates(op.slideIndexes)
  if (!steps.length) return null
  const r = sessionTxn(session, {
    ops: steps.map((st) =>
      'duplicate' in st
        ? { op: 'duplicateSlide' as const, target: { slide: st.duplicate } }
        : { op: 'moveSlide' as const, target: { slide: st.from }, to: st.to },
    ),
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  // Not just for multi-slide plans: a single duplicate is parsed fresh too and
  // would otherwise leave the deck changed but reported clean.
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, op.fitWidthPx),
    index: Math.max(...op.slideIndexes) + 1,
  }
})

ipcMain.handle('slides:set-slides-hidden', (e, op: SetSlidesHiddenOp) => {
  const session = sessions.get(e.sender.id)
  if (!session || !op.slideIndexes.length) return null
  const r = sessionTxn(session, {
    ops: op.slideIndexes.map((i) => ({
      op: 'setHidden' as const,
      target: { slide: i },
      hidden: op.hidden,
    })),
  })
  return r ? buildAllRenderSlides(session.opened, session.fitWidthPx) : null
})

ipcMain.handle('slides:edit-table-cell', (e, op: EditTableCellOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setTableCell',
        target: { slide: op.slideIndex, el: op.sourceId },
        row: op.row,
        col: op.col,
        paragraphs: op.paragraphs,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:table-merge', (e, op: TableMergeIpcOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'tableMerge',
        target: { slide: op.slideIndex, el: op.sourceId },
        kind: op.kind,
        row: op.row,
        col: op.col,
      },
    ],
  })
  if (!r) return null
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt
    ? { slide: rebuilt, sourceId: (r.records![0]!.after as { elementId: string }).elementId }
    : null
})

ipcMain.handle('slides:table-structure', (e, op: TableStructureIpcOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'tableStructure',
        target: { slide: op.slideIndex, el: op.sourceId },
        kind: op.kind,
        index: op.index,
        ...(op.before ? { before: true } : {}),
      },
    ],
  })
  if (!r) return null
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt
    ? { slide: rebuilt, sourceId: (r.records![0]!.after as { elementId: string }).elementId }
    : null
})

ipcMain.handle('slides:set-table-row-height', (e, op: SetTableRowHeightOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setTableRowHeight',
        target: { slide: op.slideIndex, el: op.sourceId },
        row: op.row,
        hEmu: (op.hPx / scale) * EMU_PER_PX_96,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:set-table-cell-anchor', (e, op: SetTableCellAnchorOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setTableCellAnchor',
        target: { slide: op.slideIndex, el: op.sourceId },
        row: op.row,
        col: op.col,
        anchor: op.anchor,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:set-table-col-width', (e, op: SetTableColWidthOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'setTableColWidth',
        target: { slide: op.slideIndex, el: op.sourceId },
        col: op.col,
        wEmu: (op.wPx / scale) * EMU_PER_PX_96,
      },
    ],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:edit-table-style', (e, op: EditTableStyleOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[op.slideIndex]
  if (!slide) return null
  // A reparse regenerates element ids: look up the new id by element index; the renderer uses it to keep the selection
  const elIdx = slide.elements.findIndex((el) => matchesElementRef(el, op.sourceId))
  pushHistory(session)
  const { slideIndex, sourceId, ...style } = op
  const r = journaledTxn(session, 'edit', {
    ops: [{ op: 'setTableStyle', target: { slide: slideIndex, el: sourceId }, ...style }],
  })
  if (!r.applied) {
    session.undoStack.pop()
    return null
  }
  // The patch is written on anchor.originalXml; a materialize reparse is needed before it shows in the render model
  const rebuilt = rebuildSlideWithReparse(session, op.slideIndex)
  if (!rebuilt) return null
  const newId = session.opened.deck.slides[op.slideIndex]?.elements[elIdx]?.id ?? null
  return { slide: rebuilt, sourceId: newId }
})

ipcMain.handle('slides:edit-chart', async (e, op: EditChartOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[op.slideIndex]
  if (!slide) return null
  // A reparse regenerates element ids: look up the new id by element index; the renderer uses it to keep the selection
  const elIdx = slide.elements.findIndex((el) => matchesElementRef(el, op.sourceId))
  // Confirm before the first edit of a chart from an imported file: editing rebuilds it from the template,
  // and unmodeled fine-grained formatting (number formats/trendlines/error bars/per-point styles) is lost
  const chartEl = slide.elements[elIdx] as { type?: string; descr?: string } | undefined
  if (chartEl?.type === 'chart' && chartEl.descr !== 'aislides-chart') {
    const parent = dialogParent()
    const options = {
      type: 'warning' as const,
      buttons: [tm('chartSimplifyOk'), tm('btnCancel')],
      defaultId: 0,
      cancelId: 1,
      message: tm('chartSimplifyTitle'),
      detail: tm('chartSimplifyBody'),
    }
    const r = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options)
    if (r.response !== 0) return null
  }
  const patch: Parameters<typeof editChartElement>[3] = {
    ...(op.kind ? { kind: op.kind === 'barH' ? 'bar' : op.kind } : {}),
    ...(op.kind === 'barH' ? { barDir: 'bar' as const } : {}),
    ...(op.categories ? { categories: op.categories } : {}),
    ...(op.series ? { series: op.series } : {}),
    ...(op.title !== undefined ? { title: op.title } : {}),
    ...(op.colorScheme
      ? {
          colorScheme:
            chartColorSchemes(session.opened).find((s) => s.key === op.colorScheme)?.colors ??
            CHART_COLOR_SCHEMES[op.colorScheme],
        }
      : {}),
    ...(op.legendPos ? { legendPos: op.legendPos } : {}),
    ...(op.dataLabels !== undefined ? { dataLabels: op.dataLabels } : {}),
    ...(op.gridlines !== undefined ? { gridlines: op.gridlines } : {}),
    ...(op.catAxisTitle !== undefined ? { catAxisTitle: op.catAxisTitle } : {}),
    ...(op.valAxisTitle !== undefined ? { valAxisTitle: op.valAxisTitle } : {}),
    ...(op.gapWidthPct !== undefined ? { gapWidthPct: op.gapWidthPct } : {}),
    ...(op.switchRowCol ? { switchRowCol: true } : {}),
    ...(op.pointColors ? { pointColors: op.pointColors } : {}),
  }
  const r = sessionTxn(session, {
    ops: [{ op: 'setChart', target: { slide: op.slideIndex, el: op.sourceId }, patch }],
  })
  if (!r) return null
  // The chart part XML is updated; reparse the whole page to refresh the model
  const rebuilt = rebuildSlideWithReparse(session, op.slideIndex)
  if (!rebuilt) return null
  const newId = session.opened.deck.slides[op.slideIndex]?.elements[elIdx]?.id ?? null
  return { slide: rebuilt, sourceId: newId }
})

ipcMain.handle('slides:chart-color-schemes', (e) => {
  const session = sessions.get(e.sender.id)
  return session ? chartColorSchemes(session.opened) : null
})

ipcMain.handle('slides:get-chart-data', (e, slideIndex: number, sourceId: string) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[slideIndex]
  if (!slide) return null
  return getChartElementData(slide, sourceId)
})

ipcMain.handle('slides:reorder-element', (e, op: ReorderElementOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [{ op: 'reorderElement', target: { slide: op.slideIndex, el: op.sourceId }, dir: op.dir }],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle(
  'slides:change-shape',
  (e, op: { slideIndex: number; sourceId: string; prst: string; groupId?: string }) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setShapeGeometry',
          target: { slide: op.slideIndex, el: op.sourceId },
          prst: op.prst,
          ...(op.groupId ? { group: op.groupId } : {}),
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  },
)

ipcMain.handle(
  'slides:set-shape-adjust',
  (
    e,
    op: {
      slideIndex: number
      sourceId: string
      adjust: Record<string, number>
      groupId?: string
      preview?: boolean
    },
  ) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const payload = {
      op: 'setShapeAdjust',
      target: { slide: op.slideIndex, el: op.sourceId },
      adjust: op.adjust,
      ...(op.groupId ? { group: op.groupId } : {}),
    }
    // Validate before the preview bookkeeping (same contract as edit-transform):
    // a failed first preview must not set transformPreview or clear the redo stack.
    if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
    // Gesture undo semantics: one whole drag = one undo step. The first preview
    // pushes a pre-gesture snapshot; later previews and the final commit do not.
    let pushed = false
    if (op.preview) {
      if (!session.transformPreview) {
        pushHistory(session)
        session.transformPreview = true
        pushed = true
      }
    } else if (session.transformPreview) {
      session.transformPreview = false
    } else {
      pushHistory(session)
      pushed = true
    }
    const r = journaledTxn(session, 'edit', { ops: [payload] })
    if (!r.applied) {
      if (pushed) {
        session.undoStack.pop()
        if (op.preview) session.transformPreview = false
      }
      return null
    }
    return rebuildSlide(session, op.slideIndex)
  },
)

ipcMain.handle('slides:set-shape-geometry', (e, op: SetShapeGeometryOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const scale = op.fitWidthPx / (session.opened.deck.size.cx / EMU_PER_PX_96)
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const payload = {
    op: 'setShapeCustomGeometry',
    target: { slide: op.slideIndex, el: op.sourceId },
    path: {
      w: toEmu(op.pathPx.w),
      h: toEmu(op.pathPx.h),
      cmds: op.pathPx.cmds.map((c) => ({ op: c.op, pts: c.pts.map(toEmu) })),
    },
    ...(op.groupId ? { group: op.groupId } : {}),
  }
  if (runTxn(session.opened, { dryRun: true, ops: [payload] }).failures?.length) return null
  let pushed = false
  if (op.preview) {
    if (!session.transformPreview) {
      pushHistory(session)
      session.transformPreview = true
      pushed = true
    }
  } else if (session.transformPreview) {
    session.transformPreview = false
  } else {
    pushHistory(session)
    pushed = true
  }
  const r = journaledTxn(session, 'edit', { ops: [payload] })
  if (!r.applied) {
    if (pushed) {
      session.undoStack.pop()
      if (op.preview) session.transformPreview = false
    }
    return null
  }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle(
  'slides:set-text-anchor',
  (e, op: { slideIndex: number; sourceId: string; anchor: 'top' | 'middle' | 'bottom' }) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTextAnchor',
          target: { slide: op.slideIndex, el: op.sourceId },
          anchor: op.anchor,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  },
)

ipcMain.handle(
  'slides:set-text-body-props',
  (
    e,
    op: {
      slideIndex: number
      sourceId: string
      props: {
        vert?: 'horz' | 'eaVert' | 'vert' | 'vert270' | 'wordArtVert'
        autofit?: 'none' | 'shrink' | 'resize'
        insets?: Partial<{ l: number; t: number; r: number; b: number }>
        wrap?: boolean
      }
    },
  ) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setTextBodyProps',
          target: { slide: op.slideIndex, el: op.sourceId },
          props: op.props,
        },
      ],
    })
    if (!r) return null
    // Autofit must take effect immediately on toggle, not only on the next text edit:
    // 'resize' fits the shape height to the content now, 'shrink' runs the ladder and
    // writes the used fontScale back into bodyPr (a bare <a:normAutofit/> opens at
    // 100% in PowerPoint). Insets/wrap/vert changes re-fit under the same rules.
    const rendered = applyAutofitResize(
      session,
      op.slideIndex,
      op.sourceId,
      rebuildSlide(session, op.slideIndex),
    )
    return syncAutofitScale(session, op.slideIndex, op.sourceId, rendered)
  },
)

ipcMain.handle(
  'slides:set-effects',
  (e, op: { slideIndex: number; sourceId: string; effects: SetEffectsPatch }) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const r = sessionTxn(session, {
      ops: [
        {
          op: 'setEffects',
          target: { slide: op.slideIndex, el: op.sourceId },
          effects: op.effects,
        },
      ],
    })
    return r ? rebuildSlide(session, op.slideIndex) : null
  },
)

ipcMain.handle('slides:add-table', (e, op: AddTableOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  if (!session.opened.deck.slides[op.slideIndex]) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const rowH = op.rowHeightEmu && op.rowHeightEmu > 0 ? Math.round(op.rowHeightEmu) : null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addTable',
        target: { slide: op.slideIndex },
        rows: op.rows,
        cols: op.cols,
        offset: {
          x: toEmu(op.xPx),
          y: toEmu(op.yPx),
          cx: toEmu(op.wPx),
          cy: rowH ? rowH * op.rows : toEmu(op.hPx),
        },
        ...(rowH ? { rowHeightsEmu: Array.from({ length: op.rows }, () => rowH) } : {}),
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:add-ink', (e, op: AddInkOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[op.slideIndex]
  if (!slide) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addPicture',
        target: { slide: op.slideIndex },
        bytes: new Uint8Array(Buffer.from(op.base64, 'base64')),
        ext: 'png',
        offset: {
          x: toEmu(op.xPx),
          y: toEmu(op.yPx),
          cx: Math.max(1, toEmu(op.wPx)),
          cy: Math.max(1, toEmu(op.hPx)),
        },
        name: `aislides-ink ${Date.now().toString(36)}`,
        descr: op.payload,
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:add-chart', (e, op: AddChartOp) => {
  const session = sessions.get(e.sender.id)
  if (!session || !session.opened.deck.slides[op.slideIndex]) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addChart',
        target: { slide: op.slideIndex },
        kind: op.kind === 'barH' ? 'bar' : op.kind,
        ...(op.kind === 'barH' ? { barDir: 'bar' as const } : {}),
        ...(op.title ? { title: op.title } : {}),
        categories: op.categories,
        series: op.series,
        offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:add-smartart', (e, op: AddSmartArtOp) => {
  const session = sessions.get(e.sender.id)
  if (!session || !session.opened.deck.slides[op.slideIndex]) return null
  const baseWidthPx = session.opened.deck.size.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addSmartArt',
        target: { slide: op.slideIndex },
        layout: op.layout,
        items: op.items,
        offset: { x: toEmu(op.xPx), y: toEmu(op.yPx), cx: toEmu(op.wPx), cy: toEmu(op.hPx) },
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:add-image-bytes', (e, op: AddImageBytesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[op.slideIndex]
  if (!slide) return null
  const deckSize = session.opened.deck.size
  const baseWidthPx = deckSize.cx / EMU_PER_PX_96
  const scale = op.fitWidthPx / baseWidthPx
  const toEmu = (px: number) => Math.round((px / scale) * EMU_PER_PX_96)
  const bytes = new Uint8Array(Buffer.from(op.base64, 'base64'))
  let offset: { x: number; y: number; cx: number; cy: number }
  if ('naturalPx' in op) {
    offset = pictureFrame(
      { width: deckSize.cx, height: deckSize.cy },
      op.naturalPx,
      imageDpiFromBytes(bytes),
      DEFAULT_PICTURE_DPI,
      {
        center: op.centerPx ? { x: toEmu(op.centerPx.x), y: toEmu(op.centerPx.y) } : undefined,
        minEmu: toEmu(24),
      },
    )
  } else {
    offset = {
      x: toEmu(op.xPx),
      y: toEmu(op.yPx),
      cx: Math.max(1, toEmu(op.wPx)),
      cy: Math.max(1, toEmu(op.hPx)),
    }
  }
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addPicture',
        target: { slide: op.slideIndex },
        bytes,
        ext: op.ext,
        offset,
        ...(op.name ? { name: op.name } : {}),
      },
    ],
  })
  if (!r) return { error: 'unsupported' as const, ext: op.ext }
  session.fitWidthPx = op.fitWidthPx
  const rebuilt = rebuildSlide(session, op.slideIndex)
  return rebuilt ? { slide: rebuilt, sourceId: r.records![0]!.created![0]! } : null
})

ipcMain.handle('slides:replace-picture-bytes', (e, op: ReplacePictureBytesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const slide = session.opened.deck.slides[op.slideIndex]
  if (!slide) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'replacePicture',
        target: { slide: op.slideIndex, el: op.sourceId },
        bytes: new Uint8Array(Buffer.from(op.base64, 'base64')),
        ext: op.ext,
        ...(op.keepSrcRect ? { keepSrcRect: true } : {}),
      },
    ],
  })
  if (!r) return { error: 'unsupported' as const, ext: op.ext }
  return rebuildSlide(session, op.slideIndex)
})

ipcMain.handle('slides:set-link', (e, op: SetLinkOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  // A javascript:/file: target must never be saved into the package.
  if (
    op.target?.kind === 'url' &&
    safeExternalUrl(op.target.url, { allowedProtocols: DECK_LINK_PROTOCOLS }) === null
  ) {
    return null
  }
  const r = sessionTxn(session, {
    ops: [{ op: 'setLink', target: { slide: op.slideIndex, el: op.sourceId }, link: op.target }],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:get-link', (e, slideIndex: number, sourceId: string) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  return getElementLink(session.opened, slideIndex, sourceId)
})

ipcMain.handle('slides:get-slide-links', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  if (!session) return []
  return getSlideLinks(session.opened, slideIndex).map(({ elementId, target }) => ({
    sourceId: elementId,
    target,
  }))
})

ipcMain.handle('slides:get-run-links', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  if (!session) return []
  return getRunLinks(session.opened, slideIndex).map(({ elementId, ...rest }) => ({
    sourceId: elementId,
    ...rest,
  }))
})

ipcMain.handle('slides:apply-header-footer', (e, op: HeaderFooterOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'applyHeaderFooter',
        settings: {
          footer: op.footer ?? null,
          slideNum: !!op.slideNum,
          date: op.date ?? null,
          ...(op.dateAuto ? { dateAuto: true } : {}),
        },
      },
    ],
  })
  if (!r) return null
  session.fitWidthPx = op.fitWidthPx
  return buildAllRenderSlides(session.opened, op.fitWidthPx)
})

ipcMain.handle('slides:get-header-footer', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  return slide ? readHeaderFooter(slide) : { footer: null, slideNum: false, date: null }
})

ipcMain.handle('slides:apply-theme', (e, op: ApplyThemeOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const payload = {
    op: 'applyTheme',
    name: op.name,
    colors: op.colors,
    ...(op.majorFont ? { majorFont: op.majorFont } : {}),
    ...(op.minorFont ? { minorFont: op.minorFont } : {}),
  }
  // Plan first so an invalid request doesn't clear the redo stack
  const plan = runTxn(session.opened, { ops: [payload], dryRun: true })
  if (plan.failures?.length) return { error: plan.failures[0]!.error }
  pushHistory(session)
  const r = journaledTxn(session, 'edit', { ops: [payload] })
  if (!r.applied) {
    session.undoStack.pop()
    return { error: r.failures?.[0]?.error ?? 'applyTheme failed' }
  }
  const after = r.records![0]!.after as { patched: number; remapped: number }
  if (after.patched === 0 && after.remapped === 0) {
    // Nothing matched the spec; the op only baked pending edits — not an undo step
    session.undoStack.pop()
    return null
  }
  // Reparse so every element's resolved colors/fonts refresh. In-memory
  // (reparseDeck) instead of savePptx -> openPptx: the zip roundtrip's
  // contiguous buffer fails on large decks
  session.opened = reparseDeck(session.opened)
  // Reopening cleared element-level dirty; the session-level flag preserves the "unsaved" state (reset on save)
  markMetaDirty(session)
  session.fitWidthPx = op.fitWidthPx
  return buildAllRenderSlides(session.opened, op.fitWidthPx)
})

ipcMain.handle('slides:set-transition', (e, op: SetTransitionOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  const slides = session.opened.deck.slides
  const idxs =
    op.slideIndex === -1 ? slides.map((_, i) => i) : slides[op.slideIndex] ? [op.slideIndex] : []
  if (idxs.length === 0) return false
  const r = sessionTxn(session, {
    ops: idxs.map((i) => ({ op: 'setTransition', target: { slide: i }, kind: op.kind })),
  })
  return r !== null
})

ipcMain.handle('slides:get-transition', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  return slide ? getSlideTransition(slide) : 'none'
})

ipcMain.handle('slides:set-advance-times', (e, op: SetAdvanceTimesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  const slides = session.opened.deck.slides
  const targets = op.times.filter((t) => slides[t.slideIndex])
  if (targets.length === 0) return false
  const r = sessionTxn(session, {
    ops: targets.map((t) => ({
      op: 'setAdvanceTime',
      target: { slide: t.slideIndex },
      ms: t.ms,
    })),
  })
  return r !== null
})

ipcMain.handle('slides:get-animations', (e, slideIndex: number): AnimationItem[] => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  if (!slide) return []
  const bySpid = new Map<number, (typeof slide.elements)[number]>()
  for (const el of slide.elements) {
    const spid = elementSpid(el)
    if (spid != null && !bySpid.has(spid)) bySpid.set(spid, el)
  }
  const typeLabel: Record<string, string> = {
    text: tm('labelTextBox'),
    shape: tm('labelShape'),
    picture: tm('labelPicture'),
    group: tm('labelGroup'),
    table: tm('labelTable'),
    chart: tm('labelChart'),
    passthrough: tm('labelObject'),
  }
  const out: AnimationItem[] = []
  for (const a of getSlideAnimations(slide)) {
    const el = bySpid.get(a.spid)
    if (!el) continue // Leftover animations whose target shape was deleted are not echoed back
    out.push({
      sourceId: el.id,
      targetName: el.name || typeLabel[el.type] || tm('labelObject'),
      effect: a.effect,
      trigger: a.trigger,
      durationMs: a.durationMs,
      delayMs: a.delayMs,
      // a modelled directional effect carries its own direction; a top wipe must not
      // come back to the player as a bare 'wipe' and play bottom-up
      ...(a.direction != null ? { direction: a.direction } : {}),
      ...(a.motionPath != null ? { motionPath: a.motionPath } : {}),
      ...(a.paragraph != null ? { paragraph: a.paragraph } : {}),
    })
  }
  return out
})

ipcMain.handle('slides:get-shape-keys', (e, slideIndex: number): ShapeKey[] => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  if (!slide) return []
  return slide.elements.map((el) => ({
    sourceId: el.id,
    spid: elementSpid(el),
    name: el.name ?? '',
  }))
})

ipcMain.handle('slides:set-animations', (e, op: SetAnimationsOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  const r = sessionTxn(session, {
    ops: [{ op: 'setAnimations', target: { slide: op.slideIndex }, items: op.items }],
  })
  return r !== null
})

ipcMain.handle('slides:set-hidden', (e, op: SetSlideHiddenOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [{ op: 'setHidden', target: { slide: op.slideIndex }, hidden: op.hidden }],
  })
  return r ? rebuildSlide(session, op.slideIndex) : null
})

ipcMain.handle('slides:get-sections', (e) => {
  const session = sessions.get(e.sender.id)
  return session ? getSections(session.opened) : []
})

ipcMain.handle('slides:set-sections', (e, sections: SectionInfo[]) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  if (!sectionShim(e, { op: 'setSections', sections })) return null
  return getSections(session.opened)
})

ipcMain.handle('slides:add-section', (e, op: AddSectionOp) =>
  sectionShim(e, { op: 'addSection', atSlideIndex: op.atSlideIndex, name: op.name }),
)

ipcMain.handle('slides:rename-section', (e, op: RenameSectionOp) =>
  sectionShim(e, { op: 'renameSection', id: op.id, name: op.name }),
)

ipcMain.handle('slides:remove-section', (e, op: RemoveSectionOp) =>
  sectionShim(e, { op: 'removeSection', id: op.id }),
)

ipcMain.handle('slides:remove-section-slides', (e, op: RemoveSectionSlidesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const total = session.opened.deck.slides.length
  const { lead, sections } = normalizeSections(getSections(session.opened), total)
  const indices = op.id == null ? lead : sections.find((s) => s.id === op.id)?.slideIndices
  if (!indices || indices.length >= total) return null
  const ops: Parameters<typeof runTxn>[1]['ops'] = [...indices]
    .reverse()
    .map((i) => ({ op: 'deleteSlide', target: { slide: i } }))
  if (op.id != null) ops.push({ op: 'removeSection', id: op.id })
  if (!ops.length) return null
  const r = sessionTxn(session, { ops })
  if (!r) return null
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
    sections: getSections(session.opened),
  }
})

ipcMain.handle('slides:move-slide', (e, op: MoveSlideOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const r = sessionTxn(session, {
    ops: [{ op: 'moveSlide', target: { slide: op.fromIndex }, to: op.toIndex }],
  })
  if (!r) return null
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
    sections: getSections(session.opened),
  }
})

ipcMain.handle('slides:move-slides', (e, op: MoveSlidesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const steps = planSlideMoves(session.opened.deck.slides.length, op.slideIndexes, op.insertAt)
  if (!steps.length) return null
  const r = sessionTxn(session, {
    ops: steps.map((st) => ({ op: 'moveSlide' as const, target: { slide: st.from }, to: st.to })),
  })
  if (!r) return null
  markMetaDirty(session)
  return {
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
    sections: getSections(session.opened),
  }
})

ipcMain.handle('slides:move-section', (e, op: MoveSectionOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const sections = sectionShim(e, { op: 'moveSection', id: op.id, dir: op.dir })
  if (!sections) return null
  return {
    slides: buildAllRenderSlides(session.opened, session.fitWidthPx),
    sections,
  }
})

ipcMain.handle('slides:get-notes', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  return session && slide ? getSlideNotes(session.opened.archive, slide.path) : ''
})

ipcMain.handle('slides:set-notes', (e, op: SetNotesOp) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  const r = sessionTxn(session, {
    ops: [{ op: 'setNotes', target: { slide: op.slideIndex }, text: op.text }],
  })
  if (r) markMetaDirty(session)
  return r !== null
})

ipcMain.handle('slides:get-comments', (e, slideIndex: number) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[slideIndex]
  return session && slide ? getSlideComments(session.opened.archive, slide.path) : []
})

ipcMain.handle('slides:add-comment', (e, op: AddCommentOp) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[op.slideIndex]
  if (!session || !slide) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'addComment',
        target: { slide: op.slideIndex },
        author: commentAuthorName(),
        text: op.text,
      },
    ],
  })
  if (!r) return null
  markMetaDirty(session)
  return getSlideComments(session.opened.archive, slide.path)
})

ipcMain.handle('slides:delete-comment', (e, op: DeleteCommentOp) => {
  const session = sessions.get(e.sender.id)
  const slide = session?.opened.deck.slides[op.slideIndex]
  if (!session || !slide) return null
  const r = sessionTxn(session, {
    ops: [
      {
        op: 'deleteComment',
        target: { slide: op.slideIndex },
        authorId: op.authorId,
        idx: op.idx,
      },
    ],
  })
  if (!r) return null
  markMetaDirty(session)
  return getSlideComments(session.opened.archive, slide.path)
})

ipcMain.handle('slides:history-batch-begin', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  beginHistoryBatch(session)
  return true
})

ipcMain.handle('slides:history-batch-end', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return null
  const before = endHistoryBatch(session)
  return before ? registerAiSnapshot(session, before) : null
})

ipcMain.handle('slides:ai-snapshot-restore', (e, id: number) => {
  const session = sessions.get(e.sender.id)
  if (!session || session.masterEdit || session.historyBatch) return null
  if (!restoreAiSnapshot(session, id)) return null
  scheduleDeckBroadcast(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:undo', (e) => {
  const session = sessions.get(e.sender.id)
  // Undo disabled in master view: the masterEdit.slide model cannot roll back with snapshots (v1 trade-off; undoable after exiting)
  if (!session || session.masterEdit) return null
  settleStaleHistoryBatch(session)
  if (session.undoStack.length === 0) return null
  session.redoStack.push(takeSnapshot(session))
  restoreSnapshot(session, session.undoStack.pop()!)
  scheduleHistoryNotify(session)
  scheduleDeckBroadcast(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:redo', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session || session.masterEdit) return null
  settleStaleHistoryBatch(session)
  if (session.redoStack.length === 0) return null
  session.undoStack.push(takeSnapshot(session))
  restoreSnapshot(session, session.redoStack.pop()!)
  scheduleHistoryNotify(session)
  scheduleDeckBroadcast(session)
  return buildAllRenderSlides(session.opened, session.fitWidthPx)
})

ipcMain.handle('slides:is-dirty', (e) => {
  const session = sessions.get(e.sender.id)
  if (!session) return false
  return (
    !!session.metaDirty ||
    session.opened.deck.slides.some(
      (s) => s.structureDirty || s.elements.some((el) => el.dirty || el.dirtyTransform),
    )
  )
})
export function invokeEdit(name: string, ...args: unknown[]): unknown {
  const handler = operations.get(name)
  if (!handler) throw new Error('Unsupported edit operation: ' + name)
  return handler({ sender: { id: 1 } }, ...args)
}
export const supportedEditChannels = [...operations.keys()]
