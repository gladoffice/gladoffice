// SPDX-License-Identifier: Apache-2.0
import { resolve } from 'node:path'
import { build, loadConfigFromFile, type Rollup } from 'vite'
import { describe, expect, it } from 'vitest'
import { loadedWith, trimPreloads } from '../config/preload-deps'

const bundle = {
  'assets/docs.js': { type: 'chunk' as const, imports: ['assets/svelte.js', 'assets/fonts.js'] },
  'assets/fonts.js': { type: 'chunk' as const, imports: ['assets/svelte.js'] },
  'assets/svelte.js': { type: 'chunk' as const, imports: [] },
  'assets/lazy.js': { type: 'chunk' as const, imports: ['assets/docs.js', 'assets/camera.js'] },
  'assets/camera.js': { type: 'chunk' as const, imports: [] },
  'assets/docs.css': { type: 'asset' as const },
}

describe('the preload list of a dynamic import', () => {
  it("leaves out what the importing chunk already loaded and keeps the imported chunk's own", () => {
    expect([...loadedWith(bundle, 'assets/docs.js')].sort()).toEqual([
      'assets/fonts.js',
      'assets/svelte.js',
    ])
    const { plugin, resolveDependencies } = trimPreloads()
    const hook = plugin.generateBundle as { handler: (o: unknown, b: unknown) => void }
    hook.handler({}, bundle)
    const deps = ['assets/lazy.js', 'assets/camera.js', 'assets/svelte.js', 'assets/fonts.js']
    expect(
      resolveDependencies('assets/lazy.js', deps, { hostId: 'assets/docs.js', hostType: 'js' }),
    ).toEqual(['assets/lazy.js', 'assets/camera.js'])
    // an HTML page or a chunk it does not know keeps the list as Vite made it
    expect(
      resolveDependencies('assets/lazy.js', deps, { hostId: 'index.html', hostType: 'html' }),
    ).toEqual(deps)
    expect(
      resolveDependencies('assets/lazy.js', deps, { hostId: 'worker.js', hostType: 'js' }),
    ).toEqual(deps)
  })
})

it('a lazy chunk names only the files it imports itself, and its preload list all of them', async () => {
  const web = resolve(__dirname, '..')
  const config = await loadConfigFromFile(
    { command: 'build', mode: 'production' },
    resolve(web, 'vite.config.ts'),
  )
  const output = config!.config.build!.rollupOptions!.output as Rollup.OutputOptions
  const files: Record<string, string> = {
    entry: "export const open = () => import('lazy')",
    lazy: "import { shared } from 'shared'\nexport const lazy = () => shared() + 1",
    shared: "import { base } from 'base'\nexport const shared = () => base() + 1",
    base: 'export const base = () => Math.random()',
  }
  const built = (await build({
    configFile: false,
    root: web,
    logLevel: 'silent',
    build: {
      write: false,
      copyPublicDir: false,
      rollupOptions: {
        input: 'entry',
        preserveEntrySignatures: 'strict',
        output: {
          ...output,
          manualChunks: (id) => (/^\0(shared|base)$/.test(id) ? id.slice(1) : undefined),
        },
      },
    },
    plugins: [
      {
        name: 'files',
        enforce: 'pre',
        resolveId: (id) => (id in files ? `\0${id}` : undefined),
        load: (id) => files[id.slice(1)],
      },
    ],
  })) as Rollup.RollupOutput
  // the files the chunk of a module names
  const named = (module: string) => {
    const code = built.output
      .filter((file) => file.type === 'chunk')
      .find((file) => file.moduleIds.includes(`\0${module}`))!.code
    return ['shared', 'base'].filter((name) => code.includes(`/${name}-`))
  }
  expect(named('lazy')).toEqual(['shared'])
  expect(named('entry')).toEqual(['shared', 'base'])
})
