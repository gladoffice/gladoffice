// SPDX-License-Identifier: Apache-2.0
// The converters every editor shares (docs/spec/equations.md), in place of the Word engine's
export { ommlToLatex } from '@gladoffice/math-latex'
export { latexToOmml } from '@gladoffice/math-latex/parse'

// A slide has no WordprocessingML namespace. Ordinary text also needs to override
// the italic default that PowerPoint uses for variables.
export function slideTextProperties(properties: string, defaults: string): string {
  const style = properties.includes('<w:b/>')
    ? 'b="1" i="0"'
    : properties.includes('<w:i/>')
      ? 'i="1"'
      : 'i="0"'
  return properties.split('<w:rPr>')[0] + defaults.replace('i="1"', () => style)
}
