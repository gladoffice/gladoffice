// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Install: the files the full web app keeps for offline use.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, afterAll } from 'vitest'
import { MODEL_ENTRIES, aacCode, modelCode, writeOfflinePlan } from '../config/offline-plan'
import { workerStaticImports } from '../config/capture-worker-graph'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function file(root: string, path: string, bytes: number) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), Buffer.alloc(bytes, 1))
}

describe('offline plan', () => {
  it("the offline plan lists the converter, every OCR language and the cut-out's WebAssembly build with their sizes", () => {
    const out = tempDir('gladoffice-offline-plan-')
    // the shell and the editors' files: the light size
    file(out, 'index.html', 100)
    file(out, 'assets/shell.js', 200)
    file(out, 'assets/docs.js', 300)
    // the converter
    file(out, 'convert/manifest.json', 10)
    file(out, 'convert/writer.0123/wasm.0.aaaa.gz', 1000)
    file(out, 'convert/writer.0123/parts.json', 20)
    file(out, 'convert/writer.0123/runner.html', 30)
    file(out, 'convert/writer.0123/LICENSE.txt', 40)
    file(out, 'convert/writer.0123/patches/one.patch', 50)
    // OCR: every language
    file(out, 'pdf/tessdata/f00d/eng.traineddata.gz', 500)
    file(out, 'pdf/tessdata/f00d/deu.traineddata.gz', 400)
    // Remove Background: its model, and the shared runtime's WebAssembly build only
    const model = { 'u2netp_fp16.onnx': [60] }
    const runtime = {
      'ort.wasm.min.mjs': [7],
      'ort-wasm-simd-threaded.wasm': [20, 5],
      'ort-wasm-simd-threaded.mjs': [3],
      'ort.webgpu.min.mjs': [8],
      'ort-wasm-simd-threaded.asyncify.wasm': [90],
      'ort-wasm-simd-threaded.asyncify.mjs': [4],
    }
    file(out, 'cutout/c0ffee/u2netp_fp16.onnx', 60)
    writeFileSync(join(out, 'cutout/c0ffee/files.json'), JSON.stringify(model))
    file(out, 'ort/beef/ort.wasm.min.mjs', 7)
    file(out, 'ort/beef/ort-wasm-simd-threaded.0.wasm', 20)
    file(out, 'ort/beef/ort-wasm-simd-threaded.1.wasm', 5)
    file(out, 'ort/beef/ort-wasm-simd-threaded.mjs', 3)
    file(out, 'ort/beef/ort.webgpu.min.mjs', 8)
    file(out, 'ort/beef/ort-wasm-simd-threaded.asyncify.wasm', 90)
    file(out, 'ort/beef/ort-wasm-simd-threaded.asyncify.mjs', 4)
    writeFileSync(join(out, 'ort/beef/files.json'), JSON.stringify(runtime))

    const plan = writeOfflinePlan(out, {
      light: ['index.html', 'assets/shell.js', 'assets/docs.js', 'assets/shell.js'],
      ocr: 'pdf/tessdata/f00d/',
      cutout: 'cutout/c0ffee/',
      ort: 'ort/beef/',
    })
    expect(JSON.parse(readFileSync(join(out, 'offline-plan.json'), 'utf8'))).toEqual(plan)
    expect(plan.light).toBe(600)
    expect(plan.files).toEqual([
      { path: 'convert/manifest.json', bytes: 10 },
      { path: 'convert/writer.0123/parts.json', bytes: 20 },
      { path: 'convert/writer.0123/runner.html', bytes: 30 },
      { path: 'convert/writer.0123/wasm.0.aaaa.gz', bytes: 1000 },
      { path: 'pdf/tessdata/f00d/deu.traineddata.gz', bytes: 400 },
      { path: 'pdf/tessdata/f00d/eng.traineddata.gz', bytes: 500 },
      { path: 'cutout/c0ffee/files.json', bytes: JSON.stringify(model).length },
      { path: 'cutout/c0ffee/u2netp_fp16.onnx', bytes: 60 },
      { path: 'ort/beef/files.json', bytes: JSON.stringify(runtime).length },
      { path: 'ort/beef/ort.wasm.min.mjs', bytes: 7 },
      { path: 'ort/beef/ort-wasm-simd-threaded.mjs', bytes: 3 },
      { path: 'ort/beef/ort-wasm-simd-threaded.0.wasm', bytes: 20 },
      { path: 'ort/beef/ort-wasm-simd-threaded.1.wasm', bytes: 5 },
    ])

    // without a converter in the build, the plan has none
    const bare = tempDir('gladoffice-offline-plan-')
    file(bare, 'pdf/tessdata/f00d/eng.traineddata.gz', 500)
    expect(
      writeOfflinePlan(bare, { light: [], ocr: 'pdf/tessdata/f00d/', cutout: '', ort: '' }).files,
    ).toEqual([{ path: 'pdf/tessdata/f00d/eng.traineddata.gz', bytes: 500 }])
  })

  it('the full web app keeps the upscale model', () => {
    // docs/spec/image-editor.md, Smart Upscale & Enhance: beside Remove Background's model,
    // never the AI fill's (14 MB, on first use only)
    const out = tempDir('gladoffice-offline-plan-')
    const models = {
      'u2netp_fp16.onnx': [60],
      'realesr-general-x4v3_fp16.onnx': [70],
      'migan_pipeline_fp16.onnx': [140],
    }
    for (const [name, [bytes]] of Object.entries(models)) file(out, `cutout/c0ffee/${name}`, bytes!)
    writeFileSync(join(out, 'cutout/c0ffee/files.json'), JSON.stringify(models))
    file(out, 'ort/beef/ort.wasm.min.mjs', 7)
    file(out, 'ort/beef/ort-wasm-simd-threaded.wasm', 20)
    file(out, 'ort/beef/ort-wasm-simd-threaded.mjs', 3)
    writeFileSync(
      join(out, 'ort/beef/files.json'),
      JSON.stringify({
        'ort.wasm.min.mjs': [7],
        'ort-wasm-simd-threaded.wasm': [20],
        'ort-wasm-simd-threaded.mjs': [3],
      }),
    )
    const paths = writeOfflinePlan(out, {
      light: [],
      ocr: '',
      cutout: 'cutout/c0ffee/',
      ort: 'ort/beef/',
    }).files.map((f) => f.path)
    expect(paths).toContain('cutout/c0ffee/u2netp_fp16.onnx')
    expect(paths).toContain('cutout/c0ffee/realesr-general-x4v3_fp16.onnx')
    expect(paths).not.toContain('cutout/c0ffee/migan_pipeline_fp16.onnx')
  })

  it('the full web app keeps the bundled AAC encoder: its code, its Worker and its WebAssembly', () => {
    // docs/spec/video.md, 4 › The bundled AAC encoder: loaded on use by the Video viewer's
    // Save As, the video export and the Audio and Music M4A, on the page and in their Workers
    const chunk = (fileName: string, modules: string[], imports: string[] = []) => ({
      type: 'chunk' as const,
      fileName,
      modules: Object.fromEntries(modules.map((id) => [id, {}])),
      imports,
      code: '',
    })
    const asset = (fileName: string) => ({ type: 'asset' as const, fileName })
    const bundle = {
      'assets/viewer.js': chunk('assets/viewer.js', ['/repo/packages/viewer-video/src/encode.ts']),
      'assets/aac-fallback-a1.js': chunk(
        'assets/aac-fallback-a1.js',
        ['/repo/packages/audio-core/src/encoders/aac-fallback.ts'],
        ['assets/mediabunny.js'],
      ),
      'assets/mediabunny.js': chunk('assets/mediabunny.js', ['/repo/node_modules/mediabunny/x.js']),
      // the Workers' chunks are emitted assets, as is the encoder's binary
      'assets/fallback-b2.js': asset('assets/fallback-b2.js'),
      'assets/custom-coder-b3.js': asset('assets/custom-coder-b3.js'),
      'assets/aac-worker-c3.js': asset('assets/aac-worker-c3.js'),
      'assets/m4a-f6.js': asset('assets/m4a-f6.js'),
      'assets/mux-f7.js': asset('assets/mux-f7.js'),
      'assets/fdk_aac-d4.wasm': asset('assets/fdk_aac-d4.wasm'),
      'assets/worker-e5.js': asset('assets/worker-e5.js'),
      'assets/video.worker-e6.js': asset('assets/video.worker-e6.js'),
      'assets/aac-encode-g1.js': asset('assets/aac-encode-g1.js'),
      'assets/index-g2.js': asset('assets/index-g2.js'),
      'assets/shared-g3.js': asset('assets/shared-g3.js'),
      'assets/bloom-e7.js': asset('assets/bloom-e7.js'),
    }
    // the Workers' graphs (capture-worker-graph.ts): their modules and static imports, whatever
    // the chunks are named (the video export's copy of the fallback imports a Worker-only
    // Mediabunny chunk; the Audio editor's Worker loads its M4A chunk on use)
    const workers = {
      modules: {
        'worker:assets/fallback-b2.js': ['packages/audio-core/src/encoders/aac-fallback.ts'],
        'worker:assets/custom-coder-b3.js': ['node_modules/mediabunny/custom-coder.js'],
        'worker:assets/aac-worker-c3.js': ['packages/audio-core/src/encoders/aac-worker.ts'],
        'worker:assets/m4a-f6.js': ['apps/audio/src/encode/m4a.ts'],
        'worker:assets/mux-f7.js': ['packages/audio-core/src/encoders/mp4-mux.ts'],
        'worker:assets/worker-e5.js': ['apps/audio/src/encode/worker.ts'],
        'worker:assets/video.worker-e6.js': ['packages/artboard/src/export/video/video.worker.ts'],
        'worker:assets/aac-encode-g1.js': ['apps/music/src/aac-encode.ts'],
        'worker:assets/index-g2.js': ['node_modules/mediabunny/dist/modules/src/index.js'],
        'worker:assets/shared-g3.js': ['node_modules/mediabunny/dist/modules/src/misc.js'],
        'worker:assets/bloom-e7.js': ['packages/artboard/src/export/video/bloom.ts'],
      },
      imports: {
        'worker:assets/fallback-b2.js': ['assets/custom-coder-b3.js'],
        'worker:assets/m4a-f6.js': ['assets/mux-f7.js'],
        'worker:assets/worker-e5.js': [],
        'worker:assets/video.worker-e6.js': [],
        'worker:assets/index-g2.js': ['assets/shared-g3.js'],
      },
      // an M4A writer's own `import()`s (Music loads Mediabunny's muxer so), not the export's
      lazy: {
        'worker:assets/aac-encode-g1.js': ['assets/index-g2.js'],
        'worker:assets/fallback-b2.js': ['assets/video.worker-e6.js'],
        'worker:assets/video.worker-e6.js': ['assets/bloom-e7.js'],
      },
    }
    const code = aacCode(bundle as never, workers)
    expect(code).toEqual([
      'assets/aac-encode-g1.js',
      'assets/aac-fallback-a1.js',
      'assets/aac-worker-c3.js',
      'assets/custom-coder-b3.js',
      'assets/fallback-b2.js',
      'assets/fdk_aac-d4.wasm',
      'assets/index-g2.js',
      'assets/m4a-f6.js',
      'assets/mediabunny.js',
      'assets/mux-f7.js',
      'assets/shared-g3.js',
    ])
    const out = tempDir('gladoffice-offline-plan-')
    for (const path of code) file(out, path, 10)
    // without the models in this build too, and what the light copy holds is not added
    const paths = writeOfflinePlan(out, {
      light: ['assets/mediabunny.js'],
      ocr: '',
      cutout: '',
      ort: '',
      aac: code,
    }).files.map((f) => f.path)
    expect(paths).toEqual([
      'assets/aac-encode-g1.js',
      'assets/aac-fallback-a1.js',
      'assets/aac-worker-c3.js',
      'assets/custom-coder-b3.js',
      'assets/fallback-b2.js',
      'assets/fdk_aac-d4.wasm',
      'assets/index-g2.js',
      'assets/m4a-f6.js',
      'assets/mux-f7.js',
      'assets/shared-g3.js',
    ])
  })

  it("the full web app keeps the models' code: Smart Upscale & Enhance runs offline on first use", () => {
    // the build's chunks: the upscale chunk and the cut-out client (with the worker it names)
    // hold the models' code; the editor's and the shared runtime's are in every editor's list
    const chunk = (fileName: string, modules: string[], imports: string[] = [], code = '') => ({
      type: 'chunk' as const,
      fileName,
      modules: Object.fromEntries(modules.map((id) => [id, {}])),
      imports,
      code,
    })
    const bundle = {
      'assets/ImageEditor.js': chunk('assets/ImageEditor.js', [
        '/repo/packages/image-editor/src/ImageEditor.svelte',
      ]),
      'assets/svelte.js': chunk('assets/svelte.js', ['/repo/node_modules/svelte/index.js']),
      'assets/upscale.js': chunk(
        'assets/upscale.js',
        [
          '/repo/packages/image-editor/src/size/upscale-command.ts',
          '/repo/packages/cutout/src/upscale-client.ts',
        ],
        ['assets/cutout-client.js', 'assets/svelte.js'],
      ),
      'assets/cutout-client.js': chunk(
        'assets/cutout-client.js',
        ['/repo/packages/cutout/src/channel.ts'],
        [],
        'new URL("worker-abc.js", import.meta.url)',
      ),
      'assets/worker-abc.js': { type: 'asset' as const, fileName: 'assets/worker-abc.js' },
      'assets/other-worker.js': { type: 'asset' as const, fileName: 'assets/other-worker.js' },
    }
    // the worker starts with its own modules' chunk (worker-entry-alone.ts)
    workerStaticImports['worker:assets/worker-abc.js'] = ['assets/worker-modules-abc.js']
    expect(modelCode(bundle as never)).toEqual([
      'assets/cutout-client.js',
      'assets/svelte.js',
      'assets/upscale.js',
      'assets/worker-abc.js',
      'assets/worker-modules-abc.js',
    ])
    // the plan adds what the light copy does not hold already
    const out = tempDir('gladoffice-offline-plan-')
    for (const path of [
      'assets/svelte.js',
      'assets/upscale.js',
      'assets/cutout-client.js',
      'assets/worker-abc.js',
      'assets/worker-modules-abc.js',
    ])
      file(out, path, 10)
    const paths = writeOfflinePlan(out, {
      light: ['assets/svelte.js'],
      ocr: '',
      // a build with the models (their files are the test above's)
      cutout: 'cutout/c0ffee/',
      ort: '',
      code: modelCode(bundle as never),
    }).files.map((f) => f.path)
    expect(paths).toEqual([
      'assets/cutout-client.js',
      'assets/upscale.js',
      'assets/worker-abc.js',
      'assets/worker-modules-abc.js',
    ])
    delete workerStaticImports['worker:assets/worker-abc.js']
  })

  it('the full web app keeps the Image menu and the Crop flyout that reach Smart Upscale & Enhance', () => {
    // each control loads on use, in its own chunk: both are kept with the command they run
    const chunk = (fileName: string, modules: string[], imports: string[] = []) => ({
      type: 'chunk' as const,
      fileName,
      modules: Object.fromEntries(modules.map((id) => [id, {}])),
      imports,
      code: '',
    })
    const bundle = {
      'assets/ImageEditor.js': chunk('assets/ImageEditor.js', [
        '/repo/packages/image-editor/src/ImageEditor.svelte',
      ]),
      'assets/menu-rows.js': chunk('assets/menu-rows.js', [
        '/repo/packages/image-editor/src/editor/menu-rows.ts',
      ]),
      'assets/PopupMenus.js': chunk('assets/PopupMenus.js', [
        '/repo/packages/image-editor/src/editor/PopupMenus.svelte',
      ]),
      'assets/upscale-command.js': chunk('assets/upscale-command.js', [
        '/repo/packages/image-editor/src/size/upscale-command.ts',
      ]),
    }
    expect(modelCode(bundle as never)).toEqual([
      'assets/PopupMenus.js',
      'assets/menu-rows.js',
      'assets/upscale-command.js',
    ])
  })

  it('every module that imports Smart Upscale & Enhance is one of the entries the plan keeps', () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url))
    const reaches = /upscale-command'|@gladoffice\/cutout\/upscale/
    const found: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules' && entry.name !== 'tests' && entry.name !== 'dist')
            walk(path)
        } else if (/\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name))
          if (reaches.test(readFileSync(path, 'utf8')))
            found.push('/' + relative(root, path).replaceAll('\\', '/'))
      }
    }
    // every workspace's own source
    for (const dir of ['packages', 'apps'])
      for (const name of readdirSync(join(root, dir))) {
        const src = join(root, dir, name, 'src')
        if (existsSync(src)) walk(src)
      }
    // the command itself and the cut-out package are entries too
    const missing = found.filter((path) => !MODEL_ENTRIES.some((start) => path.includes(start)))
    // the editor's actions (which the Image menu and the Crop flyout call), the command and
    // the agent's op
    expect(found.length).toBeGreaterThanOrEqual(3)
    expect(missing).toEqual([])
  })

  it('every package module the way to Smart Upscale & Enhance loads on use is kept too', () => {
    // the Crop flyout opens through its press gesture (`@gladoffice/ui/press-menu`), loaded
    // apart from the editor: each package a module on the way imports on use is an entry
    const root = fileURLToPath(new URL('../../../', import.meta.url))
    const route = [
      'packages/image-editor/src/editor/popups.ts',
      'packages/image-editor/src/editor/HeadMenus.svelte',
      ...MODEL_ENTRIES.filter((path) => /\.(ts|svelte)$/.test(path)).map((path) => path.slice(1)),
    ]
    const resolve = (specifier: string) => {
      const [, scope, name, sub] = /^(@gladoffice)\/([^/]+)(?:\/(.+))?$/.exec(specifier)!
      void scope
      const manifest = JSON.parse(
        readFileSync(join(root, 'packages', name!, 'package.json'), 'utf8'),
      ) as { exports: Record<string, string> }
      const target = manifest.exports[sub ? `./${sub}` : '.']!
      return `/packages/${name}/${target.replace(/^\.\//, '')}`
    }
    const onUse = route.flatMap((file) =>
      [...readFileSync(join(root, file), 'utf8').matchAll(/import\('(@gladoffice\/[^']+)'\)/g)].map(
        (m) => resolve(m[1]!),
      ),
    )
    expect(onUse).toContain('/packages/ui/src/press-menu.ts')
    const missing = onUse.filter((path) => !MODEL_ENTRIES.some((start) => path.includes(start)))
    expect(missing).toEqual([])
  })

  it('a PNG or JPEG opens offline in the full web app: the modules its decode loads on use are kept', () => {
    // the decode (and its large-picture drawing) loads modules on use; those a PNG or a JPEG
    // reaches are entries, those of other formats only are named here with their format
    const root = fileURLToPath(new URL('../../../', import.meta.url))
    const codec = readFileSync(join(root, 'packages/image-editor/src/codec.ts'), 'utf8')
    const body = (name: string) => {
      const start = codec.indexOf(`function ${name}(`)
      return codec.slice(start, codec.indexOf('\n}\n', start))
    }
    const otherFormats = new Set([
      'formats/tga', // TGA
      'formats/pdf-page', // a PDF page
      'formats/raw-preview', // camera RAW
      'formats/heic', // HEIC
      'size/fit-editor', // TGA
      'animation/frames', // GIF
      'formats/orient', // a HEIC or a camera RAW turned upright
    ])
    // `decode` reads a PNG's Info and hands the file to `decodeFile`, which tells its format
    const used = [
      ...(body('decode') + body('decodeFile') + body('drawn')).matchAll(/import\('\.\/([^']+)'\)/g),
    ].map((m) => m[1]!)
    expect(used).toContain('formats/sniff')
    const missing = [...new Set(used)].filter(
      (path) =>
        !otherFormats.has(path) &&
        !MODEL_ENTRIES.some((start) => start === `/packages/image-editor/src/${path}.ts`),
    )
    expect(missing).toEqual([])
  })

  it("the agent's surface, which opens a picture for the AI, is kept too", () => {
    expect(MODEL_ENTRIES).toContain('/packages/image-editor/src/agent/open.ts')
  })
})
