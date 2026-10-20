// SPDX-License-Identifier: Apache-2.0
// stylepick's static style data (docs/spec/stylepick.md 5.8.11; editors.md, Applying a
// style): `<hash>/style/<id>.json` and `<hash>/option/<item>/<id>.json` with `files.txt`,
// served beside the template files in their `stylepick/` folder (the template site, or the
// build's own `templates/`). The engine adapter (src/stylepick-engine.ts) fetches them.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/** the folder below the template files */
export const STYLEPICK_FOLDER = 'stylepick/'

/**
 * stylepick's own build of the data (`bun tools/engine/build-static.ts`): it writes
 * `dist/static/` and the engine's `data-hash.ts`, so it runs before the engine is bundled.
 * Returns the folder.
 */
export function buildStylepickData(stylepickPackage: string): string {
  execFileSync('bun', ['tools/engine/build-static.ts'], {
    cwd: stylepickPackage,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  return resolve(stylepickPackage, 'dist/static')
}

/** Copies the data into `templatesDir/stylepick/`. Returns the number of files. */
export function writeStylepickData(data: string, templatesDir: string): number {
  cpSync(data, resolve(templatesDir, STYLEPICK_FOLDER), { recursive: true })
  return readFileSync(resolve(data, 'files.txt'), 'utf8').split('\n').filter(Boolean).length + 1
}

/**
 * Builds make the data first (`buildStart`); dev servers make it when they start and serve
 * it at `/templates/stylepick/`.
 */
export function stylepickData(stylepickPackage: string): Plugin & { data: () => string } {
  let data: string | undefined
  const make = () => (data ??= buildStylepickData(stylepickPackage))
  const prefix = `/templates/${STYLEPICK_FOLDER}`
  return {
    name: 'gladoffice-stylepick-data',
    data: make,
    buildStart() {
      make()
    },
    configureServer(server) {
      make()
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        if (!pathname.startsWith(prefix)) return next()
        const path = resolve(make(), decodeURIComponent(pathname.slice(prefix.length)))
        if (!path.startsWith(make()) || !path.endsWith('.json') || !existsSync(path)) {
          response.statusCode = 404
          return response.end()
        }
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.end(readFileSync(path))
      })
    },
  }
}
