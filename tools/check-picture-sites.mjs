// SPDX-License-Identifier: Apache-2.0
// Keeps a closed picture site closed (docs/spec/architecture.md, Pictures site): fails when
// packages/templates/assets/manifest.json, the tracked record of every template picture (the
// files are in release packs), gains a name that `pictureSite` puts below `NEW_PICTURE_SITE`.
// Diff-based like the other checks: --base <ref>, else FORMAT_BASE_REF, else `next` (or `main`).
// With the data in a snapshot pack, `assets:pack` runs it: --previous <the old pack's manifest>.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  NEW_PICTURE_SITE,
  newPictureName,
  pictureSite,
} from '../packages/templates/scripts/picture-sites.mjs'

function git(args, allowFailure = false) {
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    // A single picture manifest already exceeds the default 1 MiB buffer.
    maxBuffer: 256 * 1024 * 1024,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !allowFailure) {
    console.error(result.stderr.trim())
    process.exit(1)
  }
  return result
}

const args = process.argv.slice(2)
let base = process.env.FORMAT_BASE_REF || ''
if (args[0] === '--base') {
  args.shift()
  base = args.shift() || ''
}
let previousFile = ''
if (args[0] === '--previous') {
  args.shift()
  previousFile = args.shift() || ''
}
if (args.length) {
  console.error(`Unexpected argument: ${args[0]}`)
  process.exit(2)
}

const root = git(['rev-parse', '--show-toplevel']).stdout.trim()
const resolves = (ref) =>
  git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], true).status ===
  0
if (!base) base = ['next', 'main'].find(resolves) ?? 'HEAD'
else if (/^0+$/.test(base))
  base = 'HEAD' // first push
else if (!resolves(base)) {
  console.warn(`Base ${base} is unavailable in this checkout. Comparing with HEAD.`)
  base = 'HEAD'
}

const manifest = 'packages/templates/assets/manifest.json'
const path = join(root, manifest)
if (!existsSync(path)) {
  console.log('Picture site check passed (0 new pictures, no working-tree manifest).')
  process.exit(0)
}

const pictureNames = (json) => Object.keys(JSON.parse(json).assets)
const inBase = previousFile
  ? readFileSync(previousFile, 'utf8')
  : git(['show', '--end-of-options', `${base}:${manifest}`], true).stdout
if (!inBase) {
  console.log(`Picture site check: ${manifest} is not in git at ${base}; assets:pack checks it.`)
  process.exit(0)
}
const previous = new Set(pictureNames(inBase))
const current = pictureNames(readFileSync(path, 'utf8'))
const added = current.filter((name) => !previous.has(name))
const closed = added.filter((name) => pictureSite(name) < NEW_PICTURE_SITE)

if (closed.length) {
  for (const name of closed) {
    console.error(
      `${name} would land on closed site img${pictureSite(name)}. Name it ${newPictureName(name)}.`,
    )
  }
  console.error(`The picture tools name new pictures for img${NEW_PICTURE_SITE} automatically.`)
  console.error(
    'To move an existing site-0 picture and its references, run from the repository root:',
  )
  console.error(
    '  node packages/templates/tools/images/move-to-site.mjs --map <mapping.json> --write <name>',
  )
  process.exit(1)
}

console.log(
  `Picture site check passed (${added.length} new pictures among ${current.length} names, base ${previousFile || base}).`,
)
