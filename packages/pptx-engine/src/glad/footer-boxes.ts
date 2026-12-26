// SPDX-License-Identifier: Apache-2.0
// The Header and Footer boxes in a .pptx (docs/spec/pptx-mapping.md, Header and Footer boxes).

const NAMES = {
  date: 'Header and Footer Date',
  text: 'Header and Footer Text',
  number: 'Header and Footer Slide Number',
}
type FooterBox = keyof typeof NAMES

/** The name that marks the shape `spid` as a Header and Footer box. */
export const footerBoxName = (box: FooterBox, spid: number) => `${NAMES[box]} ${spid}`

export const footerBoxOf = (name = ''): FooterBox | undefined =>
  (Object.keys(NAMES) as FooterBox[]).find(
    (box) => name.replace(/ \d+$/, ' #') === `${NAMES[box]} #`,
  )
