// SPDX-License-Identifier: Apache-2.0
/** The text the BZZ fixture packs (tools/make-fixtures.ts), longer than one 10 KB block. */
export function fixtureText(): string {
  const words = [
    'scanned',
    'pages',
    'shapes',
    'wavelets',
    'DjVu',
    'masks',
    'colour',
    'layers',
    'text',
    'BZZ',
  ]
  let seed = 7
  const lines: string[] = []
  for (let i = 0; i < 400; i++) {
    let line = `${i + 1}:`
    for (let j = 0; j < 6; j++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      line += ' ' + words[seed % words.length]
    }
    lines.push(line)
  }
  return lines.join('\n') + '\n'
}
