// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { flagBool, flagString } from '../args'
import { assertAllowed, resolveInput, writeChecked } from '../fs'
import { contactSheet } from '../formats/png'
import {
  OFFICE_RENDERABLE,
  outputDirectory,
  parseScale,
  RENDERABLE,
  renderToPngs,
} from '../formats/render'
import { DESIGN_RENDERABLE, renderDesignToPngs } from '../formats/design-render'
import { missingFontWarning } from '../formats/design-fonts'
import type { CommandDef } from '../registry'
import { PNG } from 'pngjs'
import { withRulers } from '@gladoffice/platform/rulers'
import { CliError, EXIT, type CommandResult } from '../result'
import { DEFAULT_GRID_COLS, DEFAULT_TILE_PX } from './render'

export const run: CommandDef['run'] = async (args, ctx) => {
  const path = resolveInput(args.positionals[0], ctx)
  const outDir = outputDirectory(flagString(args, 'out'), ctx)
  const design = DESIGN_RENDERABLE.includes(extname(path).slice(1).toLowerCase())
  const options = {
    outDir,
    scale: parseScale(flagString(args, 'scale')),
    only: pageIndex(flagString(args, 'page')),
    range: { flag: 'page', oneBased: true },
    ...timeFlag(flagString(args, 'time'), design),
    log: ctx.log,
  }
  const drawn = design ? await renderDesignToPngs(path, ctx, options) : undefined
  const files = drawn ? drawn.files : await renderToPngs(path, ctx, options)
  const scale = parseScale(flagString(args, 'scale'))
  let bands: { top: number; left: number } | undefined
  if (flagBool(args, 'rulers'))
    for (const f of files) {
      const ruled = await addRulers(
        assertAllowed(f.path, ctx.env, 'write'),
        scale,
        flagBool(args, 'ruler-grid'),
      )
      f.width = ruled.width
      f.height = ruled.height
      bands = { top: ruled.offsetY, left: ruled.offsetX }
    }
  const stem = basename(path, extname(path))
  const detail: Record<string, unknown> = {
    files: files.map((f) => ({ ...f, page: f.page + 1 })),
    formats: [...RENDERABLE, ...OFFICE_RENDERABLE, ...DESIGN_RENDERABLE],
    // a Word or Excel file: its editor's PDF in the browser, then PDFium
    via:
      design || OFFICE_RENDERABLE.includes(extname(path).slice(1).toLowerCase())
        ? 'browser'
        : 'pdfium',
    ...(drawn ? { fonts: drawn.fonts } : {}),
  }
  const fontWarning = drawn && missingFontWarning(drawn.fonts)
  if (bands)
    detail.rulers = { unit: design ? 'px' : 'pt', grid: flagBool(args, 'ruler-grid'), ...bands }
  if (flagBool(args, 'grid')) {
    const sheet = contactSheet(
      files.map((f) => ({ page: f.page + 1, png: readFileSync(f.path) })),
      positive(flagString(args, 'cols'), DEFAULT_GRID_COLS, 'cols'),
      positive(flagString(args, 'tile'), DEFAULT_TILE_PX, 'tile'),
    )
    const out = assertAllowed(join(outDir, `${stem}-grid.png`), ctx.env, 'write')
    await writeChecked(out, sheet.png)
    detail.grid = {
      path: out,
      width: sheet.width,
      height: sheet.height,
      cols: sheet.cols,
      rows: sheet.rows,
      tiles: sheet.tiles,
    }
  }
  const result: CommandResult = {
    summary: `rendered ${files.length} page(s) of ${basename(path)} to ${outDir}${flagBool(args, 'grid') ? ' plus a contact sheet' : ''}`,
    outputPath: outDir,
    detail,
    ...(fontWarning ? { warnings: [fontWarning] } : {}),
  }
  return result
}

/** The PNG at `path` again with rulers in points (`scale` px a point; Render, Rulers). */
async function addRulers(path: string, scale: number, grid: boolean) {
  const png = PNG.sync.read(readFileSync(path))
  const ruled = withRulers(png, {
    pageWidth: png.width / scale,
    pageHeight: png.height / scale,
    grid,
  })
  const out = new PNG({ width: ruled.width, height: ruled.height })
  out.data = Buffer.from(ruled.data.buffer, ruled.data.byteOffset, ruled.data.byteLength)
  await writeChecked(path, PNG.sync.write(out))
  return ruled
}

/** `--time <ms>`: a .glad's frame at that moment (docs/spec/video.md, 6) */
function timeFlag(raw: string | undefined, design: boolean): { time?: number } {
  if (raw === undefined) return {}
  const time = Number(raw)
  if (!design || !Number.isFinite(time) || time < 0)
    throw new CliError(
      EXIT.usage,
      design ? '--time is ms, 0 or more' : '--time takes a .glad design or video',
      undefined,
      { reason: 'invalid_argument' },
    )
  return { time }
}

function pageIndex(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) {
    throw new CliError(EXIT.usage, '--page must be 1 or more', undefined, {
      reason: 'invalid_argument',
    })
  }
  return n - 1
}

function positive(raw: string | undefined, fallback: number, flag: string): number {
  if (raw === undefined) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 1) {
    throw new CliError(EXIT.usage, `--${flag} must be a whole number of 1 or more`, undefined, {
      reason: 'invalid_argument',
    })
  }
  return n
}
