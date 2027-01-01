// SPDX-License-Identifier: Apache-2.0
/**
 * `offline-plan.json` (docs/spec/shell.md, Install): what the installed web app keeps.
 * `light` is the bytes of the shell's precached files and every editor's files; `files`
 * lists what the full web app adds, each with its bytes on disk: the converter, every
 * OCR language, Remove Background's and Smart Upscale & Enhance's models with the
 * WebAssembly runtime (`ort/<hash>/`), and their code (`modelCode`), which no editor's list
 * holds: they load on first use.
 * Written last, after the converter and the heavy files, so it is never precached.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { OutputBundle } from 'rollup'
import { chunksFor } from './bundle-files'
import { workerScriptFiles } from './capture-worker-graph'
import { LIST_FILE, pieceUrls, type FileSizes } from '../../../packages/heavy-files/src/download'
import { glueOf, RUNTIMES } from '../../../packages/heavy-files/src/runtimes'
import { MODEL_FILE, UPSCALE_MODEL_FILE } from '../../../packages/cutout/src/folder'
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

/**
 * The modules that reach the models from the app (the image editor's Image menu, Crop flyout
 * and the command they run), each loaded on use: their chunks are in the full copy too, or
 * a control would not open offline. Every file that imports the command is here, and every
 * package module those on the way load on use (the plan's tests).
 */
export const MODEL_ENTRIES = [
  '/packages/cutout/src/',
  '/packages/image-editor/src/editor/menu-rows.ts',
  '/packages/image-editor/src/editor/PopupMenus.svelte',
  // the editor's actions, which run the command through the document command queue
  '/packages/image-editor/src/editor/actions.ts',
  // the loaders the editor fetches while idle, the command's among them
  '/packages/image-editor/src/editor/on-use.ts',
  '/packages/image-editor/src/size/upscale-command.ts',
  // the same on a picture of Design and Slides
  '/packages/image-editor/src/size/upscale-picture.ts',
  // Colorize's command runs on Smart Upscale & Enhance's (hidden until Beta, GLADOFFICE_COLORIZE)
  '/packages/image-editor/src/size/colorize-command.ts',
  '/packages/image-editor/src/agent/upscale.ts',
  // the Crop flyout's press gesture, which opens the flyout with the command
  '/packages/ui/src/press-menu.ts',
  // a PNG or JPEG's decode: the format sniff and the format worker that draws a large one and
  // reads a PNG's Info (that part is in the image editor's own list, imageWorkerParts)
  '/packages/image-editor/src/formats/sniff.ts',
  '/packages/image-editor/src/formats/run.ts',
  // whether a save can keep the 16 bits of a picture that has them, asked as it opens
  '/packages/image-editor/src/formats/deep.ts',
  // an animated PNG's (and WebP's) frames
  '/packages/image-editor/src/animation/decode.ts',
  // the agent's surface, which opens the picture for the AI's Smart Upscale & Enhance
  '/packages/image-editor/src/agent/open.ts',
]

/**
 * The models' code (Remove Background and Smart Upscale & Enhance, `packages/cutout`) and the
 * controls that reach it (`MODEL_ENTRIES`): every chunk holding one of those modules with what
 * it imports, and the models worker its client names (an emitted script); sorted
 */
export function modelCode(bundle: OutputBundle): string[] {
  const files = new Set<string>()
  for (const entry of Object.values(bundle))
    if (
      entry.type === 'chunk' &&
      Object.keys(entry.modules).some((id) => {
        const path = id.replaceAll('\\', '/')
        return MODEL_ENTRIES.some((start) => path.includes(start))
      })
    )
      chunksFor(bundle, entry.fileName, files)
  const code = [...files]
    .map((file) => bundle[file])
    .flatMap((e) => (e?.type === 'chunk' ? [e.code] : []))
  for (const entry of Object.values(bundle))
    if (
      entry.type === 'asset' &&
      /\.m?js$/.test(entry.fileName) &&
      code.some((text) => text.includes(`"${entry.fileName.split('/').pop()}"`))
    )
      for (const file of workerScriptFiles(entry.fileName)) files.add(file)
  return [...files].sort()
}

/**
 * The bundled AAC encoder (docs/spec/video.md, 4 › The bundled AAC encoder), which the Video
 * viewer's Save As, the video export and the Audio and Music M4A load on use where the browser
 * has no AAC encoder: the page's chunk with what it imports, and the emitted files of the
 * Workers' copies, the encoder's own Worker and its WebAssembly, by name; sorted
 */
export function aacCode(
  bundle: OutputBundle,
  workers: {
    /** each Worker chunk's modules, as `worker:<file>` (capture-worker-graph.ts) */
    modules: Record<string, string[]>
    /** each Worker chunk's static imports */
    imports: Record<string, string[]>
    /** each Worker chunk's `import()`s, followed from an M4A writer's chunk only */
    lazy?: Record<string, string[]>
  } = { modules: {}, imports: {} },
): string[] {
  const files = new Set<string>()
  // page modules are absolute, Worker modules relative to the repository
  const has = (list: string[]) => (id: string) =>
    list.some((path) => `/${id.replaceAll('\\', '/')}`.endsWith(path))
  const isAac = has(AAC_MODULES)
  const isWriter = has(M4A_WRITERS)
  for (const entry of Object.values(bundle))
    if (entry.type === 'chunk' && Object.keys(entry.modules).some(isAac))
      chunksFor(bundle, entry.fileName, files)
    else if (entry.type === 'asset' && /(?:^|\/)fdk_aac-[^/]+\.wasm$/.test(entry.fileName))
      files.add(entry.fileName)
  // the Workers' own chunks with those modules, what they import statically, and what an M4A
  // writer loads on use (Music's Mediabunny muxer); never the rest of a Worker's lazy parts
  const pending = Object.entries(workers.modules)
    .filter(([, modules]) => modules.some(isAac))
    .map(([key]) => key.slice('worker:'.length))
  while (pending.length) {
    const file = pending.pop()!
    if (files.has(file)) continue
    files.add(file)
    const key = `worker:${file}`
    pending.push(...(workers.imports[key] ?? []))
    if ((workers.modules[key] ?? []).some(isWriter)) pending.push(...(workers.lazy?.[key] ?? []))
  }
  return [...files].sort()
}

/** the M4A writers, whose own `import()`s an M4A needs (Mediabunny, the encoder) */
const M4A_WRITERS = ['/apps/music/src/aac-encode.ts', '/apps/audio/src/encode/m4a.ts']

/**
 * The modules of the bundled AAC encoder and of the M4A writers that load it, on the page or
 * in a Worker (the Audio editor's encode Worker, Music's, the video export's)
 */
const AAC_MODULES = [
  '/packages/audio-core/src/encoders/aac-fallback.ts',
  '/packages/audio-core/src/encoders/aac-worker.ts',
  '/packages/audio-core/src/encoders/fdk-aac.ts',
  '/packages/audio-core/src/encoders/m4a.ts',
  '/packages/audio-core/src/encoders/mp4-mux.ts',
  '/apps/audio/src/encode/m4a.ts',
  '/apps/music/src/aac-encode.ts',
]

export function writeOfflinePlan(
  outDir: string,
  {
    light,
    ocr,
    cutout,
    ort,
    code = [],
    aac = [],
  }: {
    light: string[]
    ocr: string
    cutout: string
    ort: string
    code?: string[]
    /** the bundled AAC encoder's files (`aacCode`) */
    aac?: string[]
  },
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
    const models = list(cutout)
    files.push(
      cutout + LIST_FILE,
      // Remove Background's model and the image editor's Smart Upscale & Enhance one (2.4 MB;
      // owner, 2026-12-02); the AI fill's 14 MB model stays a download on first use
      ...[MODEL_FILE, UPSCALE_MODEL_FILE].flatMap((name) =>
        models[name] ? pieceUrls(cutout, name, models) : [],
      ),
      ort + LIST_FILE,
      ort + script,
      ort + glueOf(binary),
      ...pieceUrls(ort, binary, runtime),
    )
  }
  // the models' code, where the light copy does not hold it
  const held = new Set(light)
  if (cutout)
    files.push(...code.filter((path) => !held.has(path) && existsSync(join(outDir, path))))
  // the bundled AAC encoder's, likewise
  files.push(
    ...aac.filter(
      (path) => !held.has(path) && !files.includes(path) && existsSync(join(outDir, path)),
    ),
  )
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
