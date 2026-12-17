// SPDX-License-Identifier: Apache-2.0
// Bundles the main process, the preloads, the compute process and the offline list's worker into electron/out/ (docs/spec/desktop-electron.md,
// Process model). A sandboxed preload cannot load modules, so each is one CommonJS file.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { BASE_CSP, appSites, siteCsp } from '../scripts/app-web.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const desktopPackage = JSON.parse(readFileSync(`${here}../package.json`, 'utf8'))
const shared = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'warning',
  // the inputs name the npm packages each bundle carries, for its notices
  // (docs/spec/desktop-native-notices.md, The main process's JavaScript)
  metafile: true,
}
const inputs = new Set()
const bundle = async (options) => {
  const { metafile } = await build({ ...shared, ...options })
  // `(disabled):` and `<namespace>:` inputs carry no code of a file (packages/cli/build.mjs)
  for (const input of Object.keys(metafile.inputs))
    if (!/^(\([^)]*\)|[\w-]{2,}):/.test(input)) inputs.add(resolve(input))
}
await bundle({
  entryPoints: [`${here}main.ts`],
  outfile: `${here}out/main.cjs`,
  // the sites the build names, as the web build gets them (scripts/app-web.mjs)
  define: {
    __GLADOFFICE_CSP__: JSON.stringify(siteCsp(BASE_CSP, appSites(process.env))),
    // a development run's app.getVersion() is Electron's own
    __GLADOFFICE_VERSION__: JSON.stringify(desktopPackage.version),
  },
})
await bundle({ entryPoints: [`${here}preload.ts`], outfile: `${here}out/preload.cjs` })
await bundle({
  entryPoints: [`${here}quickbar-preload.ts`],
  outfile: `${here}out/quickbar-preload.cjs`,
})
await bundle({ entryPoints: [`${here}compute.ts`], outfile: `${here}out/compute.cjs` })
await bundle({
  entryPoints: [`${here}offline-worker.ts`],
  outfile: `${here}out/offline-worker.cjs`,
})
writeFileSync(`${here}out/bundle-inputs.json`, `${JSON.stringify([...inputs].sort(), null, 2)}\n`)
