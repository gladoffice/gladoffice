// SPDX-License-Identifier: Apache-2.0
// Read-only audit. This tool is never part of the browser module graph.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const apps = ['docs', 'sheets', 'slides', 'pdf', 'markdown', 'html', 'shell']
const entries = []
for (const app of apps) {
  const directory = resolve(root, 'apps', app, 'src/preload')
  for (const filename of await readdir(directory)) {
    if (!filename.endsWith('.ts')) continue
    const path = resolve(directory, filename)
    const source = await readFile(path, 'utf8')
    const pattern = /ipcRenderer\.(invoke|sendSync|send|on|once)\(\s*([^,\n)]+)/g
    for (const match of source.matchAll(pattern)) {
      entries.push({
        app,
        source: relative(root, path),
        line: source.slice(0, match.index).split('\n').length,
        operation: match[1],
        channel: match[2].trim(),
      })
    }
  }
}
const document = {
  SPDX: 'SPDX-License-Identifier: Apache-2.0',
  description:
    'Static preload IPC inventory. Symbolic channels must be resolved from each app shared IPC declarations. Presence here is not a claim of browser support.',
  entries,
}
if (process.argv.includes('--write')) {
  await writeFile(
    resolve(root, 'packages/platform/electron-capabilities.json'),
    JSON.stringify(document, null, 2) + '\n',
  )
} else {
  process.stdout.write(JSON.stringify(document, null, 2) + '\n')
}
