// SPDX-License-Identifier: Apache-2.0
/**
 * Writes models.json: the engine and, for each language offered to and from English, the newest
 * model that Mozilla released for Firefox. `base-memory` models before `tiny` ones; the larger
 * `base` ones, which Firefox uses on desktops for a few languages, are left out.
 *
 *   node tools/translate/pin.mjs
 */
import { writeFileSync } from 'node:fs'

const RECORDS = 'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/'
// the first set (docs/spec/translate-offline.md, Languages); Mozilla has the app's others too
const LANGUAGES = ['de', 'es', 'fr', 'zh-Hans']
const OURS = { 'zh-Hans': 'zh' }
const FILES = {
  model: 'model.bin',
  lex: 'lex.bin',
  vocab: 'vocab.spm',
  srcvocab: 'srcvocab.spm',
  trgvocab: 'trgvocab.spm',
}
const records = async (name) => (await (await fetch(`${RECORDS}${name}/records`)).json()).data
const pin = (file, model, record) => ({
  file,
  model,
  size: record.decompressedSize,
  sha256: record.decompressedHash,
  from: record.attachment.location,
})

const all = (await records('translations-models-v2')).filter((r) => r.architecture !== 'base')
const pins = LANGUAGES.flatMap((lang) => [
  [lang, 'en'],
  ['en', lang],
]).flatMap(([from, to]) => {
  const pair = all.filter((r) => r.sourceLanguage === from && r.targetLanguage === to)
  const rank = (r) => (r.architecture === 'base-memory' ? 100 : 0) + Number(r.version)
  const best = Math.max(...pair.map(rank))
  return pair
    .filter((r) => rank(r) === best)
    .map((r) =>
      pin(
        `${OURS[from] ?? from}-${OURS[to] ?? to}/${FILES[r.fileType]}`,
        `${r.architecture} ${r.version}`,
        r,
      ),
    )
})
const [engine] = (await records('translations-wasm-v2')).filter(
  (r) => r.name === 'bergamot-translator',
)
pins.push(pin('engine.wasm', `bergamot-translator ${engine.release} ${engine.version}`, engine))
pins.sort((a, b) => a.file.localeCompare(b.file))
writeFileSync(
  new URL('models.json', import.meta.url),
  `[\n${pins.map((each) => `  ${JSON.stringify(each)}`).join(',\n')}\n]\n`,
)
console.log(`${pins.length} files, ${pins.reduce((n, p) => n + p.size, 0)} bytes unpacked`)
