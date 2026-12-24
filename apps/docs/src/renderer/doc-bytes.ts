// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The save path, loaded with the first save or recovery copy (in `docs-text`, fetched while
// idle after the open), out of Docs' first open (docs/spec/quality.md, Saves and opens off the page).
import {
  applyPageNumType,
  applySectionSettings,
  applyTitlePg,
  applySectionStartType,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import { pmDocToSavePlanInSteps, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { buildInkImages } from '@gladoffice/docs-core/editor/ink'
import { EMPTY_PENDING_NUMBERING, infoToSave } from './doc-state'
import { hfSaveOptions } from './hf-sections'
import { buildDocxOffThread } from './docx-build-off-thread'
import { altChunkNumbering, pruneUnreferencedNumbering } from './numbering-actions'
import { applySectPrRewrites, type SectPrRewrite } from './sectpr-rewrite'
import { fileLifecycle } from './file-load'
import { equalStoreValue } from './ai/document-stores'
import type { FileActionContext } from './file-actions'

/** The list the save writes; none when it is the opened file's, whose part then stays as it was. */
const changedList = <T>(list: T[], opened: T[]) =>
  equalStoreValue(list, opened) ? undefined : list

/** Serialize the current editor/document state to .docx bytes; no dialogs, no state changes. */
export async function buildDocBytes(
  ctx: FileActionContext,
  options: { embedFonts?: boolean; recovery?: boolean; signal?: AbortSignal } = {},
): Promise<Uint8Array | null> {
  const lifecycle = fileLifecycle(ctx.editor)
  const generation = lifecycle.docGeneration
  if (ctx.settleFontSettings) ctx = await ctx.settleFontSettings()
  if (lifecycle.docGeneration !== generation || ctx.editor?.isDestroyed) return null
  const { doc, editor } = ctx
  if (!doc || !editor) return null
  const pmJson = editor.getJSON() as PmNode
  const { yieldToMain } = await import('@gladoffice/platform/yield-to-main')
  const plan = await pmDocToSavePlanInSteps(
    pmJson,
    doc.parsed.blocks,
    doc.parsed.extras.elements,
    yieldToMain,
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
  // page-setup edits for non-final sections: rewrite the sectPr inside their section-break paragraphs (the final section uses options.section)
  let saveBlocks = plan.saveBlocks
  const dirtySectionIdxs = [...new Set([...ctx.sectionsDirty, ...ctx.pgNumDirtySections])]
  if (dirtySectionIdxs.length > 0) {
    const rewrites = new Map<number, SectPrRewrite>()
    for (const si of dirtySectionIdxs) {
      const sec = ctx.sections[si]
      if (!sec || si === ctx.sections.length - 1) continue
      const blk = doc.parsed.blocks.find((b) => b.docxIndex === sec.lastBlockIndex)
      if (!blk?.originalXml || !sec.sectPrXml) continue
      let sectPr = applySectionSettings(sec.sectPrXml, sec.settings)
      sectPr = applySectionStartType(sectPr, sec.startType)
      sectPr = applyTitlePg(sectPr, sec.titlePg)
      // touch w:pgNumType only when the page-number format was edited (avoids dropping unmodeled attrs like chapStyle)
      if (ctx.pgNumDirtySections.includes(si)) {
        sectPr = applyPageNumType(sectPr, sec.pageNumberFmt, sec.pageNumberStart)
      }
      rewrites.set(sec.lastBlockIndex, {
        from: sec.sectPrXml,
        to: sectPr,
        originalXml: blk.originalXml,
      })
    }
    saveBlocks = applySectPrRewrites(saveBlocks, plan.saveBlockIndexByDocx, rewrites)
  }
  const hfOptions = hfSaveOptions({
    sections: ctx.sections,
    edits: ctx.sectionHfEdits,
    links: ctx.hfLinks,
  })
  const saveOptions: SaveOptions = {
    section: ctx.sectionDirty && ctx.section ? ctx.section : undefined,
    sectionStartType: ctx.trailingStartType ?? undefined,
    pgNumType: ctx.pgNumEdit ?? undefined,
    ...hfOptions,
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
    comments: changedList(ctx.comments, doc.parsed.comments),
    protection: ctx.protectionDirty ? ctx.protection : undefined,
    writeProtection: ctx.writeProtectionDirty ? ctx.writeProtection : undefined,
    removePersonalInfo: ctx.removePersonalInfoDirty ? ctx.removePersonalInfo : undefined,
    inks,
    watermark: ctx.watermarkDirty
      ? (ctx.watermarkPicture ??
        (ctx.watermark ? { text: ctx.watermark, ...(ctx.watermarkStyle ?? {}) } : null))
      : undefined,
    footnotes: changedList(ctx.footnotes, doc.parsed.footnotes),
    endnotes: changedList(ctx.endnotes, doc.parsed.endnotes),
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
  return (await applyDocsFontEmbedding(bytes, doc.parsed, chosen, fontEmbedding)).bytes
}
