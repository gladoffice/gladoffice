// SPDX-License-Identifier: Apache-2.0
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
