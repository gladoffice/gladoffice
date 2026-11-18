// SPDX-License-Identifier: Apache-2.0
// Render the GladOffice app icon (scripts/app-icon.svg, the logo kit's dark app icon) to
// a 1024-pixel PNG and let the Tauri CLI derive every platform icon (png, ico, icns) from
// it. Needs `resvg` on PATH.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dir = mkdtempSync(join(tmpdir(), 'gladoffice-icon-'))
const png = join(dir, 'icon.png')
try {
  execFileSync('resvg', ['-w', '1024', '-h', '1024', resolve(app, 'scripts/app-icon.svg'), png])
  execFileSync('bunx', ['tauri', 'icon', png, '-o', 'src-tauri/icons'], {
    cwd: app,
    stdio: 'inherit',
  })
} finally {
  rmSync(dir, { recursive: true, force: true })
}
