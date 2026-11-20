// SPDX-License-Identifier: Apache-2.0
// Writes packages/tts/files/ in the current checkout from the model build outputs:
//   model.onnx          the q4 model (build_variants.py q4), SHA-256 checked
//   voices/<id>.bin     every shipped voice, SHA-256 checked
//   LICENSE-kokoro.txt  the full Apache-2.0 text (hexgrad/kokoro LICENSE, pinned by fetch.py)
// Files are copied (never hard-linked) through tools/packs/unshared.mjs.
//
// Usage: node tools/tts/model/install.mjs [--from <build-dir>]
//   default build dir: tmp/tts-build next to the main checkout (the folder holding the
//   shared .git), so every worktree finds the same build
// Prints the voice list as JSON at the end (for packages/tts/src/voices.ts).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { copyFileUnshared } from '../../packs/unshared.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const argFrom = process.argv.indexOf('--from')
const mainCheckout = () =>
  dirname(resolve(repo, execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: repo, encoding: 'utf8' }).trim()))
const from = argFrom > 0 ? resolve(process.argv[argFrom + 1]) : resolve(mainCheckout(), '../tmp/tts-build')
const dest = join(repo, 'packages/tts/files')

const MODEL = { file: 'model/q4.onnx', sha256: 'c21ad4b42ac5636afae1154b8813368c560dcfe73fb7dd4d735f2eaaae7da25b' }
const LICENCE = { file: 'dl-licence/LICENSE', sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4' }

// The shipped voices (README.md, "Voices"). `dir` is relative to the build dir; am_adam is a
// Kokoro v1.0 voice (dl-v10, fetched by fetch.py) used with the v1.1-zh model.
const VOICES = [
  // VOICES-BEGIN
  { id: 'zf_044', lang: 'zh', gender: 'female', default: true, dir: 'dl/voices', sha256: 'e166c8b2a680d3f51f1765cedc4ed7a29308ea40081b03347d5cd95f52119cc0' },
  { id: 'zf_040', lang: 'zh', gender: 'female', default: false, dir: 'dl/voices', sha256: 'bae25bd2c4dd717ce65effa2350b28a55a73f53a0bcc2cca5876a15e984eaa2d' },
  { id: 'zf_043', lang: 'zh', gender: 'female', default: false, dir: 'dl/voices', sha256: '7d257954b651436e354712738b22e8365ed908923a5d0f154690188b2c73ea78' },
  { id: 'zf_072', lang: 'zh', gender: 'female', default: false, dir: 'dl/voices', sha256: '2274b572b44723e80eee422a914c96b37ee42bf9b5ca60e7f656bede7860a1d3' },
  { id: 'zm_095', lang: 'zh', gender: 'male', default: false, dir: 'dl/voices', sha256: '4d4dac7245ea4c4c4740137fca229932055e376aed2b1ad7cd0e3e3859a13b75' },
  { id: 'zm_033', lang: 'zh', gender: 'male', default: false, dir: 'dl/voices', sha256: '758e64c15efad492beebf575eb96951e0500da980bf5e8a3850d078d0430dda1' },
  { id: 'zm_025', lang: 'zh', gender: 'male', default: false, dir: 'dl/voices', sha256: 'cbb4cd1df85b5dde4cf742c61d9b93e179574935c1162d06604bc4be6a8e990d' },
  { id: 'zm_096', lang: 'zh', gender: 'male', default: false, dir: 'dl/voices', sha256: 'e6b76d86ca459d8ce87d2a41c812319b11e9563ecf1ba80a4e86a368d6c02fbc' },
  { id: 'af_maple', lang: 'en', gender: 'female', default: true, dir: 'dl/voices', sha256: 'bd5b230b916ea98c67a3a7a833a3ce43e535ce56a81503f4166ee9390b9ddeeb' },
  { id: 'af_sol', lang: 'en', gender: 'female', default: false, dir: 'dl/voices', sha256: '87c1d6d6a3f13f89ed54a6a67cc1ff75b926aebc3a2aac3086e6dd109a8147e6' },
  { id: 'bf_vale', lang: 'en', gender: 'female', default: false, dir: 'dl/voices', sha256: '2536f7922d31d96e994135ac2bb73f5a3c01326476200513c57d988822c6ca4d' },
  { id: 'am_adam', lang: 'en', gender: 'male', default: false, dir: 'dl-v10/voices', sha256: '162b035ed91cfc48b6046982184c645f72edcdd1b82843347f605d7bf7b15716' },
  // VOICES-END
]

function checked(rel, sha256) {
  const path = join(from, rel)
  if (!existsSync(path)) {
    console.error(`install: missing ${path}\n  Build it first (tools/tts/model/README.md, "Reproduce") or pass --from <build-dir>.`)
    process.exit(1)
  }
  const got = createHash('sha256').update(readFileSync(path)).digest('hex')
  if (got !== sha256) {
    console.error(`install: ${path} has SHA-256 ${got}, expected ${sha256}`)
    process.exit(1)
  }
  return path
}

const model = checked(MODEL.file, MODEL.sha256)
const licence = checked(LICENCE.file, LICENCE.sha256)
const voices = VOICES.map((v) => [v, checked(`${v.dir}/${v.id}.bin`, v.sha256)])

mkdirSync(join(dest, 'voices'), { recursive: true })
copyFileUnshared(model, join(dest, 'model.onnx'))
copyFileUnshared(licence, join(dest, 'LICENSE-kokoro.txt'))
for (const [v, path] of voices) copyFileUnshared(path, join(dest, 'voices', `${v.id}.bin`))
console.error(`install: wrote ${dest} (model.onnx, LICENSE-kokoro.txt, ${voices.length} voices)`)
console.log(JSON.stringify(VOICES.map(({ id, lang, gender, default: isDefault }) => ({ id, lang, gender, default: isDefault })), null, 2))
