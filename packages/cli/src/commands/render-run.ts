// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { flagBool, flagString } from '../args'
import { assertAllowed, extension, resolveInput, writeChecked } from '../fs'
import { contactSheet } from '../formats/png'
import { withOfficePassword } from '../formats/docx-password'
import {
  OFFICE_RENDERABLE,
  outputDirectory,
  parseScale,
  RENDERABLE,
  renderToPngs,
} from '../formats/render'
import { DESIGN_RENDERABLE, renderDesignToPngs } from '../formats/design-render'
import { missingFontWarning } from '../formats/design-fonts'
import { markupFlag } from '../exports/office-routes'
import type { CommandDef } from '../registry'
import { PNG } from 'pngjs'
import { withRulers } from '@gladoffice/platform/rulers'
import { CliError, EXIT, type CommandResult } from '../result'
import { DEFAULT_GRID_COLS, DEFAULT_TILE_PX } from './render'

export const run: CommandDef['run'] = async (args, ctx) => {
  const path = resolveInput(args.positionals[0], ctx)
  const outDir = outputDirectory(flagString(args, 'out'), ctx)
  const design = DESIGN_RENDERABLE.includes(extension(path))
  // page numbers follow the file's read tool (agent-editors.md, Render): design_read and
  // slides_read count from 0, pdf_read from 1
  const base = design ? 0 : 1
  const options = {
    ...markupFlag(args, extension(path)),
    outDir,
    scale: parseScale(flagString(args, 'scale')),
    only: pageIndex(flagString(args, 'page'), base),
    range: { flag: 'page', oneBased: base === 1 },
    ...timeFlag(flagString(args, 'time'), design),
    ...framesFlag(args, design),
    ...transitionsFlag(args),
    ...(flagBool(args, 'run-code') ? { runCode: true } : {}),
    log: ctx.log,
  }
  const unlocked = <T>(draw: () => Promise<T>) =>
    withOfficePassword(path, flagString(args, 'password'), draw)
  const drawn = design ? await unlocked(() => renderDesignToPngs(path, ctx, options)) : undefined
  const files = drawn ? drawn.files : await unlocked(() => renderToPngs(path, ctx, options))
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
    files: files.map((f) => ({ ...f, page: f.page + base })),
    formats: [...RENDERABLE, ...OFFICE_RENDERABLE, ...DESIGN_RENDERABLE],
    // a Word or Excel file: its editor's PDF in the browser, then PDFium
    via: design || OFFICE_RENDERABLE.includes(extension(path)) ? 'browser' : 'pdfium',
    ...(drawn ? { fonts: drawn.fonts } : {}),
  }
  const fontWarning = drawn && missingFontWarning(drawn.fonts)
  if (bands)
    detail.rulers = { unit: design ? 'px' : 'pt', grid: flagBool(args, 'ruler-grid'), ...bands }
  // frames over time come as a sheet labelled with their times (docs/spec/video.md, 6)
  const frames = 'frames' in options ? options.frames : undefined
  if (flagBool(args, 'grid') || frames) {
    const sheet = contactSheet(
      files.map((f) => ({
        page: f.page + base,
        png: readFileSync(f.path),
        ...(frames ? { label: seconds(f.at ?? 0) } : {}),
      })),
      frames && !('every' in frames)
        ? files.length
        : positive(flagString(args, 'cols'), DEFAULT_GRID_COLS, 'cols'),
      positive(flagString(args, 'tile'), DEFAULT_TILE_PX, 'tile'),
    )
    const kind = frames ? ('every' in frames ? 'every' : 'strip') : 'grid'
    const out = assertAllowed(join(outDir, `${stem}-${kind}.png`), ctx.env, 'write')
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
    summary: `rendered ${files.length} ${frames ? 'frame' : 'page'}(s) of ${basename(path)} to ${outDir}${flagBool(args, 'grid') || frames ? ' plus a contact sheet' : ''}`,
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

/**
 * `--every <ms>` or `--around <ms> [--step] [--span]`: a .glad's frames over time
 * (docs/spec/video.md, 6, Frames over time); refused with each other and with --time
 */
function framesFlag(
  args: Parameters<CommandDef['run']>[0],
  design: boolean,
): { frames?: { every: number } | { around: number; step: number; span: number } } {
  const every = flagString(args, 'every')
  const around = flagString(args, 'around')
  if (every === undefined && around === undefined) return {}
  const ms = (raw: string | undefined, flag: string, fallback: number, min: number) => {
    const n = raw === undefined ? fallback : Number(raw)
    if (!Number.isFinite(n) || n < min)
      throw new CliError(EXIT.usage, `--${flag} is ms, ${min} or more`, undefined, {
        reason: 'invalid_argument',
      })
    return n
  }
  const given = [every, around, flagString(args, 'time')].filter((v) => v !== undefined)
  if (!design || given.length > 1)
    throw new CliError(
      EXIT.usage,
      design
        ? '--every, --around and --time exclude each other'
        : '--every and --around take a .glad video',
      undefined,
      { reason: 'invalid_argument' },
    )
  if (every !== undefined) return { frames: { every: ms(every, 'every', 0, 1) } }
  return {
    frames: {
      around: ms(around, 'around', 0, 0),
      step: ms(flagString(args, 'step'), 'step', 100, 1),
      span: ms(flagString(args, 'span'), 'span', 600, 0),
    },
  }
}

/** `--transitions`: a video's frames inside a transition draw it (docs/spec/video.md, 6) */
function transitionsFlag(args: Parameters<CommandDef['run']>[0]): { transitions?: true } {
  if (!flagBool(args, 'transitions')) return {}
  const timed = ['time', 'every', 'around'].some((f) => flagString(args, f) !== undefined)
  if (!timed || flagString(args, 'page') !== undefined)
    throw new CliError(
      EXIT.usage,
      "--transitions draws frames on a video's clock: give --time, --every or --around, without --page",
      undefined,
      { reason: 'invalid_argument' },
    )
  return { transitions: true }
}

/** ms as seconds for a label: 2.6, 0, 12.25 */
const seconds = (ms: number) => String(Math.round(ms / 10) / 100)

/** `--page` as a 0-based index, from the file's own base */
function pageIndex(raw: string | undefined, base: 0 | 1): number | undefined {
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isInteger(n) || n < base) {
    throw new CliError(
      EXIT.usage,
      `--page must be ${base} or more (${base ? '1-based for this file' : '0-based for a .pptx or .glad'})`,
      undefined,
      { reason: 'invalid_argument' },
    )
  }
  return n - base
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
