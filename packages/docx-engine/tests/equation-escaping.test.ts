// SPDX-License-Identifier: Apache-2.0
// LaTeX from the user or an AI <formula> and OMML from an opened document never
// become live markup: the OMML and MathML converters escape text and attribute
// values (guard for the inline equation rule in docs/spec/docs-native-clipboard.md).
import { expect, it } from 'vitest'
import { latexToOmml } from '@gladoffice/math-latex/parse'
import { ommlToMathML } from '@gladoffice/math-latex'

const MARKUP = /<img|<svg|<b>|<w:t>INJECTED/

it('Docs equations escape markup in LaTeX', () => {
  const inputs = [
    String.raw`\text{<img src=x onerror=alert(1)>}`,
    String.raw`\mathrm{a"/><w:r><w:t>INJECTED</w:t></w:r><x a="}`,
    String.raw`x^{<b>INJECTED</b>}`,
    String.raw`\operatorname{<svg onload=alert(1)>}`,
    String.raw`\left< x \right>`,
    String.raw`a & b < c`,
  ]
  for (const latex of inputs) {
    let omml: string
    try {
      omml = latexToOmml(latex)
    } catch {
      continue // rejected input never reaches the document
    }
    expect(omml).not.toMatch(MARKUP)
    expect(ommlToMathML(`<m:oMath>${omml}</m:oMath>`)).not.toMatch(MARKUP)
  }
})

it('Docs equations escape text and attribute values from a document', () => {
  const img = '&lt;img src=x onerror=alert(1)&gt;'
  const cases = [
    `<m:oMath><m:r><m:t>${img}</m:t></m:r></m:oMath>`,
    `<m:oMath><m:d><m:dPr><m:begChr m:val="${img}"/><m:endChr m:val="&quot;&gt;&lt;svg onload=alert(1)&gt;"/></m:dPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d></m:oMath>`,
    `<m:oMath><m:nary><m:naryPr><m:chr m:val="${img}"/></m:naryPr><m:sub/><m:sup/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary></m:oMath>`,
    `<m:oMath><m:acc><m:accPr><m:chr m:val="${img}"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc></m:oMath>`,
    `<m:oMath><m:groupChr><m:groupChrPr><m:chr m:val="${img}"/></m:groupChrPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:groupChr></m:oMath>`,
    '<m:oMath><m:func><m:fName><m:r><m:t>&lt;svg onload=1&gt;</m:t></m:r></m:fName><m:e><m:r><m:t>x</m:t></m:r></m:e></m:func></m:oMath>',
  ]
  for (const omml of cases) expect(ommlToMathML(omml)).not.toMatch(/<img|<svg/)
})
