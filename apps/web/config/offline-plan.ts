// SPDX-License-Identifier: Apache-2.0
/**
 * `offline-plan.json` (docs/spec/shell.md, Install): what the installed web app keeps.
 * `light` is the bytes of the shell's precached files and every editor's files; `files`
 * lists what the full web app adds, each with its bytes on disk: the converter, every
 * OCR language and Remove Background's model with the WebAssembly runtime (`ort/<hash>/`).
 * Written last, after the converter and the heavy files, so it is never precached.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { LIST_FILE, pieceUrls, type FileSizes } from '../../../packages/heavy-files/src/download'
import { glueOf, RUNTIMES } from '../../../packages/heavy-files/src/ort'
import { MODEL_FILE } from '../../../packages/cutout/src/protocol'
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
  { light, ocr, cutout, ort }: { light: string[]; ocr: string; cutout: string; ort: string },
): OfflinePlan {
  const size = (path: string) => statSync(join(outDir, path)).size
  const files: string[] = [
    ...filesUnder(outDir, 'convert').filter(converterFile),
    ...(ocr ? filesUnder(outDir, ocr) : []),
  ]
  // Remove Background: the WebAssembly build, which works everywhere; a device with a
  // GPU fetches the WebGPU runtime on first use, and falls back to this one offline
  const list = (folder: string) =>
    JSON.parse(readFileSync(join(outDir, folder, LIST_FILE), 'utf8')) as FileSizes
  if (cutout && ort && existsSync(join(outDir, cutout, LIST_FILE))) {
    const { script, binary } = RUNTIMES.wasm
    const runtime = list(ort)
    files.push(
      cutout + LIST_FILE,
      ...pieceUrls(cutout, MODEL_FILE, list(cutout)),
      ort + LIST_FILE,
      ort + script,
      ort + glueOf(binary),
      ...pieceUrls(ort, binary, runtime),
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
