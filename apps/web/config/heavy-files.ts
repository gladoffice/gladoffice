// SPDX-License-Identifier: Apache-2.0
// The build's heavy files on use (docs/spec/architecture.md, Heavy files on use;
// @gladoffice/heavy-files): Remove Background's model (cutout/<hash>/), the one onnxruntime-web
// runtime (ort/<hash>/) and speech's model, voices and G2P data (tts/<hash>/, gzipped; absent
// when packages/tts/files/ is empty, and then speech reports "not available").
import { existsSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { heavyDevFiles, heavyFolder, ortFolder } from '../../../packages/heavy-files/files'
import { MODEL_FILE } from '../../../packages/cutout/src/protocol'
import { repoRoot } from './build-env'

export const cutoutFiles = heavyFolder('cutout', () => ({
  [MODEL_FILE]: resolve(repoRoot, 'packages/cutout/assets', MODEL_FILE),
}))

export const ortFiles = ortFolder

/** every file under packages/tts/files/ but notes and licences (they go to the notices) */
function speechSources(): Record<string, string> {
  const root = resolve(repoRoot, 'packages/tts/files')
  const out: Record<string, string> = {}
  const walk = (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.name.startsWith('.')) continue
      if (entry.isDirectory()) walk(path)
      else if (!/\.(?:md|txt)$|^(?:LICEN[CS]E|NOTICE|COPYING)/i.test(entry.name))
        out[relative(root, path).replaceAll('\\', '/')] = path
    }
  }
  walk(root)
  return out
}

export const speechFiles = heavyFolder('tts', speechSources, { gzip: true })

/** the dev server answers each folder's files from their sources */
export const heavyFilesDev = () => heavyDevFiles([cutoutFiles, ortFiles, speechFiles])
