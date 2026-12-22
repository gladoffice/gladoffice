// SPDX-License-Identifier: Apache-2.0
// The release suite's shared build, checked where it is used (docs/testing/ci.md): a
// download can pass with files missing.
//   node tools/ci/web-dist-files.mjs write   lists the files, in the job that built them
//   node tools/ci/web-dist-files.mjs check   fails when a listed file is not there
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

export const LIST = 'web-dist-files.txt'
/** the folders of the artifact web-dist-full that it holds whole */
export const FOLDERS = [
  'dist',
  'dist-usercontent',
  'apps/sheets/fixtures/generated',
  'packages/xlsx-wasm/generated',
  'packages/trace-wasm/generated',
  'packages/model-library/files',
  'apps/pdf/assets/fonts',
  'packages/templates/assets/img/thumb',
  'packages/geo/files',
]

function listFiles(root) {
  return FOLDERS.flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/')),
  )
}

/** the listed files that are not there; the list itself when it is missing */
function missingFiles(root) {
  if (!existsSync(join(root, LIST))) return [LIST]
  return readFileSync(join(root, LIST), 'utf8')
    .split('\n')
    .filter((file) => file && !existsSync(join(root, file)))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === 'write') {
    const files = listFiles('.')
    writeFileSync(LIST, files.join('\n'))
    console.log(`${files.length} files listed`)
  } else {
    const missing = missingFiles('.')
    if (missing.length) {
      console.log(`${missing.length} file(s) of the build are missing, e.g. ${missing[0]}`)
      process.exitCode = 1
    } else console.log('The build is whole')
  }
}
