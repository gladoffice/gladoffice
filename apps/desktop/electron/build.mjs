// SPDX-License-Identifier: Apache-2.0
// Bundles the main process, the preload and the compute process into electron/out/ (docs/spec/desktop-electron.md,
// Process model). A sandboxed preload cannot load modules, so each is one CommonJS file.
import { readFileSync } from 'node:fs'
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
}
await build({
  ...shared,
  entryPoints: [`${here}main.ts`],
  outfile: `${here}out/main.cjs`,
  // the sites the build names, as the web build gets them (scripts/app-web.mjs)
  define: {
    __GLADOFFICE_CSP__: JSON.stringify(siteCsp(BASE_CSP, appSites(process.env))),
    // a development run's app.getVersion() is Electron's own
    __GLADOFFICE_VERSION__: JSON.stringify(desktopPackage.version),
  },
})
await build({ ...shared, entryPoints: [`${here}preload.ts`], outfile: `${here}out/preload.cjs` })
await build({
  ...shared,
  entryPoints: [`${here}quickbar-preload.ts`],
  outfile: `${here}out/quickbar-preload.cjs`,
})
await build({ ...shared, entryPoints: [`${here}compute.ts`], outfile: `${here}out/compute.cjs` })
