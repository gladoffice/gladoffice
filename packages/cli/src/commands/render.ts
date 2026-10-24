// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { flagBool, flagString } from '../args'
import { assertAllowed, resolveInput, writeOutput } from '../fs'
import { contactSheet } from '../formats/png'
import { outputDirectory, parseScale, RENDERABLE, renderToPngs } from '../formats/render'
import type { CommandDef } from '../registry'
import { PNG } from 'pngjs'
import { withRulers } from '../../../platform/src/rulers'
import { CliError, EXIT, type CommandResult } from '../result'

const DEFAULT_GRID_COLS = 4
const DEFAULT_TILE_PX = 320

export const renderCommand: CommandDef = {
  name: 'render',
  summary:
    'One PNG per page of a PDF, rasterized with PDFium: the picture an agent looks at to check a page. Word, Excel and PowerPoint files cannot be rendered outside the GladOffice app.',
  usage:
    'render <file.pdf> --out <dir> [--page n] [--scale n] [--grid [--cols n] [--tile px]] [--rulers [--ruler-grid]]',
  options: [
    { name: 'out', value: 'dir', description: 'directory for the PNGs (<stem>-NN.png; required)' },
    { name: 'page', value: 'n', description: 'only this 1-based page (default: every page)' },
    {
      name: 'scale',
      value: 'n',
      description: 'pixels per PDF point, 0 < n <= 4 (default 1 = 72 dpi; 2 = 144 dpi)',
    },
    {
      name: 'grid',
      description:
        'also write <stem>-grid.png: every rendered page downscaled onto one contact sheet',
    },
    {
      name: 'cols',
      value: 'n',
      description: `--grid: tiles per row (default ${DEFAULT_GRID_COLS})`,
    },
    { name: 'tile', value: 'px', description: `--grid: tile width (default ${DEFAULT_TILE_PX})` },
    {
      name: 'rulers',
      description:
        'draw coordinate rulers in PDF points along the top and left of each PNG (the MCP tool draws them by default)',
    },
    { name: 'ruler-grid', description: '--rulers: also a faint grid on the major ticks' },
  ],
  async run(args, ctx) {
    const path = resolveInput(args.positionals[0], ctx)
    const outDir = outputDirectory(flagString(args, 'out'), ctx)
    const files = await renderToPngs(path, ctx, {
      outDir,
      scale: parseScale(flagString(args, 'scale')),
      only: pageIndex(flagString(args, 'page')),
      range: { flag: 'page', oneBased: true },
      log: ctx.log,
    })
    const scale = parseScale(flagString(args, 'scale'))
    let bands: { top: number; left: number } | undefined
    if (flagBool(args, 'rulers'))
      for (const f of files) {
        const ruled = addRulers(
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
      formats: RENDERABLE,
      via: 'pdfium',
    }
    if (bands) detail.rulers = { unit: 'pt', grid: flagBool(args, 'ruler-grid'), ...bands }
    if (flagBool(args, 'grid')) {
      const sheet = contactSheet(
        files.map((f) => ({ page: f.page + 1, png: readFileSync(f.path) })),
        positive(flagString(args, 'cols'), DEFAULT_GRID_COLS, 'cols'),
        positive(flagString(args, 'tile'), DEFAULT_TILE_PX, 'tile'),
      )
      const out = assertAllowed(join(outDir, `${stem}-grid.png`), ctx.env, 'write')
      writeOutput(out, sheet.png)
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
    }
    return result
  },
}

/** The PNG at `path` again with rulers in points (`scale` px a point; Render, Rulers). */
function addRulers(path: string, scale: number, grid: boolean) {
  const png = PNG.sync.read(readFileSync(path))
  const ruled = withRulers(png, {
    pageWidth: png.width / scale,
    pageHeight: png.height / scale,
    grid,
  })
  const out = new PNG({ width: ruled.width, height: ruled.height })
  out.data = Buffer.from(ruled.data.buffer, ruled.data.byteOffset, ruled.data.byteLength)
  writeOutput(path, PNG.sync.write(out))
  return ruled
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
