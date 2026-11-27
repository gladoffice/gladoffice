// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The system OCR as a pdf2docx OcrEngine, for the CLI's PDF conversions: the helper binaries
 * built from packages/pdf2docx/ocr-helper (macOS Vision: vision-ocr.swift;
 * Windows.Media.Ocr: win-ocr.cs) speak one protocol, a page PNG on stdin and JSON lines with
 * normalized bottom-left boxes and a paper-tone share on stdout. From pdf2docx's
 * src/ocr-vision.ts, which its package does not export; the CLI is its only Node user.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { OcrEngine, OcrLine } from '@gladoffice/pdf2docx'

/** helper output caps: a page render is a few MB, JSON a few hundred KB */
const HELPER_MAX_BUFFER = 64 * 1024 * 1024
const HELPER_TIMEOUT_MS = 30_000

type Box = [number, number, number, number]
interface HelperLine {
  t: string
  c: number
  b: Box
  chars?: { t: string; b: Box }[]
}

const toRect = (b: Box): OcrLine['box'] => ({ x0: b[0], y0: b[1], x1: b[2], y1: b[3] })

/**
 * The helper at `helperPath` as an engine on macOS and Windows; null elsewhere or when the
 * binary is missing (scanned pages then keep their bitmap). A page the helper cannot read
 * (it exits non-zero, for example with no recognizer language installed) is no result.
 */
export function systemOcrEngine(helperPath: string): OcrEngine | null {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return null
  if (!existsSync(helperPath)) return null
  return (png) => {
    const res = spawnSync(helperPath, [], {
      input: png,
      maxBuffer: HELPER_MAX_BUFFER,
      timeout: HELPER_TIMEOUT_MS,
    })
    if (res.status !== 0 || res.stdout == null) return null
    let parsed: { lines?: HelperLine[]; paper?: number }
    try {
      // .NET Framework consoles can prepend a UTF-8 BOM
      parsed = JSON.parse(res.stdout.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      return null
    }
    if (!Array.isArray(parsed.lines)) return null
    return {
      lines: parsed.lines.map((l) => ({
        text: l.t,
        confidence: l.c,
        box: toRect(l.b),
        ...(l.chars ? { chars: l.chars.map((c) => ({ text: c.t, box: toRect(c.b) })) } : {}),
      })),
      ...(typeof parsed.paper === 'number' ? { paperShare: parsed.paper } : {}),
    }
  }
}
