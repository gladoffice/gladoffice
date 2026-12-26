// SPDX-License-Identifier: Apache-2.0
// The Header and Footer boxes in a .pptx (docs/spec/pptx-mapping.md, Header and Footer boxes).

const NAMES = {
  date: 'Header and Footer Date',
  text: 'Header and Footer Text',
  number: 'Header and Footer Slide Number',
}
export type FooterBox = keyof typeof NAMES

/** The name that marks the shape `spid` as a Header and Footer box. */
export const footerBoxName = (box: FooterBox, spid: number) => `${NAMES[box]} ${spid}`

export const footerBoxOf = (name: string | undefined): FooterBox | undefined =>
  (Object.keys(NAMES) as FooterBox[]).find((box) => name?.startsWith(NAMES[box]))
