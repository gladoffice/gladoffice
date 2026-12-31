// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The save path, loaded with the first save or recovery copy (in `docs-text`, fetched while
// idle after the open), out of Docs' first open (docs/spec/quality.md, Saves and opens off the page).
import { rtlByStyle, type SaveOptions } from '@gladoffice/docx-engine'
import { pmDocToSavePlanInSteps, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { withSides } from '@gladoffice/docs-core/editor/direction'
import { heldFields } from '@gladoffice/docs-core/editor/convert/field-check'
import { buildInkImages } from '@gladoffice/docs-core/editor/ink'
import { EMPTY_PENDING_NUMBERING, infoToSave } from './doc-state'
import { saveSections } from '@gladoffice/docs-core/editor/section-save'
import { sectionsInText } from '@gladoffice/docs-core/editor/sections-in-text'
import { effectiveSectPr } from './effective-sect-pr'
import { buildDocxOffThread } from './docx-build-off-thread'
import { altChunkNumbering, pruneUnreferencedNumbering } from './numbering-actions'
import { fileLifecycle } from './file-load'
import type { FileActionContext } from './file-actions'

/** Serialize the current editor/document state to .docx bytes; no dialogs, no state changes. */
export async function buildDocBytes(
  ctx: FileActionContext,
  options: {
    embedFonts?: boolean
    recovery?: boolean
    dropControls?: boolean
    signal?: AbortSignal
    left?: string[]
  } = {},
): Promise<Uint8Array | null> {
  const lifecycle = fileLifecycle(ctx.editor)
  const generation = lifecycle.docGeneration
  if (ctx.settleFontSettings) ctx = await ctx.settleFontSettings()
  if (lifecycle.docGeneration !== generation || ctx.editor?.isDestroyed) return null
  const { doc, editor } = ctx
  if (!doc || !editor) return null
  const text = editor.state.doc.attrs.markdownId ? withSides(editor.state.doc) : editor.state.doc
  const pmJson = text.toJSON() as PmNode
  const { yieldToMain } = await import('@gladoffice/platform/yield-to-main')
  const plan = await pmDocToSavePlanInSteps(
    pmJson,
    doc.parsed.blocks,
    doc.parsed.extras.elements,
    ctx.comments,
    rtlByStyle(doc.parsed),
    yieldToMain,
    undefined,
    options.dropControls,
  )
  // Ink must be passed whenever any annotation exists (not only when
  // dirty): a regenerated anchor paragraph loses its ink run, and the
  // engine re-injects the full layer from this list.
  const hasInk = ctx.inkAnnotations.length > 0
  if (hasInk) await yieldToMain()
  const inks =
    ctx.inksDirty || hasInk
      ? buildInkImages(ctx.inkAnnotations, plan.saveBlockIndexByDocx)
      : undefined
  if (hasInk) await yieldToMain()
  // the last section's page setup goes in the options below
  const { saveBlocks, options: sectionOptions } = saveSections(
    sectionsInText(text, ctx.sections, doc.parsed),
    { edits: ctx.sectionHfEdits, links: ctx.hfLinks },
    plan,
    doc.parsed.blocks,
    (section) => effectiveSectPr(ctx, section),
  )
  const saveOptions: SaveOptions = {
    section: ctx.sectionDirty && ctx.section ? ctx.section : undefined,
    pgNumType: ctx.pgNumEdit ?? undefined,
    ...sectionOptions,
    numbering:
      ctx.numberingDirty || plan.materializedNumIds?.length
        ? altChunkNumbering(
            ctx.numberingDirty
              ? pruneUnreferencedNumbering(ctx.pendingNumbering, pmJson)
              : EMPTY_PENDING_NUMBERING,
            doc.parsed.numbering,
            plan.materializedNumIds ?? [],
          )
        : undefined,
    defaultFonts: ctx.defaultFonts,
    styleUpserts:
      Object.keys(ctx.styleUpserts).length > 0 ? Object.values(ctx.styleUpserts) : undefined,
    pageColor: ctx.pageColorDirty ? ctx.pageColor : undefined,
    titlePg: ctx.titlePgDirty ? ctx.titlePg : undefined,
    evenAndOddHeaders: ctx.evenOddHfDirty ? ctx.evenOddHf : undefined,
    mirrorMargins: ctx.mirrorMarginsDirty ? ctx.mirrorMargins : undefined,
    comments: plan.comments ?? (ctx.commentsDirty ? ctx.comments : undefined),
    protection: ctx.protectionDirty ? ctx.protection : undefined,
    writeProtection: ctx.writeProtectionDirty ? ctx.writeProtection : undefined,
    removePersonalInfo: ctx.removePersonalInfoDirty ? ctx.removePersonalInfo : undefined,
    inks,
    watermark: ctx.watermarkDirty
      ? (ctx.watermarkPicture ??
        (ctx.watermark ? { text: ctx.watermark, ...(ctx.watermarkStyle ?? {}) } : null))
      : undefined,
    footnotes: ctx.notesDirty ? ctx.footnotes : undefined,
    endnotes: ctx.notesDirty ? ctx.endnotes : undefined,
    sources: ctx.sourcesDirty ? ctx.sources : undefined,
    themeFonts: ctx.themeFontsDirty && ctx.themeFonts ? ctx.themeFonts : undefined,
    themeColors: ctx.themeColorsDirty && ctx.themeColors ? ctx.themeColors : undefined,
  }
  const { bytes, fontEmbedding } = await buildDocxOffThread(
    {
      parsed: doc.parsed,
      saveBlocks,
      options: saveOptions,
      pmJson,
      heldFields: heldFields(pmJson, saveOptions),
      chartPatches: plan.chartPatches,
      docInfo: infoToSave(ctx),
      recovery: options.recovery,
    },
    options.signal,
  )
  if (options.embedFonts === false) return bytes
  const chosen = ctx.fontEmbedding ?? null
  if (fontEmbedding && !(chosen ?? fontEmbedding.setting).embed && !fontEmbedding.stored.length)
    return bytes
  // the fonts the document's setting embeds (docs/spec/font-embedding.md, 5)
  const { applyDocsFontEmbedding } = await import('./font-embed-save')
  const saved = await applyDocsFontEmbedding(bytes, doc.parsed, chosen, fontEmbedding)
  options.left?.push(...saved.kept.map(({ family }) => family))
  return saved.bytes
}
