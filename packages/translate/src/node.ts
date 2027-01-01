// SPDX-License-Identifier: Apache-2.0
// Translation on the device in Node, for the CLI (docs/spec/translate-offline.md): the same engine
// and models, read from the pack's folder.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { ENGINE_FILE, type OfflineTranslator } from './api'
import { openEngine } from './engine'
import { onOneEngine } from './protocol'

const read = (...path: string[]) => gunzipSync(readFileSync(join(...path)))

/** `dir`: the `translate` pack's files */
export function nodeTranslator(dir: string): OfflineTranslator {
  const translate = onOneEngine((route) =>
    openEngine(
      read(dir, `${ENGINE_FILE}.gz`),
      route.map((folder) => ({
        folder,
        files: new Map(
          readdirSync(join(dir, folder)).map((name) => [
            name.replace(/\.gz$/, ''),
            read(dir, folder, name),
          ]),
        ),
      })),
    ),
  )
  return {
    availability: async (route) => ({
      state: [`${ENGINE_FILE}.gz`, ...route].every((name) => existsSync(join(dir, name)))
        ? 'ready'
        : 'missing',
    }),
    translate: (request, options) => translate(request, options?.signal),
  }
}
