// SPDX-License-Identifier: Apache-2.0
// Adds the apt repository's debconf question and maintainer scripts to a built .deb
// (docs/spec/desktop.md, Apt repository; electron-builder, like Tauri's bundler, takes no
// debconf templates or config script), so the package is unpacked, given
// apps/desktop/apt/{templates,config,postinst,postrm} (merged with the scripts it has), and
// packed again in place. Its version takes Debian's `~` for a pre-release (deb-version.mjs):
// 1.0.0-alpha.1 is packaged as 1.0.0~alpha.1, which apt ranks below 1.0.0.
//
//   node scripts/deb-apt-source.mjs <package.deb>
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { debianVersion } from './deb-version.mjs'

export const APT_FOLDER = fileURLToPath(new URL('../apt/', import.meta.url))
/** The control files added, with their modes. */
export const MAINTAINER_FILES = { templates: 0o644, config: 0o755, postinst: 0o755, postrm: 0o755 }

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0)
    throw new Error(`${command} ${args[0]}: ${result.error?.message || result.stderr.trim()}`)
  return result.stdout
}

/**
 * One maintainer script from ours and the one the package has (electron-builder's link to
 * /usr/bin, the sandbox's mode, the MIME and desktop databases): ours first, as sourcing
 * debconf's confmodule may run the script again from its start, and without its final
 * `exit 0` and `set -e`, which the package's own lines were not written for; under the
 * package's interpreter, as its lines may need bash.
 */
export function mergeScripts(ours, theirs) {
  const [shebang, ...rest] = theirs.startsWith('#!') ? theirs.split('\n') : ['#!/bin/sh', theirs]
  const body = ours.replace(/^#!.*\n/, '').replace(/\nexit 0\n?$/, '\n')
  return `${shebang}\n${body}set +e\n${rest.join('\n')}`
}

export function addAptSource(deb) {
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-deb-'))
  try {
    const root = join(work, 'root')
    run('dpkg-deb', ['-R', deb, root])
    for (const [name, mode] of Object.entries(MAINTAINER_FILES)) {
      const target = join(root, 'DEBIAN', name)
      if (existsSync(target))
        writeFileSync(
          target,
          mergeScripts(readFileSync(join(APT_FOLDER, name), 'utf8'), readFileSync(target, 'utf8')),
        )
      else copyFileSync(join(APT_FOLDER, name), target)
      chmodSync(target, mode)
    }
    const control = join(root, 'DEBIAN', 'control')
    writeFileSync(
      control,
      readFileSync(control, 'utf8').replace(
        /^Version: (.+)$/m,
        // electron-builder already writes the Debian form (1.0.0~alpha.1)
        (_, version) => `Version: ${version.includes('~') ? version : debianVersion(version)}`,
      ),
    )
    // xz, which every dpkg reads (zstd needs dpkg 1.21.18 or a recent Ubuntu)
    const packed = join(dirname(deb), `.${Date.now()}.deb`)
    run('dpkg-deb', ['--root-owner-group', '-Zxz', '-b', root, packed])
    renameSync(packed, deb)
    // an updater signature of the package as built no longer matches it; a .deb never
    // updates itself anyway (docs/spec/desktop.md, Updates)
    rmSync(`${deb}.sig`, { force: true })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [deb] = process.argv.slice(2)
  if (!deb) {
    console.error('Usage: node scripts/deb-apt-source.mjs <package.deb>')
    process.exit(2)
  }
  addAptSource(deb)
  console.log(`${deb}: debconf question, apt source scripts and Debian version set`)
}
