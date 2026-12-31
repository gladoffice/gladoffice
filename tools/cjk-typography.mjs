// SPDX-License-Identifier: Apache-2.0
// Chinese and Japanese typography (docs/spec/i18n.md): no space between CJK and Latin
// or digits, Simplified Chinese quotes with “ ” ‘ ’, Japanese ones with 「」『』.
// The space after a half-width , ; : and the spaces around a spaced / belong to the
// punctuation and stay.
//   node tools/cjk-typography.mjs [--write]   checks (or fixes) the zh and ja dictionaries
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// Han, kana, CJK and full-width punctuation
const CJK = '\\u3000-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef'
// what sits next to CJK without a space: Latin, digits, placeholders and ASCII signs
const LATIN = '[A-Za-z0-9{}()\\[\\]%#@&+*/<>$.,!?:;\'"_~=|^-]'
// (but not before a slash that has a space after it)
const cjkThenLatin = new RegExp(`([${CJK}])[ \\u00a0]+(?=${LATIN})(?!/[ \\u00a0])`, 'g')
// (but not after a half-width , ; : or a slash that has a space before it, nor after a
// Markdown list marker at the start of a line, also after a JSON \\n escape)
const latinThenCjk = new RegExp(
  `(${LATIN})(?<![,;:]|[ \\u00a0]/|(?:^|\\\\n|")[ \\t]*[-*+]|(?:^|\\\\n|")[ \\t]*\\d+[.)])[ \\u00a0]+(?=[${CJK}])`,
  'gm',
)
const hasCjk = new RegExp(`[${CJK}]`)

/** text without spaces between CJK and Latin, digits or placeholders */
export function cjkSpacing(text) {
  if (!hasCjk.test(text)) return text
  return text.replace(cjkThenLatin, '$1').replace(latinThenCjk, '$1')
}

/** Simplified Chinese quotation marks: “ ” and ‘ ’ instead of corner or straight quotes */
export function zhQuotes(text) {
  if (!hasCjk.test(text)) return text
  return text
    .replace(/「/g, '“')
    .replace(/」/g, '”')
    .replace(/『/g, '‘')
    .replace(/』/g, '’')
    .replace(/"([^"\n]*)"/g, '“$1”')
}

/**
 * Japanese quotation marks: 「 」 and 『 』 instead of curly or straight double quotes,
 * with no space around them (template translations; the UI dictionaries keep theirs)
 */
export function jaQuotes(text) {
  if (!hasCjk.test(text)) return text
  return text
    .replace(/“([^”\n]*)”/g, '「$1」')
    .replace(/‘([^’\n]*)’/g, '『$1』')
    .replace(/"([^"\n]*)"/g, '「$1」')
    .replace(/[ \u00a0]*([「『])[ \u00a0]*/g, '$1')
    .replace(/[ \u00a0]*([」』])[ \u00a0]*/g, '$1')
}

/** the zh and ja UI dictionaries (zh-TW is generated from zh) */
export function dictionaries(root) {
  const git = spawnSync('git', ['ls-files'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
  if (git.status !== 0) throw new Error(git.error?.message ?? git.stderr)
  return (
    git.stdout
      .split('\n')
      .filter((f) => /(^|\/)(zh|ja)\.(ts|json)$/.test(f))
      // the robot voice's zh.json is a word list whose fields a space parts
      .filter((f) => !/^packages\/(templates|tts\/src\/robot\/data)\//.test(f))
  )
}

/** each string literal of a .ts or .json dictionary with CJK in it, fixed */
export function fixSource(source, file) {
  const zh = /(^|\/)zh\.(ts|json)$/.test(file)
  const fix = (value) => {
    let out = cjkSpacing(value)
    if (zh) out = zhQuotes(out)
    return out
  }
  if (file.endsWith('.json'))
    return source.replace(/"((?:[^"\\\n]|\\.)*)"/g, (whole, inner) => {
      if (!hasCjk.test(inner)) return whole
      // escaped straight quotes inside a JSON string are quotation marks
      const text = inner.replace(/\\"/g, '"')
      const fixed = fix(text).replace(/"/g, '\\"')
      return `"${fixed}"`
    })
  return source.replace(/'((?:[^'\\\n]|\\.)*)'/g, (whole, inner) =>
    hasCjk.test(inner) ? `'${fix(inner)}'` : whole,
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  }).stdout.trim()
  const write = process.argv.includes('--write')
  const off = []
  for (const file of dictionaries(root)) {
    const path = join(root, file)
    const source = readFileSync(path, 'utf8')
    const fixed = fixSource(source, file)
    if (fixed === source) continue
    off.push(file)
    if (write) writeFileSync(path, fixed)
  }
  if (!off.length) console.log('cjk-typography: OK')
  else if (write) console.log(`cjk-typography: fixed ${off.length} file(s)\n  ${off.join('\n  ')}`)
  else {
    console.error(
      `CJK typography (docs/spec/i18n.md) is off in:\n  ${off.join('\n  ')}\nRun node tools/cjk-typography.mjs --write`,
    )
    process.exit(1)
  }
}
