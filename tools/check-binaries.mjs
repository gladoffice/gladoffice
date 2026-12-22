// SPDX-License-Identifier: Apache-2.0
// Keeps pictures and font files out of new commits (docs/spec/architecture.md, Large
// files outside git): the template pictures and hosted fonts live in release packs
// (`bun run assets:pack`), the picture sources are not published, and the fonts and
// pictures that stay in git live in the folders listed below. Diff-based like the
// other checks: files added or changed since --base (or FORMAT_BASE_REF), plus local
// changes; without a base, local changes only.
import { spawnSync } from 'node:child_process'
import { FOLDERS, readLock } from './packs/packs-lib.mjs'
import { snapshotOf } from './packs/snapshots.mjs'

/** Folders whose files live in release packs, or are not published at all */
const OUTSIDE_GIT = {
  'packages/templates/assets/img/':
    'the template pictures live in release packs (`bun run assets:pack`)',
  'packages/fonts/hosted/': 'the hosted fonts live in release packs (`bun run assets:pack`)',
  'packages/templates/assets/src/': 'the picture sources are not published',
  'packages/model-library/files/':
    "the model library's files live in release packs (`bun run assets:pack`)",
  'apps/svg/library/': 'the SVG asset library lives in release packs (`bun run assets:pack`)',
  'packages/music-library/library/scores/':
    'the classical MusicXML scores live in release packs (`bun run assets:pack`)',
  'packages/geo/files/': "the maps' data lives in release packs (`bun run assets:pack`)",
}
const FONT = /\.(woff2?|ttf|otf|ttc|eot)(\.gz|\.br)?$/i
/** The editor-bundled fonts and test fonts that stay in git (owner decision, 2026-10-29) */
const FONT_FOLDERS = [
  'apps/docs/src/renderer/fonts/',
  'apps/pdf/assets/fonts/',
  'apps/pdf/tests/fixtures/fonts/',
  'packages/ui/src/fonts/',
]
const PICTURE = /\.(png|jpe?g|webp|gif|avif|bmp|tiff?|heic)$/i
/** The app's own pictures: icons, README screenshots, test fixtures */
const PICTURE_FOLDERS = [
  'apps/desktop/icons/',
  'apps/extension/icons/',
  'apps/mobile/src-tauri/gen/android/',
  // the SVG editor's sample thumbnails (docs/spec/svg-editor.md, Samples)
  'apps/svg/samples/files/thumbs/',
  'apps/web/public/',
  'docs/assets/readme/',
  // small photos for the E2E specs, so the push tier's sparse checkout has them (ASSET-MODIFICATIONS.md)
  'e2e/fixtures/photo/',
  // the brush's bitmap tips and papers, drawn by our own generator (docs/spec/image-editor.md, Brush engine)
  'packages/image-editor/src/brush/media/',
  'packages/pdf2docx/ocr-helper/fixtures/',
  'packages/templates/src/fixtures/',
]

const args = process.argv.slice(2)
let baseRef = process.env.FORMAT_BASE_REF || ''
if (args[0] === '--base') {
  args.shift()
  baseRef = args.shift() || ''
}
// all zeros: the first push of a branch or repository, with nothing to diff against
if (/^0+$/.test(baseRef)) baseRef = ''
if (args.length > 0) {
  console.error(`Unexpected argument: ${args[0]}`)
  process.exit(2)
}

function git(commandArgs, { allowFailure = false } = {}) {
  const result = spawnSync('git', commandArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', allowFailure ? 'pipe' : 'inherit'],
    // the repository's file lists outgrow spawnSync's 1 MiB default buffer
    maxBuffer: 256 * 1024 * 1024,
  })
  if (result.status !== 0 && !allowFailure) process.exit(result.status ?? 1)
  return result
}

const files = new Set()
const add = (output) => output.split('\0').forEach((file) => file && files.add(file))
if (baseRef) {
  if (git(['rev-parse', '--verify', `${baseRef}^{commit}`], { allowFailure: true }).status !== 0)
    console.warn(
      `Base ${baseRef} is not in this checkout (rewritten history?); checking local changes only.`,
    )
  else add(git(['diff', '--name-only', '--diff-filter=ACMRT', '-z', `${baseRef}...HEAD`]).stdout)
}
add(git(['diff', '--name-only', '--diff-filter=ACMRT', '-z', 'HEAD']).stdout)
add(git(['ls-files', '--others', '--exclude-standard', '-z']).stdout)

const lock = readLock(process.cwd())
if (Object.keys(lock.files ?? {}).some((file) => file.startsWith(FOLDERS.pdf)))
  OUTSIDE_GIT[FOLDERS.pdf] =
    "the PDF editor's fonts and OCR data live in release packs (`bun run assets:pack`)"

const problems = []
for (const file of [...files].sort()) {
  const folder = Object.keys(OUTSIDE_GIT).find((prefix) => file.startsWith(prefix))
  const group = snapshotOf(file)
  if (folder) problems.push(`${file}: ${OUTSIDE_GIT[folder]}`)
  else if (group && lock.snapshots?.[group])
    problems.push(`${file}: the ${group} data lives in a snapshot pack (\`bun run assets:save\`)`)
  else if (FONT.test(file) && !FONT_FOLDERS.some((prefix) => file.startsWith(prefix)))
    problems.push(`${file}: a font file outside the editor-bundled font folders`)
  else if (PICTURE.test(file) && !PICTURE_FOLDERS.some((prefix) => file.startsWith(prefix)))
    problems.push(`${file}: a picture outside the folders of the app's own pictures`)
}

if (problems.length) {
  console.error(
    'Pictures and font files stay out of git (docs/spec/architecture.md, Large files outside git):',
  )
  for (const problem of problems.slice(0, 50)) console.error(`  ${problem}`)
  if (problems.length > 50) console.error(`  ... and ${problems.length - 50} more`)
  console.error(
    "A new folder of the app's own pictures or fonts is a deliberate change to tools/check-binaries.mjs.",
  )
  process.exit(1)
}
console.log(`Binary file check passed (${files.size} file(s) checked).`)
