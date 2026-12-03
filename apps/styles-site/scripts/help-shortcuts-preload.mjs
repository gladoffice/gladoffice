// SPDX-License-Identifier: Apache-2.0
// Bun preload for scripts/help-shortcuts.ts (docs/spec/help-site.md, Guide pages):
// - the system: `GLADOFFICE_SHORTCUTS_SYSTEM=mac` makes `navigator.platform` a Mac's before any
//   module reads `IS_MAC`, so every key the app shows by system is the Mac's; anything else
//   is Windows and Linux;
// - Vite's `import.meta.glob`, which some editors' string modules call at load for their lazy
//   loaders, becomes an empty set of loaders: the lists load their dictionaries themselves.
// Plain JavaScript: it runs under Bun only, whose `Bun` global has no types in this repository.

const mac = process.env.GLADOFFICE_SHORTCUTS_SYSTEM === 'mac'
Object.defineProperty(globalThis, 'navigator', {
  value: { platform: mac ? 'MacIntel' : 'Win32', userAgent: 'GladOffice Help build' },
  configurable: true,
})

globalThis.Bun.plugin({
  name: 'help-shortcuts-no-glob',
  setup(build) {
    build.onLoad({ filter: /\/(?:apps|packages)\/[^/]+\/src\/.*\.ts$/ }, async ({ path }) => {
      const text = await globalThis.Bun.file(path).text()
      return {
        contents: text.replace(/import\.meta\.glob(?:<[^>]*>)?\(/g, '((..._) => ({}))('),
        loader: 'ts',
      }
    })
  },
})
