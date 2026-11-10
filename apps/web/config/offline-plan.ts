// SPDX-License-Identifier: Apache-2.0
/**
 * `offline-plan.json` (docs/spec/shell.md, Install): what the installed web app keeps.
 * `light` is the bytes of the shell's precached files and every editor's files; `files`
 * lists what the full web app adds, each with its bytes on disk: the converter, every
 * OCR language and Remove Background's model with its WebAssembly runtime. Written last,
 * after the converter and the cut-out files, so it is never precached.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  LIST_FILE,
  MODEL_FILE,
  pieceUrls,
  RUNTIMES,
  type FileSizes,
} from '../../../packages/cutout/src/protocol'
import type { OfflinePlan } from '../src/install-offer'

/** every file under `dir`, sorted, as paths relative to `root` with `/` */
function filesUnder(root: string, dir: string): string[] {
  const start = join(root, dir)
  if (!existsSync(start)) return []
  const out: string[] = []
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) walk(path)
      else out.push(relative(root, path).replaceAll('\\', '/'))
    }
  }
  walk(start)
  return out.sort()
}

/** the converter files a page asks for: not its licences, notes or patches */
const converterFile = (path: string) =>
  !/\/patches\//.test(path) &&
  !/\.(?:txt|md)$/i.test(path) &&
  !/\/(?:LICENSE|NOTICE|COPYING|SOURCE)[^/]*$/i.test(path)

export function writeOfflinePlan(
  outDir: string,
  { light, ocr, cutout }: { light: string[]; ocr: string; cutout: string },
): OfflinePlan {
  const size = (path: string) => statSync(join(outDir, path)).size
  const files: string[] = [
    ...filesUnder(outDir, 'convert').filter(converterFile),
    ...(ocr ? filesUnder(outDir, ocr) : []),
  ]
  // Remove Background: the WebAssembly build, which works everywhere; a device with a
  // GPU fetches the WebGPU runtime on first use, and falls back to this one offline
  if (cutout && existsSync(join(outDir, cutout, LIST_FILE))) {
    const sizes = JSON.parse(readFileSync(join(outDir, cutout, LIST_FILE), 'utf8')) as FileSizes
    const { script, binary } = RUNTIMES.wasm
    files.push(
      cutout + LIST_FILE,
      ...pieceUrls(cutout, MODEL_FILE, sizes),
      cutout + script,
      cutout + binary.replace(/\.wasm$/, '.mjs'),
      ...pieceUrls(cutout, binary, sizes),
    )
  }
  const plan: OfflinePlan = {
    light: [...new Set(light)].reduce(
      (sum, path) => sum + (existsSync(join(outDir, path)) ? size(path) : 0),
      0,
    ),
    files: files.map((path) => ({ path, bytes: size(path) })),
  }
  writeFileSync(join(outDir, 'offline-plan.json'), `${JSON.stringify(plan)}\n`)
  return plan
}
